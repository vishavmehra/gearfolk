"""preview_assembly.py - show an assembled machine from a pose table, check part-to-part
collisions, and render GPU (Cycles + OptiX) preview PNGs.

Run headless:
    blender -b --python blender/scripts/preview_assembly.py -- \
        --machine winch|lighthouse|all --out <dir> [--no-render] [--poses poses.json] [--models <dir>]

Input poses.json shape (glTF / three.js space: metres, +Y up, +Z towards the viewer, quaternion x,y,z,w):
    {"<machine>": {"housing": "<rel glb>", "sockets": [{"id","family","part","glb","position":[x,y,z],
                                                         "rotation":[x,y,z,w], ...}]}, ...}
GLB paths are relative to --models (default: src/client/public/assets/models). A missing socket GLB is drawn
as a labelled placeholder solid; a missing housing is skipped.

Frames: everything is built in glTF space and converted once.  Transform stack per part is
    assembly empty (Rx +90 deg)  ->  pose empty (glTF TRS)  ->  un-convert empty (Rx -90 deg)  ->  imported nodes
because the glTF importer already applies the Y-up -> Z-up conversion.  Net effect: glTF +Z (towards the viewer)
is Blender -Y, glTF +Y (up) is Blender +Z.  The front camera therefore sits at Blender -Y and looks along +Y.
All numbers printed (mm) are in glTF space.  Part meshes are baked to world space (no scale assumed).
"""
import argparse
import json
import math
import sys
import time
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_ray_tri

ROOT = Path(__file__).resolve().parents[2]
MM = 1000.0
MESHING = {"spur_gear", "bevel_gear"}
# size (metres) of stand-ins for GLBs that do not exist yet: (radius, length) along the part's local Z
PLACEHOLDERS = {"winch_drum": (0.0106, 0.024), "lighthouse_lens": (0.022, 0.040)}
MAX_REGION_PAIRS = 6000  # cap on triangle pairs used to measure the overlap region (count is always exact)


def log(*a):
    print(*a, flush=True)


def g2b(v):  # glTF (x, y, z) -> Blender
    return Vector((v[0], -v[2], v[1]))


def b2g(v):  # Blender -> glTF
    return Vector((v[0], v[2], -v[1]))


# --------------------------------------------------------------------------------------------- scene build
def new_empty(name, parent=None):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    return e


def solid_material(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1.0)
    return m


def make_placeholder(sid, key, parent):
    r, h = PLACEHOLDERS.get(key, (0.010, 0.020))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=r, radius2=r, depth=h)
    me = bpy.data.meshes.new(f"ph_{sid}")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(solid_material("placeholder", (0.85, 0.3, 0.1)))
    ob = bpy.data.objects.new(f"part_{sid}", me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent  # authored directly in glTF space: cone axis = local Z
    cu = bpy.data.curves.new(f"lbl_{sid}", "FONT")
    cu.body = f"PLACEHOLDER {key} (no glb)"
    cu.size, cu.align_x = 0.003, "CENTER"
    lab = bpy.data.objects.new(f"label_{sid}", cu)
    bpy.context.scene.collection.objects.link(lab)
    lab.parent, lab.location = parent, (0, 0, h / 2 + 0.001)
    cu.materials.append(solid_material("label", (0.05, 0.05, 0.05)))
    return ob


def import_part(sid, glb, convert_parent):
    """Import a GLB, return the single baked, triangulated mesh object (world space)."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.parent is None:
            o.parent = convert_parent
    bpy.context.view_layer.update()
    meshes = [o for o in new if o.type == "MESH" and not o.name.startswith("COL_")]
    for o in new:
        if o not in meshes:
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    return ob


def bake_world(ob, sid):
    W = ob.matrix_world.copy()
    ob.parent = None
    ob.matrix_basis = Matrix.Identity(4)
    ob.data.transform(W)
    ob.name = f"part_{sid}"
    ob.modifiers.new("tri", "TRIANGULATE").keep_custom_normals = True


def build_machine(name, spec, models):
    """Return list of part dicts. Scene must already be empty."""
    A = new_empty(f"assembly_{name}")
    A.rotation_euler = (math.pi / 2, 0, 0)
    parts = []
    jobs = []
    if (models / spec["housing"]).exists():
        jobs.append({"id": "housing", "family": "housing", "part": "housing", "glb": spec["housing"],
                     "position": [0, 0, 0], "rotation": [0, 0, 0, 1]})
    else:
        log(f"  housing {spec['housing']}: file missing, skipped")
    jobs += spec["sockets"]
    for s in jobs:
        sid, path = s["id"], models / s["glb"]
        P = new_empty(f"pose_{sid}", A)
        P.location = s["position"]
        P.rotation_mode = "QUATERNION"
        x, y, z, w = s["rotation"]
        P.rotation_quaternion = Quaternion((w, x, y, z))
        if path.exists():
            Q = new_empty(f"unconvert_{sid}", P)
            Q.rotation_euler = (-math.pi / 2, 0, 0)
            ob = import_part(sid, path, Q)
            placeholder = False
        else:
            key = Path(s["glb"]).stem
            log(f"  {sid}: {s['glb']} MISSING -> placeholder '{key}' {PLACEHOLDERS.get(key, 'default 10x20 mm')}")
            ob = make_placeholder(sid, key, P)
            placeholder = True
        bpy.context.view_layer.update()
        bake_world(ob, sid)
        # axis check: pose origin must land at g2b(position) in world space
        got = P.matrix_world.translation
        assert (got - g2b(s["position"])).length < 1e-6, f"axis conversion wrong for {sid}"
        parts.append({"id": sid, "family": s["family"], "pos": Vector(s["position"]), "ob": ob,
                      "glb": s["glb"], "placeholder": placeholder})
    return parts


# --------------------------------------------------------------------------------------------- analysis
def world_bbox_g(ob):
    pts = [b2g(v.co) for v in ob.data.vertices]
    return (Vector((min(p[i] for p in pts) for i in range(3))), Vector((max(p[i] for p in pts) for i in range(3))))


def fmt(v):
    return "[" + ", ".join(f"{c * MM:7.1f}" for c in v) + "]"


def is_mesh_pair(a, b):
    if a["family"] not in MESHING or b["family"] not in MESHING:
        return False
    if a["family"] == b["family"] == "bevel_gear":
        return True
    d = (a["pos"] - b["pos"]) * MM
    return abs(d.z) < 3.0 and 25.0 <= math.hypot(d.x, d.y) <= 50.0


def region(oa, ob, pairs, ma, mb):
    """Bounding box (glTF space) of the geometric tri-tri intersection, from edge-vs-triangle hits."""
    va, vb = [v.co for v in ma.vertices], [v.co for v in mb.vertices]
    pts = []
    for ia, ib in pairs[:MAX_REGION_PAIRS]:
        ta = [va[i] for i in ma.polygons[ia].vertices]
        tb = [vb[i] for i in mb.polygons[ib].vertices]
        for edge_tri, other in ((ta, tb), (tb, ta)):
            for k in range(3):
                p0, p1 = edge_tri[k], edge_tri[(k + 1) % 3]
                d = p1 - p0
                hit = intersect_ray_tri(other[0], other[1], other[2], d, p0, True)
                if hit is not None and (hit - p0).length <= d.length * (1 + 1e-6):
                    pts.append(b2g(hit))
        if len(pts) > 40000:
            break
    if not pts:  # coplanar contact: fall back to the overlap of the triangle boxes
        for ia, ib in pairs[:200]:
            ta = [b2g(va[i]) for i in ma.polygons[ia].vertices]
            tb = [b2g(vb[i]) for i in mb.polygons[ib].vertices]
            lo = Vector(max(min(p[i] for p in ta), min(p[i] for p in tb)) for i in range(3))
            hi = Vector(min(max(p[i] for p in ta), max(p[i] for p in tb)) for i in range(3))
            pts += [lo, hi]
    lo = Vector(min(p[i] for p in pts) for i in range(3))
    hi = Vector(max(p[i] for p in pts) for i in range(3))
    return lo, hi


RAY = Vector((0.5774, 0.6001, 0.5503)).normalized()


def inside(bvh, p):
    """Ray-parity inside test (assumes closed shells)."""
    n, o = 0, p
    while n < 200:
        hit = bvh.ray_cast(o, RAY)[0]
        if hit is None:
            break
        n, o = n + 1, hit + RAY * 1e-6
    return n & 1


def interference(a, b, lo, hi):
    """Sample the region box (glTF space) with jittered points; return (overlap volume mm3, max depth mm, sample count) where depth
    of a point in both solids = distance to the nearer of the two surfaces.  Unlike a vertex test this also works for
    coplanar plates."""
    import random
    rnd = random.Random(1)
    lo, hi = lo - Vector((3e-4,) * 3), hi + Vector((3e-4,) * 3)
    vol = (hi.x - lo.x) * (hi.y - lo.y) * (hi.z - lo.z)
    step = max(2.5e-4, (vol / 30000) ** (1 / 3))
    n = [max(1, round((hi[k] - lo[k]) / step)) for k in range(3)]
    cnt, deep = 0, 0.0
    for i in range(n[0]):
        for j in range(n[1]):
            for k in range(n[2]):
                g = Vector((lo.x + (i + rnd.random()) * (hi.x - lo.x) / n[0],
                            lo.y + (j + rnd.random()) * (hi.y - lo.y) / n[1],
                            lo.z + (k + rnd.random()) * (hi.z - lo.z) / n[2]))
                p = g2b(g)
                if inside(a["bvh"], p) and inside(b["bvh"], p):
                    cnt += 1
                    deep = max(deep, min(a["bvh"].find_nearest(p)[3], b["bvh"].find_nearest(p)[3]))
    return cnt * vol / (n[0] * n[1] * n[2]) * 1e9, deep * MM, cnt


def collisions(parts):
    dg = bpy.context.evaluated_depsgraph_get()
    for p in parts:
        oe = p["ob"].evaluated_get(dg)
        p["bvh"] = BVHTree.FromObject(p["ob"], dg)
        p["me"] = oe.to_mesh()
        p["bb"] = world_bbox_g(p["ob"])
        assert all(len(f.vertices) == 3 for f in p["me"].polygons)
    rows, near = [], []
    for i in range(len(parts)):
        for j in range(i + 1, len(parts)):
            a, b = parts[i], parts[j]
            pairs = a["bvh"].overlap(b["bvh"])
            tag = "mesh pair" if is_mesh_pair(a, b) else "COLLISION"
            if tag == "COLLISION" and (a["placeholder"] or b["placeholder"]):
                tag = "placeholder"  # stand-in solids have no bore/pocket, so overlaps with them are not real
            if pairs:
                lo, hi = region(a["ob"], b["ob"], pairs, a["me"], b["me"])
                vol, dp, cnt = interference(a, b, lo, hi)
                rows.append((a["id"], b["id"], tag, len(pairs), (hi - lo) * MM, (lo + hi) / 2 * MM, vol, dp, cnt))
            else:  # gap between non-overlapping neighbours (skipped when the boxes are >3 mm apart)
                gap = max(max(a["bb"][0][k] - b["bb"][1][k], b["bb"][0][k] - a["bb"][1][k], 0) for k in range(3))
                if gap < 0.003:
                    d = min(min(a["bvh"].find_nearest(v.co)[3] for v in b["me"].vertices),
                            min(b["bvh"].find_nearest(v.co)[3] for v in a["me"].vertices))
                    near.append((a["id"], b["id"], d * MM))
    return rows, near


def report(name, parts):
    rows, near = collisions(parts)
    log(f"\n=== {name}: per-part world bbox (mm, glTF space)")
    for p in parts:
        lo, hi = p["bb"]
        log(f"  {p['id']:12s} {p['family']:12s} min {fmt(lo)} max {fmt(hi)} size {fmt(hi - lo)}"
            + ("  [PLACEHOLDER]" if p["placeholder"] else ""))
    lo = Vector(min(p["bb"][0][k] for p in parts) for k in range(3))
    hi = Vector(max(p["bb"][1][k] for p in parts) for k in range(3))
    real = [p for p in parts if not p["placeholder"]]
    rlo = Vector(min(p["bb"][0][k] for p in real) for k in range(3))
    rhi = Vector(max(p["bb"][1][k] for p in real) for k in range(3))
    log(f"  ASSEMBLY bbox min {fmt(lo)} max {fmt(hi)} size {fmt(hi - lo)}")
    log(f"  (real GLBs only) min {fmt(rlo)} max {fmt(rhi)} size {fmt(rhi - rlo)}")
    log(f"\n=== {name}: overlapping part pairs (tri-pairs = exact triangle intersections; region = bbox of the intersection curves; vol/depth = sampled overlap volume and max interference depth (distance to the nearer surface; unreliable when pts is tiny); mm, glTF axes)")
    log("  pair                          class       tri-pairs   region dx    dy     dz   |  centre x      y      z | vol mm3 depth")
    for a, b, tag, n, size, c, vol, dp, cnt in sorted(rows, key=lambda r: (r[2] != "COLLISION", -r[3])):
        log(f"  {a + ' / ' + b:29s} {tag:11s} {n:8d}   {size.x:8.2f} {size.y:6.2f} {size.z:6.2f}  | {c.x:8.1f} {c.y:6.1f} {c.z:6.1f} | {vol:7.2f} {dp:5.2f}  ({cnt} pts)")
    if not rows:
        log("  (none)")
    log(f"\n=== {name}: closest non-overlapping neighbours (box gap < 3 mm), min surface distance mm")
    for a, b, d in sorted(near, key=lambda r: r[2]):
        log(f"  {a + ' / ' + b:29s} {d:6.2f}")
    for p in parts:
        p["me"] = None
    return lo, hi


# --------------------------------------------------------------------------------------------- render
def setup_gpu(scene, samples):
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.device = "GPU"
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.use_denoising = True
    for den in ("OPTIX", "OPENIMAGEDENOISE"):
        try:
            cy.denoiser = den
            break
        except TypeError:
            continue
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    used = []
    for d in prefs.devices:
        d.use = d.type != "CPU"
        if d.use:
            used.append(f"{d.name} ({d.type})")
    assert used, "no GPU compute device available: refusing to render on the CPU"
    log(f"  render device: scene.cycles.device={cy.device}, compute_device_type={prefs.compute_device_type}, "
        f"enabled={used}, denoiser={cy.denoiser}, samples={samples}")
    scene.render.resolution_x = scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"


def studio(scene):
    w = bpy.data.worlds.new("studio")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.55, 0.55, 0.53, 1)
    bg.inputs["Strength"].default_value = 1.0
    scene.world = w
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.color, sun.data.angle = 2.2, (1.0, 0.93, 0.80), math.radians(6)
    sun.rotation_euler = g2b((-0.5, 0.7, 0.6)).to_track_quat("Z", "Y").to_euler()
    fill = bpy.data.objects.new("fill", bpy.data.lights.new("fill", "AREA"))
    fill.data.energy, fill.data.size, fill.data.color = 2.5, 0.25, (1.0, 0.97, 0.92)
    fill.location = g2b((0.35, 0.1, 0.45))
    fill.rotation_euler = (-fill.location).to_track_quat("-Z", "Y").to_euler()
    for o in (sun, fill):
        scene.collection.objects.link(o)


def box_corners(lo, hi):
    return [g2b((x, y, z)) for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]


def aim_camera(cam, corners, back_g, ortho):
    """Place camera on the glTF-space direction `back_g` (from target towards camera) so `corners` fill the frame."""
    scene = bpy.context.scene
    ctr = sum(corners, Vector()) / len(corners)
    radius = max((c - ctr).length for c in corners)
    back = g2b(back_g).normalized()
    rot = (-back).to_track_quat("-Z", "Y")
    R = rot.to_matrix()
    cam.rotation_euler = rot.to_euler()
    cam.data.sensor_width, cam.data.lens = 36, 35
    cam.data.clip_start, cam.data.clip_end = 0.01, 10
    lo = lambda k: min((R.transposed() @ (c - ctr))[k] for c in corners)
    hi = lambda k: max((R.transposed() @ (c - ctr))[k] for c in corners)
    ctr = ctr + R @ Vector(((lo(0) + hi(0)) / 2, (lo(1) + hi(1)) / 2, 0))  # centre the projected extents
    if ortho:
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = max(hi(0) - lo(0), hi(1) - lo(1)) * 1.12
        cam.location = ctr + back * radius * 4
    else:
        cam.data.type = "PERSP"
        tan = math.tan(cam.data.angle / 2) * 0.9
        d = radius * 2
        while d < 100:
            loc = ctr + back * d
            vs = [R.transposed() @ (c - loc) for c in corners]
            if all(-v.z > 1e-4 and abs(v.x) / -v.z < tan and abs(v.y) / -v.z < tan for v in vs):
                break
            d *= 1.04
        cam.location = ctr + back * d
    scene.camera = cam
    return rot


def render_views(name, parts, lo, hi, outdir, samples):
    scene = bpy.context.scene
    setup_gpu(scene, samples)
    studio(scene)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    train = [p for p in parts if p["family"] in {"spur_gear", "bevel_gear", "ratchet", "pawl"}]
    tlo = Vector(min(p["bb"][0][k] for p in train) for k in range(3))
    thi = Vector(max(p["bb"][1][k] for p in train) for k in range(3))
    s30, c30 = math.sin(math.radians(30)), math.cos(math.radians(30))
    views = [
        ("front", (lo, hi), (0, 0, 1), True),
        ("threequarter", (lo, hi), (-s30 * c30, s30, c30 * c30), False),
        ("side", (lo, hi), (1, 0, 0), True),
        ("closeup_train", (tlo, thi), (0, 0, 1), True),
    ]
    for vname, (a, b), back, ortho in views:
        rot = aim_camera(cam, box_corners(a, b), Vector(back), ortho)
        if vname == "front":  # axis check: the front camera looks along Blender +Y
            fwd = rot @ Vector((0, 0, -1))
            assert (fwd - Vector((0, 1, 0))).length < 1e-6, f"front camera looks along {fwd}"
        scene.render.filepath = str(outdir / f"{name}_{vname}.png")
        t = time.time()
        bpy.ops.render.render(write_still=True)
        log(f"  rendered {scene.render.filepath} in {time.time() - t:.1f}s")


# --------------------------------------------------------------------------------------------- main
def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--machine", default="all")
    ap.add_argument("--out", default=str(ROOT / ".scratch" / "preview"))
    ap.add_argument("--no-render", action="store_true")
    ap.add_argument("--samples", type=int, default=40)
    ap.add_argument("--poses", default=str(ROOT / ".scratch" / "poses.json"))
    ap.add_argument("--models", default=str(ROOT / "src" / "client" / "public" / "assets" / "models"))
    a = ap.parse_args(argv)
    poses = json.load(open(a.poses))
    names = [m for m, v in poses.items() if isinstance(v, dict) and "sockets" in v]
    if a.machine != "all":
        names = [a.machine]
    outdir = Path(a.out).resolve()  # absolute: Blender resolves relative render paths against the drive root
    outdir.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        log(f"\n######## {name}")
        parts = build_machine(name, poses[name], Path(a.models))
        lo, hi = report(name, parts)
        if not a.no_render:
            render_views(name, parts, lo, hi, outdir, a.samples)
    log(f"\ntotal runtime {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
