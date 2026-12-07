"""gen_decor_props.py - two small flourish props (DECOR_ITEMS oil_can and flower_pot), procedural, no external assets.

    "$B" -b --factory-startup --python blender/scripts/gen_decor_props.py -- <out_root> <asset_src_dir>

Writes <out_root>/shared/oil_can/oil_can.glb and <out_root>/shared/flower_pot/flower_pot.glb (glTF Y-up, metres, origin at
the base centre, no Draco, no meshopt) and saves the .blend files to <asset_src_dir>/decor/ (never into the repo).
Each prop is one mesh with one material per colour. The client rescales every prop to a 2.6 cm longest side (decor.ts).
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1:]
OUT_ROOT, ASSET_SRC = Path(ARGS[0]), Path(ARGS[1])


def lin(hex_):
    c = [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    f = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (f(c[0]), f(c[1]), f(c[2]), 1.0)


def material(name, hex_, metallic=0.0, roughness=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = lin(hex_)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return m


def frame_perp(t):
    ref = Vector((0, 1, 0)) if abs(t.z) > 0.9 else Vector((0, 0, 1))
    u1 = t.cross(ref).normalized()
    return u1, t.cross(u1).normalized()


class Builder:
    """Collects parts into one bmesh; each part gets a material slot index."""

    def __init__(self, mats):
        self.bm = bmesh.new()
        self.mats = mats  # list of Blender materials; index = slot

    def _tag(self, n0, slot):
        self.bm.faces.ensure_lookup_table()
        for f in list(self.bm.faces)[n0:]:
            f.material_index = slot

    def cone(self, base, top, r1, r2, slot, segs=20):
        """Frustum (or cylinder when r1 == r2) from base point to top point, closed."""
        bm = self.bm
        n0 = len(bm.faces)
        axis = top - base
        depth = axis.length
        mid = (base + top) / 2
        rot = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
        mtx = Matrix.Translation(mid) @ rot
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth, matrix=mtx)
        self._tag(n0, slot)

    def tube(self, pts, radii, slot, sides=10):
        """A closed tube through `pts` with a radius per point, capped at both ends."""
        bm = self.bm
        n0 = len(bm.faces)
        rings = []
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            u1, u2 = frame_perp(t)
            r = radii[i]
            rings.append([bm.verts.new(p + (u1 * math.cos(a) + u2 * math.sin(a)) * r)
                          for a in (2 * math.pi * k / sides for k in range(sides))])
        bm.verts.ensure_lookup_table()
        for a, b in zip(rings, rings[1:]):
            for k in range(sides):
                bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
        self._tag(n0, slot)

    def ball(self, centre, radius, slot, scale=(1, 1, 1), segs=12, rings=8):
        bm = self.bm
        n0 = len(bm.faces)
        sx, sy, sz = scale
        mtx = Matrix.Translation(centre) @ Matrix.Diagonal(Vector((sx, sy, sz, 1.0)))
        bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius, matrix=mtx)
        self._tag(n0, slot)

    def finish(self, name):
        bm = self.bm
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for m in self.mats:
            me.materials.append(m)
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def export(ob, out_glb: Path, blend: Path):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend))
    known = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    kw = dict(export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_normals=True,
              export_materials="EXPORT", export_image_format="NONE", export_extras=False,
              export_draco_mesh_compression_enable=False, export_meshopt_compression_enable=False,
              export_animations=False, export_skins=False, export_cameras=False, export_lights=False)
    bpy.ops.export_scene.gltf(filepath=str(out_glb), **{k: v for k, v in kw.items() if k in known})
    print("EXPORTED", out_glb, out_glb.stat().st_size, "bytes")


def oil_can():
    brass = material("Mat_Brass", "#C9A227", metallic=0.8, roughness=0.35)
    b = Builder([brass])
    # squat body, base at z=0
    b.cone(Vector((0, 0, 0)), Vector((0, 0, 0.034)), 0.020, 0.020, 0, segs=28)
    b.cone(Vector((0, 0, 0.034)), Vector((0, 0, 0.036)), 0.020, 0.016, 0, segs=28)  # shoulder
    # long tapered spout, rising from the front lower side
    b.tube([Vector((0.016, 0, 0.008)), Vector((0.034, 0, 0.026)), Vector((0.052, 0, 0.050))],
           [0.0042, 0.0026, 0.0010], 0, sides=10)
    # curved handle on the back, a D loop
    arc = []
    for k in range(9):
        a = math.pi * k / 8
        arc.append(Vector((-0.016 - 0.012 * math.sin(a), 0, 0.017 + 0.011 * math.cos(a))))
    b.tube(arc, [0.0028] * len(arc), 0, sides=8)
    # thumb pump on top: stem and cap
    b.tube([Vector((0, 0, 0.034)), Vector((0, 0, 0.046))], [0.0026, 0.0026], 0, sides=8)
    b.cone(Vector((0, 0, 0.046)), Vector((0, 0, 0.051)), 0.0095, 0.0095, 0, segs=18)
    return b.finish("oil_can")


def flower_pot():
    terra = material("Mat_Terracotta", "#B5623A", metallic=0.0, roughness=0.8)
    soil = material("Mat_Soil", "#5B3A24", metallic=0.0, roughness=0.95)
    petal_a = material("Mat_PetalLamp", "#FFC66D", metallic=0.0, roughness=0.45)
    petal_b = material("Mat_PetalCream", "#F2E6CF", metallic=0.0, roughness=0.45)
    leaf = material("Mat_Teal", "#1F5C5C", metallic=0.0, roughness=0.55)
    b = Builder([terra, soil, petal_a, petal_b, leaf])
    # pot: a frustum, wider at the rim, base at z=0
    b.cone(Vector((0, 0, 0)), Vector((0, 0, 0.032)), 0.018, 0.024, 0, segs=28)
    # rim: a torus-like tube around the top edge
    rim = []
    for k in range(25):
        a = 2 * math.pi * k / 24
        rim.append(Vector((0.0255 * math.cos(a), 0.0255 * math.sin(a), 0.032)))
    b.tube(rim, [0.0032] * len(rim), 0, sides=8)
    # soil disc just below the rim
    b.cone(Vector((0, 0, 0.026)), Vector((0, 0, 0.029)), 0.0225, 0.0225, 1, segs=24)
    # three stylised flowers: stem, two leaves, a head of five petals and a centre
    heads = [(-0.012, -0.006, 0.072, 0.0), (0.011, -0.007, 0.080, 0.9), (0.001, 0.012, 0.066, 2.2)]
    for i, (x, y, top, rot) in enumerate(heads):
        base = Vector((x, y, 0.029))
        tip = Vector((x, y, top))
        b.tube([base, (base + tip) / 2 + Vector((0, 0, 0)), tip], [0.0012, 0.0011, 0.0010], 4, sides=6)
        for s, side in enumerate((1, -1)):
            lx = x + side * 0.009 * math.cos(rot)
            ly = y + side * 0.009 * math.sin(rot)
            b.ball(Vector((lx, ly, top - 0.012)), 0.0065, 4, scale=(1.5, 0.7, 0.25))
        petal_mat = 2 if i % 2 == 0 else 3
        for k in range(5):
            a = rot + 2 * math.pi * k / 5
            px = x + 0.0088 * math.cos(a)
            py = y + 0.0088 * math.sin(a)
            b.ball(Vector((px, py, top + 0.002)), 0.0056, petal_mat, scale=(1.0, 1.0, 0.35), segs=8, rings=5)
        b.ball(Vector((x, y, top + 0.002)), 0.0042, 2, segs=8, rings=5)
    return b.finish("flower_pot")


if __name__ == "__main__":
    for name, fn in (("oil_can", oil_can), ("flower_pot", flower_pot)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        ob = fn()
        export(ob, OUT_ROOT / "shared" / name / f"{name}.glb", ASSET_SRC / "decor" / f"{name}.blend")
