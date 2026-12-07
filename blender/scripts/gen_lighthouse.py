"""gen_lighthouse.py - the Saltwind Lighthouse set: the housing and the lens (forge family 'lighthouse', Machines agent).

    "$B" --background --factory-startup --python-exit-code 1 --python blender/scripts/forge.py -- \
         --family lighthouse --only lighthouse_base,lighthouse_lens --out-root <dir> --owner Machines

Built in mm in glTF model space (+Y up, front = +Z), exported in metres. gen_mech_common / gen_ct_common supply the shell toolkit; the family is the
Clock Tower's (same helpers, same QA gate). The poses of the eleven sockets are the blueprint's (src/shared/content/blueprints/lighthouse.ts): the
poses table below is the GLB half of that contract and tests/ holds the two together.

lighthouse_base  150 x 300 x 105. Origin: the machine axis x = 0, z = 0 on the plinth floor y = 0. A walnut plinth (y 0 to 12), an open-front machine
                 room (teal side walls and back board with cream trim; the back board's front face is z = -35 mm, so the rear gears clear it by 1.3 mm
                 and the whole gear train shows face-on from +Z), three brass axle pins, a walnut roof deck (y 118 to 122.5, a round clearance hole for
                 the bearing block and the shaft), a hollow striped tower (four teal and cream bands, radius 36 mm falling to 27 mm), a brass gallery
                 with a railing, a glazed twelve-sided lantern, a teal roof and a brass finial (top at y 300). The root node Lighthouse_Plinth carries
                 only the casing (cream and teal: side walls, back board, trim and the four tower bands), so the X-ray fade leaves everything else solid.
lighthouse_lens  44 x 41 x 45. The lens: a brass lamp carrier that turns on the shaft. Origin at its middle, rotation axis local Z (the shaft's convention:
                 local +Z points down the tower once posed with Rx(+90), so local -Z is up). A glowing mantle sleeve (LighthouseLens_Bulb), two opposed
                 brass-framed Fresnel bullseyes on local +X and -X, a base plate and a top cap with a 4.3 mm bore (the shaft is 4.0 mm), four posts and
                 four tie bars. Not grabbable: no COL_Grab.
"""
from __future__ import annotations

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bmesh
from mathutils import Matrix, Quaternion, Vector

import gf_common as gf
from lib import empties, materials

import gen_mech_common as mc
import gen_ct_common as ct

FAMILY = "lighthouse"
STONE, WALNUT, CREAM, TEAL, BRASS, GLASS, ABRASS, EMISSIVE = ("Mat_Stone", "Mat_Walnut", "Mat_CreamEnamel", "Mat_TealPaint", "Mat_PolishedBrass",
                                                              "Mat_WarmGlass", "Mat_AgedBrass", "Mat_WarmEmissive")

# The repository keeps its material library under src/client/public (the proxy constants of the shared parts come from there).
_LIB = gf.REPO_ROOT / "src" / "client" / "public" / "assets" / "materials" / "library.json"
if not materials.LIBRARY_JSON.exists() and _LIB.exists():
    materials.LIBRARY_JSON = _LIB

PARAMS = {
    "lighthouse_base": dict(deck_y0=118.0, deck_y1=122.5, tower_y1=214.5, r0=36.0, r1=27.0, wall=2.4),
    "lighthouse_lens": dict(height=45.0, bore=4.3, panel_x=18.0),
}

# The eleven sockets of the housing: the blueprint's poses (metres, glTF quaternion x y z w), in slot order. (slot, node, family, accepts, intended, depends, pos, quat)
SPUR = ["spur_gear", "gear_spur_10_m1", "gear_spur_12_m1", "gear_spur_16_m1", "gear_spur_18_m1", "gear_spur_20_m1", "gear_spur_22_m1", "gear_spur_24_m1"]
SOCKETS = [
    ("pinion", "GearPinion", "spur_gear", SPUR, "gear_spur_10_m1", [], (-0.036, 0.0665, -0.0095), (0.0, 0.0, 0.15643446504023087, 0.9876883405951378)),
    ("spring", "Spring", "spring", ["spring", "spring_standard", "spring_worn"], "spring_standard", [], (-0.036, 0.0665, 0.0041), (0.0, 0.0, 0.0, 1.0)),
    ("key", "Key", "winding_key", ["winding_key"], "winding_key", ["spring"], (-0.036, 0.0665, 0.0111), (0.0, 0.0, 0.0, 1.0)),
    ("mid_gear", "GearMid", "spur_gear", SPUR, "gear_spur_12_m1", [], (-0.036, 0.095, -0.0095), (0.0, 0.0, 0.13052619222005157, 0.9914448613738104)),
    ("mid_pinion", "GearMidPinion", "spur_gear", SPUR, "gear_spur_12_m1", [], (-0.036, 0.095, -0.0261), (0.0, 0.0, 0.0, 1.0)),
    ("drive_gear", "GearDrive", "spur_gear", SPUR, "gear_spur_16_m1", [], (0.0, 0.095, -0.0261), (0.0, 0.0, 0.0980171403295606, 0.9951847266721969)),
    ("bevel_a", "BevelA", "bevel_gear", ["bevel_gear", "gear_bevel_12"], "gear_bevel_12", [], (0.0, 0.095, -0.011), (0.0, 0.0, 0.0, 1.0)),
    ("bevel_b", "BevelB", "bevel_gear", ["bevel_gear", "gear_bevel_12"], "gear_bevel_12", [], (0.0, 0.1074, 0.0),
     (0.7010574033024787, -0.09229595809690556, 0.09229595809690556, 0.7010574033024787)),
    ("bearing_foot", "BearingFoot", "structural", ["structural", "bearing_pillow_block"], "bearing_pillow_block", [], (0.0, 0.123, 0.0), (0.7071068, 0.0, 0.0, 0.7071068)),
    ("shaft", "Shaft", "shaft", ["shaft", "shaft_long"], "shaft_long", ["bevel_b", "bearing_foot"], (0.0, 0.189, 0.0), (0.7071068, 0.0, 0.0, 0.7071068)),
    ("lens", "Lens", "structural", ["structural", "lighthouse_lens"], "lighthouse_lens", ["shaft"], (0.0, 0.2445, 0.0), (0.7071068, 0.0, 0.0, 0.7071068)),
]
VERTICAL = {"bevel_b", "bearing_foot", "shaft", "lens"}                 # their local +Z points down the tower: seatsAlong [0, -1, 0]


# ======================================================================================
# toolkit (mm, world axes, +Y up, front +Z): the Clock Tower's, plus a grid box for the big flats
# ======================================================================================
def sq(h):
    return [(-h, -h), (h, -h), (h, h), (-h, h)]


def hp(poly, z0, z1, bevel=0.0, holes=()):
    """Prism whose axis is world Z: polygon in the xy plane, extruded between z0 and z1."""
    return ct.shell_prism(poly, z0, z1, bevel, holes=list(holes))


def vp(poly, y0, y1, bevel=0.0, holes=()):
    """Prism whose axis is world Y: polygon of (x, z) pairs, extruded between y0 and y1."""
    f = lambda ring: [(x, -z) for x, z in ring]
    bm = ct.shell_prism(f(poly), y0, y1, bevel, holes=[f(h) for h in holes])
    mc.place(bm, bm.verts, (0.0, 0.0, 0.0), (0.0, 1.0, 0.0))
    return bm


def put(dst, shell, slot=0):
    ct.merge(dst, shell, slot)


def box(lo, hi, bevel=0.4):
    return ct.shell_box(lo, hi, bevel)


def gbox(lo, hi, bevel=0.4, cell=8.0):
    """A chamfered box whose faces are split into a grid of about `cell` mm: the baked vertex AO needs vertices on the big flats."""
    bm = ct.new()
    verts = bmesh.ops.create_cube(bm, size=1.0)["verts"]
    lo, hi = Vector(lo), Vector(hi)
    c, d = (lo + hi) / 2, hi - lo
    for v in verts:
        v.co = Vector((c.x + v.co.x * d.x, c.y + v.co.y * d.y, c.z + v.co.z * d.z))
    for axis in range(3):
        n = max(0, math.ceil(d[axis] / cell) - 1)
        if n:
            es = [e for e in bm.edges if abs(e.verts[0].co[axis] - e.verts[1].co[axis]) > 1e-6
                  and all(abs(e.verts[0].co[k] - e.verts[1].co[k]) < 1e-6 for k in range(3) if k != axis)]
            bmesh.ops.subdivide_edges(bm, edges=es, cuts=n, use_grid_fill=True)
    if bevel > 0:
        on = lambda co, k: min(abs(co[k] - lo[k]), abs(co[k] - hi[k])) < 1e-6
        sel = [e for e in bm.edges if sum(1 for k in range(3) if on(e.verts[0].co, k) and on(e.verts[1].co, k) and abs(e.verts[0].co[k] - e.verts[1].co[k]) < 1e-6) >= 2]
        bmesh.ops.bevel(bm, geom=sel, offset=bevel, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True, loop_slide=True)
    mc.clean(bm)
    return bm


def arch(hw, y0, ysp, n=12):
    """Round-headed outline (x, y): flat bottom at y0, springing at ysp, semicircle of radius hw."""
    return [(-hw, y0), (hw, y0)] + ct.arc((0.0, ysp), hw, 0, 180, n)


def horseshoe(ri, ro, y0, ysp, n=12):
    """The band between two concentric arches (inner radius ri, outer ro), open at the bottom."""
    return [(-ro, y0), (-ri, y0)] + ct.arc((0.0, ysp), ri, 180, 0, n) + [(ri, y0), (ro, y0)] + ct.arc((0.0, ysp), ro, 0, 180, n)


def lathe_y(loop, nseg, loc):
    """Solid of revolution about the vertical axis through loc; loop = [(r, height)]."""
    return ct.lathe_along(loop, nseg, (0.0, 1.0, 0.0), loc)


def lathe_z(loop, nseg, loc):
    """Solid of revolution about the +Z axis through loc; loop = [(r, depth)]."""
    return ct.lathe_along(loop, nseg, (0.0, 0.0, 1.0), loc)


def ball_y(c, r, nseg=12, nr=6):
    loop = [(0.0, r)] + [(r * math.sin(math.pi * i / nr), r * math.cos(math.pi * i / nr)) for i in range(1, nr)] + [(0.0, -r)]
    return lathe_y(loop, nseg, c)


def rot_y(bm, deg):
    bmesh.ops.rotate(bm, cent=(0.0, 0.0, 0.0), matrix=Matrix.Rotation(math.radians(deg), 3, "Y"), verts=bm.verts)
    return bm


def tilt(bm, yp, zp, alpha):
    """Lean a shell that stands on the front of the tower so its top follows the taper (rotation about X through (y yp, z zp))."""
    bmesh.ops.rotate(bm, cent=(0.0, yp, zp), matrix=Matrix.Rotation(-alpha, 3, "X"), verts=bm.verts)
    return bm


def at(bm, d):
    return ct.move(bm, d)


def polar(r, deg):
    return (r * math.cos(math.radians(deg)), r * math.sin(math.radians(deg)))


def ngon(apothem, n=12, phase=0.0):
    """Regular polygon (x, z) with a flat facing +Z and +X (vertices at 15 + 30 k degrees for n = 12)."""
    R = apothem / math.cos(math.pi / n)
    return [polar(R, phase + 180.0 / n + 360.0 * k / n) for k in range(n)]


def ring_path(R, y, n=48):
    return [Vector((R * math.cos(2 * math.pi * k / n), y, R * math.sin(2 * math.pi * k / n))) for k in range(n)]


def torus_y(R, y, r, nseg=48, nsec=8):
    """A round-section ring of radius R at height y (a rail)."""
    bm = ct.new()
    sec = [(r * math.cos(2 * math.pi * k / nsec), r * math.sin(2 * math.pi * k / nsec)) for k in range(nsec)]
    mc.sweep(bm, ring_path(R, y, nseg), (0.0, 1.0, 0.0), sec, closed=True)
    mc.clean(bm)
    return bm


def finish(bm, name, mats, parent=None):
    return mc.make_object(bm, name, mats, parent)


def root_gf(obj, entry, **extra):
    obj["gf"] = dict(id=entry["id"], family=FAMILY, **extra)


def lerp(a, b, t):
    return a + (b - a) * t


# ======================================================================================
# lighthouse_base
# ======================================================================================
WALL_IN, WALL_OUT = 66.0, 69.5                      # inner and outer face of the machine-room side walls (x)
BOARD_FRONT = -35.0                                  # the back board's front face (z)
ROOM_Y0, ROOM_Y1 = 12.0, 118.0                       # plinth top and deck underside
Z_BACK, Z_FRONT = -37.5, 37.0                        # walls: back and front edge (z)


def tower_r(p, y):
    return lerp(p["r0"], p["r1"], (y - p["deck_y1"]) / (p["tower_y1"] - p["deck_y1"]))


def tower_band(p, k, foot=False):
    """One hollow band of the tapering tower: [y0, y1] of band k of 4. A flare at the foot of the band hides the joint under the one below."""
    y0 = lerp(p["deck_y1"], p["tower_y1"], k / 4.0)
    y1 = lerp(p["deck_y1"], p["tower_y1"], (k + 1) / 4.0)
    t = p["wall"]
    out = []
    if foot:
        out += [(tower_r(p, y0) + 2.2, y0), (tower_r(p, y0) + 2.2, y0 + 2.6), (tower_r(p, y0) + 1.0, y0 + 3.6), (tower_r(p, y0 + 4.5), y0 + 4.5)]
        lo = y0 + 4.5
    else:
        out += [(tower_r(p, y0) + 0.8, y0), (tower_r(p, y0) + 0.8, y0 + 1.0), (tower_r(p, y0 + 2.0), y0 + 2.0)]
        lo = y0 + 2.0
    n = 3
    for i in range(1, n + 1):                                          # extra rings so the baked AO has vertices along the band
        y = lerp(lo, y1, i / n)
        out.append((tower_r(p, y), y))
    inner = [(out[-1][0] - t, y1), (out[0][0] - t, y0)]                  # the bore wall is never seen: two points
    return lathe_y(out + inner, 48, (0.0, 0.0, 0.0))


def casing(entry, p):
    """The root mesh: cream and teal only (the X-ray shell): machine-room walls, back board, trim and the tower bands."""
    bm = ct.new()
    put(bm, gbox((-67.4, ROOM_Y0 + 0.3, -37.2), (67.4, ROOM_Y1 - 0.3, BOARD_FRONT), 0.3, 12.0), 1)             # back board (front face at -35)
    for sx in (-1, 1):
        lo, hi = sorted((sx * WALL_IN, sx * WALL_OUT))
        put(bm, gbox((lo, ROOM_Y0, Z_BACK), (hi, ROOM_Y1, Z_FRONT), 0.4, 12.0), 1)                              # side walls
        o0, o1 = sorted((sx * (WALL_OUT - 0.1), sx * (WALL_OUT + 0.9)))                                         # raised cream panel frame on the outside
        for (z0, z1, y0, y1, e) in ((-30.0, 30.0, 28.0, 30.2, 0.0), (-30.0, 30.0, 96.8, 99.0, 0.0), (-29.7, -27.9, 29.9, 97.1, 0.12), (27.9, 29.7, 29.9, 97.1, 0.12)):
            put(bm, box((o0 + e if sx < 0 else o0, y0, z0), (o1 - e if sx > 0 else o1, y1, z1), 0.25), 0)
        i0, i1 = sorted((sx * (WALL_IN - 1.2), sx * (WALL_IN + 0.3)))                                           # inside: skirting and cornice rail
        put(bm, box((i0, ROOM_Y0 + 0.2, Z_BACK + 3.0), (i1, ROOM_Y0 + 6.0, Z_FRONT - 4.0), 0.3), 0)
        put(bm, box((i0, ROOM_Y1 - 5.0, Z_BACK + 3.0), (i1, ROOM_Y1 - 0.2, Z_FRONT - 4.0), 0.3), 0)
        p0, p1 = sorted((sx * (WALL_IN - 1.4), sx * (WALL_OUT + 0.8)))                                          # front pilaster of the room
        put(bm, gbox((p0, ROOM_Y0 + 7.0, Z_FRONT - 3.2), (p1, ROOM_Y1 - 7.0, Z_FRONT + 1.6), 0.6, 14.0), 0)      # shaft: ends flat on the blocks
        put(bm, box((p0 - 0.7, ROOM_Y0 + 0.2, Z_FRONT - 4.0), (p1 + 0.7, ROOM_Y0 + 7.0, Z_FRONT + 2.4), 0.5), 0)  # foot block
        put(bm, box((p0 - 0.7, ROOM_Y1 - 7.0, Z_FRONT - 4.0), (p1 + 0.7, ROOM_Y1 - 0.2, Z_FRONT + 2.4), 0.5), 0)  # and capital
    put(bm, box((-65.0, ROOM_Y0 + 0.2, BOARD_FRONT + 0.05), (65.0, ROOM_Y0 + 5.0, BOARD_FRONT + 0.9), 0.25), 0)  # board: skirting
    put(bm, box((-65.0, ROOM_Y1 - 4.4, BOARD_FRONT + 0.05), (65.0, ROOM_Y1 - 0.2, BOARD_FRONT + 0.8), 0.25), 0)  # and cornice
    for x0, x1 in ((-64.9, -62.3), (62.3, 64.9)):                                                              # board: the two tall mouldings
        put(bm, box((x0, ROOM_Y0 + 4.7, BOARD_FRONT + 0.05), (x1, ROOM_Y1 - 4.1, BOARD_FRONT + 0.7), 0.25), 0)
    for x0, x1, y0, y1, zt in ((-55.0, 55.0, 18.5, 20.1, 1.2), (-55.0, 55.0, 41.9, 43.5, 1.2), (-54.8, -53.5, 19.6, 42.4, 1.0), (53.5, 54.8, 19.6, 42.4, 1.0)):
        put(bm, box((x0, y0, BOARD_FRONT + 0.05), (x1, y1, BOARD_FRONT + zt), 0.2), 0)                         # the low wainscot panel
    for k in range(4):                                                                                         # the tower
        put(bm, tower_band(p, k, foot=(k == 0)), 1 if k % 2 == 0 else 0)
    return bm


def foot(entry, p, root):
    """The walnut plinth (a stepped profile in elevation, so the front face is one flat plane at z = 60) with brass studs."""
    bm = ct.new()
    prof = [(-75.0, 0.0), (75.0, 0.0), (75.0, 6.2), (73.6, 7.4), (73.6, 12.0), (-73.6, 12.0), (-73.6, 7.4), (-75.0, 6.2)]
    put(bm, hp(prof, -45.0, 60.0, 0.5), 0)
    for x in (-55.0, -33.0, 33.0, 55.0):                                                                       # domed studs on the apron
        put(bm, lathe_y([(0.0, 0.0), (2.3, 0.0), (2.3, 0.5), (1.7, 1.2), (0.0, 1.6)], 14, (x, 12.0, 51.0)), 1)
    for sx in (-1, 1):
        for z in (-38.0, 51.0):
            put(bm, lathe_y([(0.0, 0.0), (2.3, 0.0), (2.3, 0.5), (1.7, 1.2), (0.0, 1.6)], 14, (sx * 71.2, 12.0, z)), 1)
    return finish(bm, "LighthouseBase_Foot", [WALNUT, BRASS], root)


def squash(bm, sy):
    """Flatten a shell built about +Z into an oval (scale y)."""
    for v in bm.verts:
        v.co.y *= sy
    return bm


def plaques(entry, p, root):
    """Four painted medallions on the front of the plinth: brass rim, cream enamel ring, teal enamel disc, brass boss."""
    bm = ct.new()
    for x in (-58.0, -30.0, 30.0, 58.0):
        c = (x, 6.0, 59.7)
        ct.merge(bm, at(lathe_z([(0.0, 0.0), (4.6, 0.0), (4.6, 0.4), (4.0, 0.7), (0.0, 0.7)], 16, (0, 0, 0)), c), 0)               # cream face
        ct.merge(bm, at(lathe_z([(0.0, 0.3), (2.7, 0.3), (2.7, 0.8), (2.2, 1.0), (0.0, 1.0)], 16, (0, 0, 0)), c), 1)                 # teal centre
        ct.merge(bm, at(lathe_z([(4.2, 0.2), (5.4, 0.2), (5.4, 0.8), (5.0, 1.0), (4.2, 1.0)], 16, (0, 0, 0)), c), 2)                 # brass rim
        ct.merge(bm, at(lathe_z([(0.0, 0.8), (1.0, 0.8), (0.8, 1.1), (0.0, 1.2)], 10, (0, 0, 0)), c), 2)                              # boss
    return finish(bm, "LighthouseBase_Plaque", [CREAM, TEAL, BRASS], root)


def pins(entry, p, root):
    """Fixed axle pins of the three level axes, each from the back board to just past the frontmost part on its axis."""
    out = []
    z0 = -36.0                                                              # inside the back board
    for name, x, y, z_end, cap in (("PinMid", -36.0, 95.0, -1.9, "cap"), ("PinDrive", 0.0, 95.0, -5.0, "dome"), ("PinSpring", -36.0, 66.5, -17.1, "stub")):
        loop = [(0.0, z0), (5.2, z0), (5.2, -34.5), (4.3, -34.1), (3.5, -34.1)]                     # base flange, then the pin (3.5 mm in a 4.0 mm bore)
        if cap == "cap":
            loop += [(3.5, z_end + 0.85), (5.0, z_end + 0.85), (5.0, z_end + 1.75), (4.3, z_end + 2.4), (0.0, z_end + 2.4)]       # a retaining cap
        elif cap == "dome":                                                                                 # a domed head, no wider than the pin (the shaft passes just above it)
            loop += [(3.5, z_end - 0.9), (3.2, z_end - 0.1), (2.4, z_end + 0.7), (1.2, z_end + 1.4), (0.0, z_end + 1.7)]
        else:
            loop += [(3.5, z_end - 1.3), (2.8, z_end - 0.8), (0.0, z_end - 0.8)]                    # a stub: the spring brings its own arbor
        bm = lathe_z(loop, 28, (x, y, 0.0))
        out.append(finish(bm, "LighthouseBase_" + name, [ABRASS], root))
    return out


def deck(entry, p, root):
    """The walnut roof deck over the machine room, with a round hole for the bearing block and the shaft, a brass seat ring and four newel posts."""
    y0, y1 = p["deck_y0"], p["deck_y1"]
    slab = gbox((-72.0, y0, -39.5), (72.0, y1, 41.5), 0.8, 8.0)
    tool = lathe_y([(0.0, y0 - 2.0), (20.8, y0 - 2.0), (20.8, y1 + 2.0), (0.0, y1 + 2.0)], 48, (0.0, 0.0, 0.0))
    bm = mc.boolean(slab, [tool])
    ring = ct.new()
    ct.merge(ring, lathe_y([(20.8, y1 - 0.4), (24.2, y1 - 0.4), (24.2, y1 + 0.5), (23.4, y1 + 0.9), (20.8, y1 + 0.9)], 48, (0.0, 0.0, 0.0)), 0)
    for sx in (-1, 1):
        for z in (-35.5, 38.0):
            ct.merge(bm, lathe_y([(0.0, 0.0), (2.4, 0.0), (2.4, 0.8), (1.5, 1.6), (1.5, 6.0), (2.0, 6.6), (0.0, 6.8)], 16, (sx * 67.2, y1 - 0.2, z)), 0)
            ct.merge(ring, ball_y((sx * 67.2, y1 + 8.3, z), 1.9, 12, 6), 0)
    ct.merge(ring, box((-70.0, y0 + 1.2, 41.55), (70.0, y1 - 1.2, 42.05), 0.2), 0)                    # a brass binding strip on the front edge
    deck_obj = finish(bm, "LighthouseBase_Deck", [WALNUT], root)
    seat = finish(ring, "LighthouseBase_DeckRing", [ABRASS], root)
    return [deck_obj, seat]


def door_and_windows(entry, p, root):
    """The arched door at the foot of the tower, and three portholes up the front, each leaning with the taper."""
    alpha = math.atan((p["r0"] - p["r1"]) / (p["tower_y1"] - p["deck_y1"]))
    y_d = p["deck_y1"] + 1.2
    zf = tower_r(p, y_d) + 0.7                                              # front face of the door at its foot
    door = ct.new()
    ct.merge(door, hp(arch(5.6, y_d, y_d + 15.0, 12), zf - 2.6, zf, 0.3), 0)
    ct.merge(door, hp(horseshoe(5.6, 7.3, y_d, y_d + 15.0, 12), zf - 2.4, zf + 0.9, 0.3), 1)               # brass frame
    for y in (y_d + 5.0, y_d + 11.5):
        ct.merge(door, box((-5.7, y, zf - 0.2), (5.7, y + 1.1, zf + 0.5), 0.2), 1)                          # two straps
    ct.merge(door, ball_y((3.4, y_d + 9.0, zf + 0.7), 0.9, 8, 4), 1)                                       # the knob
    tilt(door, y_d, zf, alpha)
    door_obj = finish(door, "LighthouseBase_Door", [WALNUT, BRASS], root)
    pb = ct.new()
    for k in (1, 2, 3):
        y = lerp(p["deck_y1"], p["tower_y1"], (k + 0.5) / 4.0) + (0.0 if k != 1 else -1.0)
        zr = tower_r(p, y)
        ring = lathe_z([(3.1, -0.8), (5.0, -0.8), (5.0, 0.9), (4.4, 1.6), (3.1, 1.6)], 22, (0.0, 0.0, 0.0))
        glass = lathe_z([(0.0, -0.4), (3.3, -0.4), (3.3, 0.5), (0.0, 0.7)], 22, (0.0, 0.0, 0.0))
        for bmx, slot in ((ring, 0), (glass, 1)):
            at(bmx, (0.0, y, zr - 0.2))
            tilt(bmx, y, zr - 0.2, alpha)
            ct.merge(pb, bmx, slot)
    port = finish(pb, "LighthouseBase_Porthole", [BRASS, GLASS], root)
    return [door_obj, port]


def gallery(entry, p, root):
    """The brass gallery under the lantern: floor, twelve corbels, a balustrade of 12 turned posts and two rails."""
    yg = p["tower_y1"] - 1.0                                                # floor bottom 213.5, top 216.5
    bm = ct.new()
    put(bm, lathe_y([(6.6, yg), (34.0, yg), (35.4, yg + 0.8), (35.4, yg + 2.2), (34.6, yg + 3.0), (6.6, yg + 3.0)], 48, (0.0, 0.0, 0.0)), 0)
    put(bm, lathe_y([(6.6, yg + 3.0), (9.6, yg + 3.0), (9.6, yg + 4.4), (8.4, yg + 5.0), (6.6, yg + 5.0)], 32, (0.0, 0.0, 0.0)), 0)      # shaft bush
    post = [(0.0, 0.0), (1.1, 0.0), (1.1, 0.6), (0.6, 1.2), (0.6, 3.4), (1.3, 4.4), (0.6, 5.4), (0.6, 8.8), (1.1, 9.3), (0.0, 9.8)]
    for k in range(12):
        x, z = polar(33.2, 30.0 * k)
        put(bm, lathe_y(post, 8, (x, yg + 3.0, z)), 0)
    put(bm, torus_y(33.2, yg + 3.0 + 9.6, 1.0, 48, 6), 0)
    put(bm, torus_y(33.2, yg + 3.0 + 1.6, 0.8, 48, 5), 0)
    gal = finish(bm, "LighthouseBase_Gallery", [BRASS], root)
    bm = ct.new()
    for k in range(12):                                                     # corbels: a wedge (radial profile in x, y) under the floor, turned about the axis
        sh = hp([(p["r1"] - 1.0, yg + 0.4), (34.0, yg + 0.4), (34.0, yg - 0.6), (p["r1"] + 1.6, yg - 7.5)], -1.3, 1.3, 0.0)
        put(bm, rot_y(sh, 30.0 * k), 0)
    cor = finish(bm, "LighthouseBase_Corbel", [ABRASS], root)
    return [gal, cor]


def lantern(entry, p, root):
    """The glazed twelve-sided lantern room (y 219.5 to 270): floor, twelve brass mullions, glass panes, a glazing bar and a top ring."""
    yf = p["tower_y1"] + 5.0                                                # lantern floor top 219.5 (the gallery floor top is 216.5)
    ap = 29.6
    bm = ct.new()
    put(bm, vp(ngon(31.6), yf - 3.0, yf, 0.5, [ct.circle(6.6, 24)]), 0)                                    # floor with the shaft hole
    put(bm, vp(ngon(31.6), yf + 50.5, yf + 55.5, 0.5, [ct.circle(24.5, 36)]), 0)                          # top ring (open: the lens shows)
    put(bm, vp(ngon(31.9), yf + 49.8, yf + 51.2, 0.3, [ct.circle(26.0, 36)]), 1)
    R = ap / math.cos(math.pi / 12)
    for k in range(12):
        x, z = polar(R, 15.0 + 30.0 * k)
        put(bm, lathe_y([(0.0, 0.0), (1.3, 0.0), (1.3, 0.5), (1.0, 1.0), (1.0, 49.8), (1.3, 50.3), (1.3, 50.8), (0.0, 50.8)], 8, (x, yf, z)), 0)
        pane = box((-6.9, yf + 1.0, ap - 0.35), (6.9, yf + 49.8, ap + 0.35), 0.1)
        put(bm, rot_y(pane, 30.0 * (k - 3)), 2)
        bar = box((-7.4, yf + 24.2, ap - 0.7), (7.4, yf + 25.2, ap + 0.7), 0.15)
        put(bm, rot_y(bar, 30.0 * (k - 3)), 0)
    lan = finish(bm, "LighthouseBase_Lantern", [BRASS, ABRASS, GLASS], root)
    return lan


def roof(entry, p, root):
    """The teal lantern roof (a hollow cone, so the shaft's tip stands inside it) and the brass finial; the top of the machine is y 300.0."""
    y0 = p["tower_y1"] + 5.0 + 55.5                                         # 275.0: top of the lantern ring
    outer = [(36.0, y0), (36.0, y0 + 1.0), (34.6, y0 + 2.4)]
    n = 7
    for i in range(1, n + 1):
        t = i / n
        outer.append((lerp(34.6, 2.4, t ** 0.92) * (1.0 + 0.04 * math.sin(math.pi * t)), lerp(y0 + 2.4, y0 + 17.0, t)))
    top = outer[-1][1]
    inner = [(0.0, top), (0.0, top - 1.5)]
    for r, y in outer[:2:-1]:
        inner.append((max(r - 1.7, 0.5), y - 1.5))
    inner += [(32.9, y0 + 0.9), (32.9, y0)]
    loop = outer + inner
    bm = ct.new()
    put(bm, lathe_y(loop, 48, (0.0, 0.0, 0.0)), 0)
    rb = ct.new()
    ct.merge(rb, lathe_y([(0.0, top - 1.0), (3.2, top - 1.0), (3.2, top + 0.2), (2.3, top + 0.9), (0.0, top + 0.9)], 24, (0.0, 0.0, 0.0)), 0)
    ct.merge(rb, ball_y((0.0, top + 3.4, 0.0), 2.6, 16, 8), 0)
    ct.merge(rb, lathe_y([(0.0, 0.0), (1.1, 0.0), (0.5, 1.2), (0.0, 300.0 - (top + 5.6))], 12, (0.0, top + 5.6, 0.0)), 0)       # the spike: its tip is y 300.0
    roof_obj = finish(bm, "LighthouseBase_Roof", [TEAL], root)
    fin = finish(rb, "LighthouseBase_Finial", [BRASS], root)
    return [roof_obj, fin]


def dial(entry, p, root):
    """A keeper's gauge on the back board (to the right of the gear train): cream enamel face, brass bezel, twelve ticks, a needle."""
    x, y, z = 43.0, 66.0, BOARD_FRONT
    bm = ct.new()
    ct.merge(bm, lathe_z([(0.0, -0.4), (13.4, -0.4), (13.4, 0.3), (12.6, 0.9), (0.0, 0.9)], 40, (x, y, z)), 0)
    bz = bm
    ct.merge(bz, lathe_z([(12.8, -0.8), (15.6, -0.8), (15.6, 0.9), (14.6, 1.7), (13.2, 1.7), (12.8, 1.0)], 40, (x, y, z)), 1)
    for h in range(12):
        a = math.radians(30.0 * h)
        cx, cy = x + 10.6 * math.sin(a), y + 10.6 * math.cos(a)
        ln = 2.6 if h % 3 == 0 else 1.6
        sh = ct.shell_prism([(-0.35, -ln / 2), (0.35, -ln / 2), (0.35, ln / 2), (-0.35, ln / 2)], z + 0.7, z + 1.2, 0.0)
        bmesh.ops.rotate(sh, cent=(0.0, 0.0, 0.0), matrix=Matrix.Rotation(-a, 3, "Z"), verts=sh.verts)
        ct.merge(bz, ct.move(sh, (cx, cy, 0.0)), 1)
    na = math.radians(38.0)
    nd = ct.shell_prism([(-0.5, -2.0), (0.5, -2.0), (0.2, 9.0), (-0.2, 9.0)], z + 1.3, z + 1.8, 0.0)
    bmesh.ops.rotate(nd, cent=(0.0, 0.0, 0.0), matrix=Matrix.Rotation(-na, 3, "Z"), verts=nd.verts)
    ct.merge(bz, ct.move(nd, (x, y, 0.0)), 1)
    ct.merge(bz, lathe_z([(0.0, 1.0), (1.8, 1.0), (1.8, 2.1), (0.0, 2.5)], 14, (x, y, z)), 1)
    mx, my, mz = 0.0, 31.0, BOARD_FRONT + 0.05                                                     # a compass roundel on the lower panel
    ct.merge(bm, lathe_z([(0.0, 0.0), (8.2, 0.0), (8.2, 0.3), (7.6, 0.6), (0.0, 0.6)], 28, (mx, my, mz)), 0)
    ct.merge(bm, lathe_z([(7.8, 0.1), (9.3, 0.1), (9.3, 0.7), (8.8, 0.9), (7.8, 0.9)], 28, (mx, my, mz)), 1)
    ct.merge(bm, lathe_z([(0.0, 0.25), (4.6, 0.25), (4.6, 0.5), (4.1, 0.7), (0.0, 0.7)], 24, (mx, my, mz)), 2)
    for ln, wd, rot, h in ((7.0, 1.1, 0.0, 0.62), (7.0, 1.1, 90.0, 0.62), (4.6, 0.8, 45.0, 0.58), (4.6, 0.8, 135.0, 0.58)):
        sh = ct.shell_prism([(0.0, -ln), (wd, 0.0), (0.0, ln), (-wd, 0.0)], mz + h, mz + h + 0.45, 0.0)
        bmesh.ops.rotate(sh, cent=(0.0, 0.0, 0.0), matrix=Matrix.Rotation(math.radians(rot), 3, "Z"), verts=sh.verts)
        ct.merge(bm, ct.move(sh, (mx, my, 0.0)), 1)
    ct.merge(bm, lathe_z([(0.0, 0.9), (1.2, 0.9), (1.0, 1.4), (0.0, 1.6)], 12, (mx, my, mz)), 1)
    return [finish(bm, "LighthouseBase_Dial", [CREAM, BRASS, TEAL], root)]


def add_sockets(root):
    out = []
    for i, (slot, node, fam, accepts, intended, deps, pos, q) in enumerate(SOCKETS, start=1):
        x, y, z, w = q
        e = empties.add_socket(root, node, pos, accepts)
        e.rotation_mode = "QUATERNION"
        e.rotation_quaternion = Quaternion((w, x, -z, y))                   # glTF (x, y, z, w) -> Blender: the vector part (x, z, -y) swizzle
        eul = Quaternion((w, x, y, z)).to_euler("ZYX")                      # Euler angles in three.js order XYZ (matrix Rx Ry Rz)
        deg = [round(math.degrees(eul.x) + 0.0, 4), round(math.degrees(eul.y) + 0.0, 4), round(math.degrees(eul.z) + 0.0, 4)]
        e["gf"] = dict(type="socket", accepts=list(accepts), slot=slot, slotNo=i, partFamily=fam, intended=intended,
                       seatsAlong=[0, -1, 0] if slot in VERTICAL else [0, 0, -1], rotationEulerDeg=[v + 0.0 for v in deg],
                       rotationQuat=[float(v) for v in q], dependsOn=list(deps), note=f"slot {i} of 11" + ("; local +Z points down the tower by the sign rule" if slot in VERTICAL else ""),
                       proposal=True, basis="src/shared/content/blueprints/lighthouse.ts")
        out.append(e)
    return out


def build_base(entry, p):
    N = "LighthouseBase_"
    bm = casing(entry, p)
    root = finish(bm, "Lighthouse_Plinth", [CREAM, TEAL])
    root_gf(root, entry, sizeMm=[150.0, 300.0, 105.0], axisMm=[0.0, 0.0], plinthTopMm=12.0, deckTopMm=p["deck_y1"], backBoardFrontZMm=BOARD_FRONT,
            shaftAxisMm=dict(x=0.0, z=0.0, yFrom=107.4, yTo=267.0), apexMm=[0.0, 95.0, 0.0], lanternMm=[219.5, 277.0],
            note="root = the casing only (cream and teal); every other node is a LighthouseBase_* mesh so the X-ray fade leaves it solid")
    objs = [root]
    objs.append(foot(entry, p, root))
    objs.append(plaques(entry, p, root))
    objs += pins(entry, p, root)
    objs += deck(entry, p, root)
    objs += door_and_windows(entry, p, root)
    objs += gallery(entry, p, root)
    objs.append(lantern(entry, p, root))
    objs += roof(entry, p, root)
    objs += dial(entry, p, root)
    col = empties.add_collider(root, "Case", "box", (0.075, 0.15, 0.075), (0.0, 0.15, 0.0))
    handle = empties.add_socket(root, "BaseHandle", (0.0, 0.010, 0.060), ["machine_base_handle"], axis_g=(0, 0, 1), slot="base_handle", partFamily="fitting",
                                note="fixed fitting of every machine base, not one of the 11 slots; front centre of the plinth, 1 cm up", proposal=True,
                                basis="src/shared/content/blueprints/lighthouse.ts")
    sockets = add_sockets(root)
    piv = empties.add_pivot(root, "ShaftAxis", (0.0, 0.1872, 0.0), (0, -1, 0), "rotation_axis", "-Y")
    piv["gf"] = dict(type="pivot", kind="rotation_axis", axis="-Y", role="vertical_shaft", yFromM=0.1074, yToM=0.267,
                     note="bevel B, the shaft and the lens turn about this line, about their own local +Z, which points down (sign rule, the Belfry's)")
    return objs + [col, handle] + sockets + [piv], dict(closed=True)


# ======================================================================================
# lighthouse_lens
# ======================================================================================
H = 45.0                                                                    # total height; local z = H / 2 - h for a height h above the bottom plate


def zl(h):
    return H / 2.0 - h


def prof_h(points):
    """(r, h above the bottom) -> (r, local z)."""
    return [(r, zl(h)) for r, h in points]


def fresnel_panel(p, sgn, name, parent):
    """One bullseye: a brass cup frame and a glass disc (a central dome and three stepped rings), facing outward along sgn * X.
    Built about its own +Z (d = depth from the back of the glass), then turned onto the X axis."""
    x0 = p["panel_x"]
    d = 1.0
    glass = [(0.0, 0.0), (9.9, 0.0), (9.9, d)]
    for ri, rise in ((7.4, 1.35), (5.2, 1.1), (3.2, 0.85)):                # every ring rises towards the axis, then drops back at its inner edge
        glass.append((ri, d + rise))
        d += 0.2
        glass.append((ri, d))
    rd, hd = 3.2, 2.1                                                       # the central dome (a spherical cap of base radius 3.2 and height 2.1)
    R = (rd ** 2 + hd ** 2) / (2 * hd)
    for rr in (2.6, 1.8, 0.9, 0.0):
        glass.append((rr, d + math.sqrt(R * R - rr * rr) - math.sqrt(R * R - rd * rd)))
    frame = [(9.4, -1.3), (12.4, -1.3), (12.4, 2.4), (11.6, 3.3), (9.9, 3.3), (9.0, 2.5), (9.0, 1.7), (9.4, 1.7)]
    g = ct.shell_lathe(glass, 32)
    f = ct.shell_lathe(frame, 32)
    for bmx in (g, f):
        mc.place(bmx, bmx.verts, (sgn * x0, 0.0, 0.0), (sgn, 0.0, 0.0))
    bm = ct.new()
    ct.merge(bm, f, 0)
    ct.merge(bm, g, 1)
    return finish(bm, name, [BRASS, GLASS], parent)


def build_lens(entry, p):
    bore = p["bore"]
    N = "LighthouseLens_"
    bm = ct.new()
    base = [(bore, 0.0), (20.2, 0.0), (21.2, 0.9), (21.2, 1.7), (19.8, 2.7), (11.8, 2.7), (11.0, 3.6), (7.2, 3.6), (7.2, 7.8), (10.0, 8.0), (10.4, 8.6), (10.0, 9.3),
            (5.2, 9.3), (5.2, 9.7), (bore, 9.7)]
    top = [(r, H - h) for r, h in base]
    ct.merge(bm, ct.shell_lathe(prof_h(base), 36), 0)
    ct.merge(bm, ct.shell_lathe(prof_h(top), 36), 0)
    for k in range(4):                                                      # posts at 45 degrees between the bullseyes
        x, y = polar(14.0, 45.0 + 90.0 * k)
        ct.merge(bm, lathe_z([(0.0, zl(2.4)), (1.4, zl(2.4)), (1.4, zl(H - 2.4)), (0.0, zl(H - 2.4))], 8, (x, y, 0.0)), 1)
    for sgn in (1, -1):                                                     # tie bars: base plate to the bullseye frame and back up to the cap
        bx = sgn * (p["panel_x"] + 1.4)
        ct.merge(bm, lathe_z([(0.0, zl(2.0)), (1.4, zl(2.0)), (1.4, zl(11.4)), (0.0, zl(11.4))], 8, (bx, 0.0, 0.0)), 1)
        ct.merge(bm, lathe_z([(0.0, zl(H - 11.4)), (1.4, zl(H - 11.4)), (1.4, zl(H - 2.0)), (0.0, zl(H - 2.0))], 8, (bx, 0.0, 0.0)), 1)
    root = finish(bm, N + "Frame", [BRASS, ABRASS])
    root_gf(root, entry, rotationAxis="+Z", pivot="origin", sizeMm=[43.4, 42.4, 45.0], boreRadiusMm=bore, bulbMesh=N + "Bulb", fresnelMeshes=[N + "Fresnel_A", N + "Fresnel_B"],
            note="turns on the shaft (local +Z points down the tower once posed with Rx(+90), so local -Z is up); the client drives the glow of the Bulb mesh")

    bb = ct.new()
    sleeve = [(bore, 9.0), (5.8, 9.0), (7.4, 10.6), (8.8, 13.4), (9.4, 18.0), (9.5, 22.5), (9.4, 27.0), (8.8, 31.6), (7.4, 34.4), (5.8, 36.0), (bore, 36.0)]
    ct.merge(bb, ct.shell_lathe(prof_h(sleeve), 32), 0)
    bulb = finish(bb, N + "Bulb", [EMISSIVE], root)

    fa = fresnel_panel(p, 1, N + "Fresnel_A", root)
    fb = fresnel_panel(p, -1, N + "Fresnel_B", root)
    return [root, bulb, fa, fb], dict(origin=("centre", "centre", "centre"), closed=True)


BUILDERS = {"lighthouse_base": build_base, "lighthouse_lens": build_lens}


def build(entry: dict, params: dict):
    return BUILDERS[entry["id"]](entry, params)


if __name__ == "__main__":
    raise SystemExit("gen_lighthouse.py is a forge family. Run blender/scripts/forge.py --family lighthouse --only <ids> --out-root <dir>")
