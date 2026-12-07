"""gen_winch.py - the Saltwind Winch set: the quay housing and the rope drum (forge family 'winch', Machines agent).

    "$B" --background --factory-startup --python-exit-code 1 --python blender/scripts/forge.py -- \
         --family winch --only winch_base,winch_drum --out-root <dir> --owner Machines

Built in mm in glTF model space (+Y up, front = +Z), exported in metres. gen_mech_common / gen_ct_common supply the shell toolkit (the Clock Tower's and the
Lighthouse's). The poses of the nine sockets are the blueprint's (src/shared/content/blueprints/winch.ts); SOCKETS below is the GLB half of that contract.

winch_base  170 x 130 x 100. Origin: the machine origin x = 0, z = 0 on the quay floor y = 0. A stone quay (paving blocks, y 0 to 8) edged with a walnut
            timber and brass studs, a teal arch-top back board with a cream border, rivets and a brass anchor medallion (front face z = -36 mm, the rear gears'
            backs are at -28.2 mm), two walnut gantry posts with brass bands and finials, brass angle brackets, three fixed axle pins and the pawl's post, and the
            quay props: a crate, a barrel, a brass bollard and a coil of rope (all below y 20 mm and clear of the rope and hook volume).
            Nodes the client moves: Winch_Rope (origin = its top end, hangs 65.3 mm straight down, scale Y to wind it) and Winch_Hook (origin = the eye).
            Both are children of the root (a part has one root), placed at their own origins by the pivot_nodes hint of the QA gate.
winch_drum  31 x 31 x 45.8. The rope drum, origin at its centre, axis local +Z, sitting at (0.0385, 0.0953, 0.0204): a walnut core, a twisted hemp rope coiled as a
            helix, a brass back flange, an open five-spoke front flange, a front boss and a brass sleeve that reaches back to the 16T gear. A bore of 3.3 mm
            runs the whole length so the housing's pin (3.1 mm) passes through. Not grabbable: no COL_Grab.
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

FAMILY = "winch"
STONE, WALNUT, CREAM, TEAL, BRASS, FABRIC = "Mat_Stone", "Mat_Walnut", "Mat_CreamEnamel", "Mat_TealPaint", "Mat_PolishedBrass", "Mat_Fabric"

# The repository keeps its material library under src/client/public (the proxy constants of the shared parts come from there).
_LIB = gf.REPO_ROOT / "src" / "client" / "public" / "assets" / "materials" / "library.json"
if not materials.LIBRARY_JSON.exists() and _LIB.exists():
    materials.LIBRARY_JSON = _LIB

PARAMS = {
    "winch_base": dict(board_front=-36.8, rope_len=65.3),
    "winch_drum": dict(core_r=8.6, bore=3.3, flange_r=15.0, pitch=3.0),
}

# The nine sockets: the blueprint's poses (metres, glTF quaternion x y z w). (slot, node, family, accepts, intended, depends, position, quaternion)
SOCKETS = [
    ("drive_gear", "GearDrive", "spur_gear", ["spur_gear"], "gear_spur_10_m1", [], (-0.026, 0.058, -0.004), (0, 0, 0.25881904510252074, 0.9659258262890683)),
    ("spring", "Spring", "spring", ["spring", "spring_standard", "spring_worn"], "spring_standard", [], (-0.026, 0.058, 0.0096), (0, 0, 0, 1)),
    ("crank", "Crank", "winding_key", ["winding_key", "crank_standard"], "crank_standard", ["spring"], (-0.026, 0.058, 0.0232), (0, 0, 0, 1)),
    ("mid_gear", "GearMid", "spur_gear", ["spur_gear"], "gear_spur_20_m1", [], (0.0073, 0.0773, -0.004), (0, 0, 0.026176948307873153, 0.9996573249755573)),
    ("mid_pinion", "GearPinion", "spur_gear", ["spur_gear"], "gear_spur_12_m1", [], (0.0073, 0.0773, -0.0206), (0, 0, 0, 1)),
    ("ratchet", "Ratchet", "ratchet", ["ratchet", "ratchet_wheel"], "ratchet_wheel", [], (0.0073, 0.0773, 0.0075), (0, 0, 0, 1)),
    ("pawl", "Pawl", "pawl", ["pawl", "pawl_standard"], "pawl_standard", ["ratchet"], (0.0262, 0.1109, 0.0075), (0, 0, 0.9063078, -0.4226183)),
    ("drum_gear", "GearDrum", "spur_gear", ["spur_gear"], "gear_spur_16_m1", [], (0.0385, 0.0953, -0.0206), (0, 0, 0.16289547339458874, 0.986643332084879)),
    ("drum", "Drum", "structural", ["structural", "winch_drum"], "winch_drum", [], (0.0385, 0.0953, 0.0204), (0, 0, 0, 1)),
]
S_AT, M_AT, D_AT, P_AT = (-26.0, 58.0), (7.3, 77.3), (38.5, 95.3), (26.2, 110.9)      # mm: the crank / middle / drum axes and the pawl's pivot
ROPE_TOP = (49.1, 95.3, 20.4)                                                          # mm: Winch_Rope's origin
HOOK_REST = (49.1, 30.0, 20.4)                                                         # mm: Winch_Hook's origin (the eye)
BOARD_Z0, BOARD_Z1 = -45.0, -36.8                                                      # the teal field of the back board
BOARD_R, BOARD_CY, BOARD_HW = 108.75, 21.25, 75.0                                      # arch circle (segmental top, 130 mm at the crown, 100 mm at the sides)


# ======================================================================================
# toolkit (mm, world axes, +Y up, front +Z)
# ======================================================================================
def hp(poly, z0, z1, bevel=0.0, holes=()):
    """Prism whose axis is world Z: polygon in the xy plane, extruded between z0 and z1."""
    return ct.shell_prism(poly, z0, z1, bevel, holes=list(holes))


def put(dst, shell, slot=0):
    ct.merge(dst, shell, slot)


def box(lo, hi, bevel=0.4):
    return ct.shell_box(lo, hi, bevel)


def gbox(lo, hi, bevel=0.4, cell=8.0):
    """A chamfered box whose six faces are full grids of about `cell` mm (shared edge vertices): the baked vertex AO needs vertices on the big flats."""
    bm = ct.new()
    lo, hi = Vector(lo), Vector(hi)
    d = hi - lo
    cache = {}

    def vert(co):
        key = tuple(round(c, 5) for c in co)
        if key not in cache:
            cache[key] = bm.verts.new(co)
        return cache[key]

    for a in range(3):
        u, v = (a + 1) % 3, (a + 2) % 3
        nu, nv = max(1, math.ceil(d[u] / cell)), max(1, math.ceil(d[v] / cell))
        for sgn in (1, -1):
            for i in range(nu):
                for j in range(nv):
                    quad = []
                    for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        co = [0.0, 0.0, 0.0]
                        co[a] = hi[a] if sgn > 0 else lo[a]
                        co[u] = lo[u] + d[u] * (i + di) / nu
                        co[v] = lo[v] + d[v] * (j + dj) / nv
                        quad.append(vert(co))
                    bm.faces.new(quad if sgn > 0 else quad[::-1])
    if bevel > 0:
        on = lambda co, k: min(abs(co[k] - lo[k]), abs(co[k] - hi[k])) < 1e-4
        sel = [e for e in bm.edges if sum(1 for k in range(3) if on(e.verts[0].co, k) and on(e.verts[1].co, k) and abs(e.verts[0].co[k] - e.verts[1].co[k]) < 1e-4) >= 2]
        bmesh.ops.bevel(bm, geom=sel, offset=bevel, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True, loop_slide=True)
    mc.clean(bm)
    return bm


def lathe_y(loop, nseg, loc):
    """Solid of revolution about the vertical axis through loc; loop = [(r, height)]."""
    return ct.lathe_along(loop, nseg, (0.0, 1.0, 0.0), loc)


def lathe_z(loop, nseg, loc):
    """Solid of revolution about the +Z axis through loc; loop = [(r, depth)]."""
    return ct.lathe_along(loop, nseg, (0.0, 0.0, 1.0), loc)


def ball_y(c, r, nseg=12, nr=6):
    loop = [(0.0, r)] + [(r * math.sin(math.pi * i / nr), r * math.cos(math.pi * i / nr)) for i in range(1, nr)] + [(0.0, -r)]
    return lathe_y(loop, nseg, c)


def rot_y(bm, deg, c):
    bmesh.ops.rotate(bm, cent=c, matrix=Matrix.Rotation(math.radians(deg), 3, "Y"), verts=bm.verts)
    return bm


def finish(bm, name, mats, parent=None):
    return mc.make_object(bm, name, mats, parent)


def root_gf(obj, entry, **extra):
    obj["gf"] = dict(id=entry["id"], family=FAMILY, **extra)


def tube(pts, sec, closed=False, up=(0.0, 0.0, 1.0)):
    """Sweep a section along a polyline: sec(i, s) -> [(x, y)] for ring i at arclength s (x along up x tangent, y along tangent x that). Open ends get fan caps."""
    bm = ct.new()
    pts = [Vector(p) for p in pts]
    n = len(pts)
    up = Vector(up)
    s, rings = 0.0, []
    for i in range(n):
        a = pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]
        b = pts[(i - 1) % n] if (closed or i > 0) else pts[i]
        t = (a - b).normalized()
        u = up.cross(t)
        u = u.normalized() if u.length > 1e-6 else Vector((1.0, 0.0, 0.0))
        v = t.cross(u)
        if i:
            s += (pts[i] - pts[i - 1]).length
        rings.append([bm.verts.new(pts[i] + u * x + v * y) for x, y in sec(i, s)])
    m = len(rings[0])
    for i in range(n if closed else n - 1):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for k in range(m):
            k2 = (k + 1) % m
            bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
    if not closed:
        for ring, first in ((rings[0], True), (rings[-1], False)):
            c = bm.verts.new(sum((v.co for v in ring), Vector()) / m)
            for k in range(m):
                a_, b_ = ring[k], ring[(k + 1) % m]
                bm.faces.new((c, b_, a_) if first else (c, a_, b_))
    mc.clean(bm)
    return bm


def lobed(rx, ry, amp, pitch, nsec=15, lobes=3):
    """A rope's section: an ellipse rx x ry with `lobes` strand ridges whose phase advances one lay (pitch mm of rope length) per turn."""
    def sec(i, s):
        ph = 2.0 * math.pi * s / pitch
        out = []
        for k in range(nsec):
            th = 2.0 * math.pi * k / nsec
            f = 1.0 + amp * math.cos(lobes * th - ph)
            out.append((rx * f * math.cos(th), ry * f * math.sin(th)))
        return out
    return sec


def round_sec(r, n=8):
    return lambda i, s: [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n)) for k in range(n)]


# ======================================================================================
# winch_base
# ======================================================================================
def board_path(inset, z, step=5.0, rho=2.5):
    """Counter-clockwise outline of the back board offset inwards by `inset` (rounded bottom corners, segmental arch top), as 3D points at depth z."""
    w, y0, R = BOARD_HW - inset, 8.0 + inset, BOARD_R - inset
    ys = BOARD_CY + math.sqrt(R * R - w * w)
    th = math.degrees(math.atan2(ys - BOARD_CY, w))

    def seg(a, b):
        n = max(1, int(round(math.dist(a, b) / step)))
        return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]

    def arc(c, r, a0, a1, n):
        return [(c[0] + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), c[1] + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n)]

    pts = seg((-w + rho, y0), (w - rho, y0)) + arc((w - rho, y0 + rho), rho, -90, 0, 4) + seg((w, y0 + rho), (w, ys))
    pts += arc((0.0, BOARD_CY), R, th, 180.0 - th, int((180.0 - 2.0 * th) / 3.0) + 1)
    pts += seg((-w, ys), (-w, y0 + rho)) + arc((-w + rho, y0 + rho), rho, 180, 270, 4)
    return [Vector((x, y, z)) for x, y in pts]


def quay(entry, p):
    bm = ct.new()
    put(bm, gbox((-84.0, 0.0, -49.0), (84.0, 6.3, 49.0), 0.5, 20.0))                          # the core, then a course of dressed blocks round its foot
    for n, (a0, a1, fixed) in enumerate(((-85.0, 85.0, (45.6, 50.0)), (-85.0, 85.0, (-50.0, -45.6)), (-50.0, 50.0, (-85.0, -80.6)), (-50.0, 50.0, (80.6, 85.0)))):
        k = max(1, round((a1 - a0) / 21.0))
        for i in range(k):
            lo_, hi_ = a0 + (a1 - a0) * i / k + 0.4, a0 + (a1 - a0) * (i + 1) / k - 0.4
            lo3, hi3 = ((lo_, 0.0, fixed[0]), (hi_, 4.0, fixed[1])) if n < 2 else ((fixed[0], 0.0, lo_), (fixed[1], 4.0, hi_))
            put(bm, box(lo3, hi3, 0.45))
    x0, x1, z0, z1, bw, rows = -78.0, 78.0, -45.5, 42.5, 26.0, 6                         # the paving between the timber, in running bond
    for r in range(rows):
        za, zb = z0 + (z1 - z0) * r / rows + 0.45, z0 + (z1 - z0) * (r + 1) / rows - 0.45
        x = x0 - (0.0 if r % 2 == 0 else bw / 2)
        while x < x1:
            xa, xb = max(x, x0) + 0.45, min(x + bw, x1) - 0.45
            if xb - xa > 4.0:
                put(bm, box((xa, 5.9, za), (xb, 8.0, zb), 0.45))
            x += bw
    return bm


def timber(entry, p):
    bm = ct.new()
    put(bm, box((-85.0, 4.2, 42.5), (85.0, 8.0, 50.0), 0.8), 0)                              # front beam
    put(bm, box((-85.0, 4.2, -50.0), (-78.0, 8.0, 43.0), 0.8), 0)                            # side beams
    put(bm, box((78.0, 4.2, -50.0), (85.0, 8.0, 43.0), 0.8), 0)
    put(bm, box((-79.0, 4.2, -50.0), (79.0, 8.0, -45.2), 0.8), 0)                            # back beam (the board stands on it)
    stud = [(0.0, -0.4), (1.5, -0.4), (1.5, 0.15), (1.1, 0.55), (0.0, 0.7)]
    for i in range(-5, 6):
        put(bm, lathe_y(stud, 8, (i * 15.0, 8.0, 46.3)), 1)
    for z in (-30.0, -10.0, 10.0, 30.0):
        for sx in (-81.5, 81.5):
            put(bm, lathe_y(stud, 8, (sx, 8.0, z)), 1)
    for sx in (-50.0, 50.0):                                                                 # a mooring ring on a boss, hung from the front beam
        put(bm, lathe_z([(0.0, 0.0), (2.0, 0.0), (2.0, 1.1), (1.2, 1.5), (0.0, 1.6)], 10, (sx, 6.0, 50.0)), 1)
        ring = [(sx + 2.4 * math.cos(2 * math.pi * k / 20), 3.4 + 2.4 * math.sin(2 * math.pi * k / 20), 51.2) for k in range(20)]
        ct.merge(bm, tube(ring, round_sec(0.6, 8), closed=True), 1)
    return bm


def posts(entry, p):
    bm = ct.new()
    for sx in (1, -1):
        cx = sx * 79.0
        put(bm, box((cx - 4.0, 8.0, -47.0), (cx + 4.0, 124.0, -33.0), 0.9), 0)
        put(bm, box((cx - 4.8, 124.0, -47.8), (cx + 4.8, 126.4, -32.2), 0.6), 0)
        for y in (26.0, 64.0, 102.0):
            put(bm, box((cx - 4.4, y, -47.4), (cx + 4.4, y + 3.0, -32.6), 0.4), 1)
        put(bm, lathe_y([(0.0, 126.3), (3.2, 126.3), (3.2, 127.0), (2.2, 127.6), (1.0, 128.0), (0.0, 128.0)], 14, (cx, 0.0, -40.0)), 1)
        put(bm, ball_y((cx, 128.4, -40.0), 1.6, 12, 6), 1)
    return bm


def board(entry, p):
    """The teal field: a grid-split box whose top row follows the arch (one scale per column keeps the verticals vertical)."""
    bm = gbox((-BOARD_HW, 8.0, BOARD_Z0), (BOARD_HW, 130.0, BOARD_Z1), 0.5, 12.5)
    for v in bm.verts:
        x = max(-BOARD_HW, min(BOARD_HW, v.co.x))
        top = BOARD_CY + math.sqrt(BOARD_R * BOARD_R - x * x)
        v.co.y = 8.0 + (v.co.y - 8.0) / 122.0 * (top - 8.0)
    mc.clean(bm)
    return bm


def border(entry, p):
    """A raised cream border round the board's edge, with a brass rivet every 16 mm."""
    bm = ct.new()
    path = board_path(3.4, BOARD_Z1)
    sec = [(-2.2, 0.0), (2.2, 0.0), (2.2, 0.55), (1.7, 0.8), (-1.7, 0.8), (-2.2, 0.55)]
    mc.sweep(bm, path, (0.0, 0.0, 1.0), sec, closed=True)
    mc.clean(bm)
    dome = [(0.0, 0.0), (1.5, 0.0), (1.5, 0.3), (1.1, 0.75), (0.0, 1.0)]
    last, acc = path[-1], 0.0
    for q in path:
        acc += (q - last).length
        last = q
        if acc >= 16.0:
            acc = 0.0
            put(bm, lathe_z(dome, 10, (q.x, q.y, BOARD_Z1 + 0.7)), 1)
    return bm


def medallion(entry, p):
    """A brass anchor medallion on a teal inlay, at the upper left of the board where no gear passes."""
    cx, cy, z0 = -36.0, 108.0, BOARD_Z1
    bm = ct.new()
    put(bm, lathe_z([(5.9, 0.0), (8.8, 0.0), (8.8, 0.6), (8.2, 1.1), (5.9, 1.1)], 28, (cx, cy, z0)), 0)
    put(bm, lathe_z([(0.0, 0.0), (6.0, 0.0), (6.0, 0.55), (0.0, 0.55)], 28, (cx, cy, z0)), 1)
    za, zb = z0 + 0.45, z0 + 0.95
    shapes = [ct.strip([(0.0, -3.6), (0.0, 3.4)], 1.1), ct.strip([(-2.6, 1.9), (2.6, 1.9)], 0.9), ct.strip(ct.arc((0.0, -0.4), 3.7, 195, 345, 10), 1.0),
              [(-4.7, -0.7), (-3.0, -2.5), (-2.7, -0.9)], [(4.7, -0.7), (2.7, -0.9), (3.0, -2.5)]]
    for poly in shapes:
        put(bm, ct.move(hp(poly, za, zb, 0.15), (cx, cy, 0.0)), 0)
    put(bm, lathe_z([(0.8, 0.0), (1.8, 0.0), (1.8, 0.5), (0.8, 0.5)], 14, (cx, cy + 4.6, za)), 0)
    return bm


def pins(entry, p):
    """Fixed axle pins, each from the board to just past the frontmost part on its axis; the pawl's column and post. Returns [(mesh name, bmesh)]."""
    z0 = BOARD_Z1
    base = [(0.0, z0 - 0.6), (6.6, z0 - 0.6), (6.6, z0 + 1.2), (5.8, z0 + 1.8), (4.2, z0 + 2.2)]
    out = []
    x, y = S_AT
    # S: the spring brings its own solid arbor (r 3.8, through the drive gear), so the housing has only a stud behind it, ending 0.7 mm short of the gear and the arbor
    out.append(("PinS", lathe_z(base + [(4.4, z0 + 2.2), (4.4, -12.9), (4.0, -12.3), (0.0, -12.3)], 28, (x, y, 0.0))))
    x, y = M_AT                                                                               # M: pinion, 20T gear and ratchet bore 4.0; ratchet front face 10.62
    out.append(("PinM", lathe_z(base + [(3.4, z0 + 2.2), (3.4, 10.7), (5.0, 11.3), (5.0, 12.4), (4.3, 13.1), (2.2, 13.5), (0.0, 13.5)], 28, (x, y, 0.0))))
    x, y = D_AT                                                                               # D: 16T gear bore 4.0, drum bore 3.3; drum boss ends at 32.9
    out.append(("PinD", lathe_z(base + [(3.1, z0 + 2.2), (3.1, 33.4), (5.1, 33.4), (5.1, 34.4), (4.4, 35.0), (2.2, 35.4), (0.0, 35.4)], 28, (x, y, 0.0))))
    u = Vector((P_AT[0] - D_AT[0], P_AT[1] - D_AT[1])).normalized()                           # the column stands outside the 16T gear's disc (27 mm from D), the arm bridges to the post
    cx, cy = D_AT[0] + 27.0 * u.x, D_AT[1] + 27.0 * u.y
    bm = lathe_z([(0.0, z0 - 0.6), (5.2, z0 - 0.6), (5.2, z0 + 1.0), (4.4, z0 + 1.8), (3.0, z0 + 2.2), (3.0, 3.4), (0.0, 3.4)], 24, (cx, cy, 0.0))
    put(bm, hp(ct.strip([(cx, cy), P_AT], 5.2), 0.4, 3.4, 0.4))
    put(bm, lathe_z([(0.0, 0.4), (3.2, 0.4), (3.4, 0.8), (3.4, 10.5), (4.6, 10.5), (4.6, 11.0), (4.0, 11.4), (0.0, 11.4)], 24, (P_AT[0], P_AT[1], 0.0)))
    out.append(("PawlPost", bm))
    return out


def brackets(entry, p):
    bm = ct.new()
    dome = [(0.0, 0.0), (1.2, 0.0), (1.2, 0.25), (0.9, 0.6), (0.0, 0.8)]
    for sx in (-64.0, 64.0):
        put(bm, box((sx - 4.0, 8.0, BOARD_Z1), (sx + 4.0, 24.0, BOARD_Z1 + 1.8), 0.4))
        put(bm, box((sx - 3.7, 7.9, BOARD_Z1 + 0.3), (sx + 3.7, 9.6, -28.0), 0.4))
        for y in (13.0, 20.0):
            put(bm, lathe_z(dome, 8, (sx, y, BOARD_Z1 + 1.6)))
        for z in (-33.0, -29.5):
            put(bm, lathe_y(dome, 8, (sx, 9.4, z)))
    return bm


def crate(entry, p):
    bm = ct.new()
    cx, cz, hx, hz = -58.0, 14.0, 11.0, 9.0
    put(bm, gbox((cx - hx, 8.0, cz - hz), (cx + hx, 17.6, cz + hz), 0.5, 5.5), 0)                  # cream body, walnut lid, brass corner straps; plank joints as thin walnut strips
    put(bm, gbox((cx - hx - 0.6, 17.6, cz - hz - 0.6), (cx + hx + 0.6, 19.0, cz + hz + 0.6), 0.5, 5.0), 1)
    for y in (12.6,):
        for sz in (-1, 1):
            put(bm, box((cx - hx - 0.3, y, cz + sz * hz - 0.35), (cx + hx + 0.3, y + 0.7, cz + sz * hz + 0.35), 0.15), 1)
        for sx in (-1, 1):
            put(bm, box((cx + sx * hx - 0.35, y, cz - hz - 0.3), (cx + sx * hx + 0.35, y + 0.7, cz + hz + 0.3), 0.15), 1)
    for sx in (-1, 1):
        for sz in (-1, 1):
            put(bm, box((cx + sx * hx - 1.25, 8.0, cz + sz * hz - 1.25), (cx + sx * hx + 1.25, 17.8, cz + sz * hz + 1.25), 0.3), 2)
    return rot_y(bm, 10.0, (cx, 0.0, cz))


BARREL = [(0.0, 8.0), (5.4, 8.0), (6.0, 8.6), (6.8, 10.5), (7.0, 14.0), (6.8, 17.5), (6.0, 19.0), (5.4, 19.6), (0.0, 19.6)]


def barrel(entry, p):
    bm = ct.new()
    c = (-50.0, 0.0, 37.0)
    put(bm, lathe_y(BARREL, 20, c), 0)
    rb = lambda y: next(BARREL[i][0] + (BARREL[i + 1][0] - BARREL[i][0]) * (y - BARREL[i][1]) / (BARREL[i + 1][1] - BARREL[i][1]) for i in range(1, len(BARREL) - 2) if BARREL[i][1] <= y <= BARREL[i + 1][1])
    for y in (9.3, 11.9, 16.0, 18.4):
        r = rb(y + 0.5)
        put(bm, lathe_y([(r - 0.3, y), (r + 0.4, y), (r + 0.4, y + 1.0), (r - 0.3, y + 1.0)], 20, c), 1)
    return bm


def bollard(entry, p):
    return lathe_y([(0.0, 8.0), (6.2, 8.0), (6.2, 9.0), (5.0, 9.8), (3.6, 10.6), (3.4, 13.5), (4.2, 14.6), (5.4, 15.6), (5.5, 16.6), (4.6, 17.4), (2.8, 17.9), (0.0, 18.0)],
                   24, (71.0, 0.0, 26.0))


def rope_coil(entry, p):
    """A coil of rope on the quay: a flat spiral of two turns with a one-turn second layer in the valley, and a short tail."""
    cx, cz = -12.0, 34.0
    sec = lobed(1.5, 1.5, 0.1, 6.0, 12)
    pts = []
    for i in range(0, 73):                                                                   # layer one: r 3.5 -> 10.0, 2.1 turns
        th = 2.0 * math.pi * 2.1 * i / 72
        r = 3.5 + 3.1 * th / (2.0 * math.pi)
        pts.append((cx + r * math.cos(th), 9.5, cz + r * math.sin(th)))
    ex, ez = pts[-1][0], pts[-1][2]
    tx, tz = -math.sin(2.0 * math.pi * 2.1) * 1.0, math.cos(2.0 * math.pi * 2.1) * 1.0
    for j in range(1, 7):
        pts.append((ex + tx * 1.6 * j, 9.5, ez + tz * 1.6 * j))                              # the loose tail
    bm = tube(pts, sec, up=(0.0, 1.0, 0.0))
    pts2 = []
    for i in range(0, 37):                                                                    # layer two, one turn in the valley between the turns below
        th = 2.0 * math.pi * 1.05 * i / 36
        r = 5.05 + 3.1 * th / (2.0 * math.pi)
        pts2.append((cx + r * math.cos(th), 12.0, cz + r * math.sin(th)))
    ct.merge(bm, tube(pts2, sec, up=(0.0, 1.0, 0.0)))
    return bm


def rope(entry, p):
    n = int(p["rope_len"])
    pts = [(0.0, -float(i), 0.0) for i in range(n + 1)] + [(0.0, -p["rope_len"], 0.0)]
    return tube(pts, lobed(1.62, 1.62, 0.11, 7.0, 12))


def hook(entry, p):
    """Brass eye (origin at its centre), whipping, swivel barrel and J-hook; its lowest point is 22 mm below the origin."""
    bm = ct.new()
    ring = [(3.0 * math.cos(2 * math.pi * k / 28), 3.0 * math.sin(2 * math.pi * k / 28), 0.0) for k in range(28)]
    put(bm, tube(ring, round_sec(0.8, 8), closed=True))
    put(bm, lathe_y([(0.0, 3.2), (1.9, 3.2), (2.3, 3.6), (2.3, 5.4), (1.9, 5.8), (0.0, 5.8)], 16, (0.0, 0.0, 0.0)))
    put(bm, lathe_y([(0.0, -3.4), (1.5, -3.4), (1.9, -4.0), (1.9, -6.2), (1.5, -6.8), (0.0, -6.8)], 16, (0.0, 0.0, 0.0)))
    r, cyy = 4.2, -16.6
    path = [(0.0, y, 0.0) for y in (-6.6, -9.0, -11.5, -14.0, -16.6)]
    path += [(r + r * math.cos(math.radians(a)), cyy + r * math.sin(math.radians(a)), 0.0) for a in range(195, 396, 15)]
    put(bm, tube(path, round_sec(1.2, 10)))
    tip = path[-1]
    put(bm, ct.move(ball_y((0.0, 0.0, 0.0), 1.7, 10, 5), tip))
    return bm


def add_sockets(root):
    out = []
    for i, (slot, node, fam, accepts, intended, deps, pos, q) in enumerate(SOCKETS, start=1):
        x, y, z, w = q
        e = empties.add_socket(root, node, pos, accepts)
        e.rotation_mode = "QUATERNION"
        e.rotation_quaternion = Quaternion((w, x, -z, y))                   # glTF (x, y, z, w) -> Blender: the vector part (x, -z, y) swizzle
        zdeg = (2.0 * math.degrees(math.atan2(z, w))) % 360.0               # every pose is a turn about Z
        e["gf"] = dict(type="socket", accepts=list(accepts), slot=slot, slotNo=i, partFamily=fam, intended=intended, seatsAlong=[0, 0, -1],
                       rotationEulerDeg=[0.0, 0.0, round(zdeg, 4)], rotationQuat=[float(v) for v in q], dependsOn=list(deps), note=f"slot {i} of 9",
                       proposal=True, basis="src/shared/content/blueprints/winch.ts")
        out.append(e)
    return out


def build_base(entry, p):
    N = "WinchBase_"
    root = finish(quay(entry, p), N + "Quay", [STONE])
    root_gf(root, entry, sizeMm=[170.0, 130.0, 100.0], quayTopMm=8.0, boardFrontZMm=-36.0, axesMm=dict(crank=list(S_AT), middle=list(M_AT), drum=list(D_AT)),
            pawlPivotMm=list(P_AT), rope=dict(topMm=list(ROPE_TOP), lengthMm=p["rope_len"], hookRestMm=list(HOOK_REST)),
            note="root = the paved quay; Winch_Rope and Winch_Hook are the client's animated nodes, the other WinchBase_ meshes are static")
    objs = [root]
    objs.append(finish(timber(entry, p), N + "Timber", [WALNUT, BRASS], root))
    objs.append(finish(posts(entry, p), N + "Posts", [WALNUT, BRASS], root))
    objs.append(finish(board(entry, p), N + "Board", [TEAL], root))
    objs.append(finish(border(entry, p), N + "Border", [CREAM, BRASS], root))
    objs.append(finish(medallion(entry, p), N + "Medallion", [BRASS, TEAL], root))
    for name, bm in pins(entry, p):
        objs.append(finish(bm, N + name, [BRASS], root))
    objs.append(finish(brackets(entry, p), N + "Brackets", [BRASS], root))
    objs.append(finish(crate(entry, p), N + "Crate", [CREAM, WALNUT, BRASS], root))
    objs.append(finish(barrel(entry, p), N + "Barrel", [WALNUT, BRASS], root))
    objs.append(finish(bollard(entry, p), N + "Bollard", [BRASS], root))
    objs.append(finish(rope_coil(entry, p), N + "RopeCoil", [FABRIC], root))
    rope_o = finish(rope(entry, p), "Winch_Rope", [FABRIC], root)
    rope_o.location = gf.g2b(tuple(v * 1e-3 for v in ROPE_TOP))
    rope_o["gf"] = dict(role="winch_rope", originMm=list(ROPE_TOP), lengthM=p["rope_len"] * 1e-3, radiusMm=1.8, note="origin = the top end; hangs straight down; the client scales Y")
    hook_o = finish(hook(entry, p), "Winch_Hook", [BRASS], root)
    hook_o.location = gf.g2b(tuple(v * 1e-3 for v in HOOK_REST))
    hook_o["gf"] = dict(role="winch_hook", originMm=list(HOOK_REST), heightMm=22.0, note="origin = the eye; the J-hook hangs 22 mm below it")
    objs += [rope_o, hook_o]
    col = empties.add_collider(root, "Case", "box", (0.085, 0.065, 0.085), (0.0, 0.065, 0.0))
    handle = empties.add_socket(root, "BaseHandle", (0.0, 0.010, 0.050), ["machine_base_handle"], axis_g=(0, 0, 1), slot="base_handle", partFamily="fitting",
                                note="fixed fitting of every machine base, not one of the 9 slots; front centre of the quay, 1 cm up", proposal=True,
                                basis="src/shared/content/blueprints/winch.ts")
    piv = empties.add_pivot(root, "PawlPivot", tuple(v * 1e-3 for v in (P_AT[0], P_AT[1], 0.0075 * 1e3)), (0, 0, 1), "rotation_axis", "+Z")
    piv["gf"] = dict(type="pivot", kind="rotation_axis", axis="+Z", role="pawl_pivot", note="the pawl turns about its post, local +Z")
    return objs + [col, handle] + add_sockets(root) + [piv], dict(closed=True, pivot_nodes=[rope_o, hook_o])


# ======================================================================================
# winch_drum
# ======================================================================================
def build_drum(entry, p):
    N = "WinchDrum_"
    cr, bore, fr, pitch = p["core_r"], p["bore"], p["flange_r"], p["pitch"]
    core = lathe_z([(bore, -8.4), (cr - 0.4, -8.4), (cr, -8.0), (cr, 8.0), (cr - 0.4, 8.4), (bore, 8.4)], 40, (0.0, 0.0, 0.0))
    root = finish(core, N + "Core", [WALNUT])
    root_gf(root, entry, rotationAxis="+Z", boreMm=bore, ropeCentreRadiusMm=10.6, note="origin = the drum's centre; the housing pin (3.1 mm) runs through the 3.3 mm bore")
    turns, n = 4.0, 144                                                                       # the rope: a helix of five wraps across 16 mm (z -6 .. +6), pitch 3 mm
    pts = []
    for i in range(n + 1):
        th = 2.0 * math.pi * turns * i / n
        pts.append((10.6 * math.cos(th), 10.6 * math.sin(th), -6.0 + pitch * th / (2.0 * math.pi)))
    coil = finish(tube(pts, lobed(2.0, 1.45, 0.11, 7.0, 12), up=(0.0, 0.0, 1.0)), N + "Rope", [FABRIC], root)
    bm = ct.new()
    put(bm, lathe_z([(bore, -9.2), (fr - 0.8, -9.2), (fr, -8.8), (fr, -8.4), (fr - 0.8, -8.0), (bore, -8.0)], 40, (0.0, 0.0, 0.0)))                     # back flange, solid disc
    put(bm, lathe_z([(bore, -33.3), (3.6, -33.3), (3.85, -33.05), (3.85, -12.6), (4.8, -11.6), (6.0, -10.4), (6.0, -9.2), (bore, -9.2)], 28, (0.0, 0.0, 0.0)))   # sleeve
    put(bm, lathe_z([(bore, -22.0), (4.5, -22.0), (5.0, -21.5), (5.0, -20.7), (4.5, -20.2), (bore, -20.2)], 28, (0.0, 0.0, 0.0)))                          # collar
    put(bm, lathe_z([(fr - 1.7, 8.0), (fr - 0.6, 8.0), (fr, 8.5), (fr, 9.5), (fr - 0.6, 10.0), (fr - 1.7, 10.0)], 40, (0.0, 0.0, 0.0)))                      # front rim
    put(bm, lathe_z([(bore, 8.0), (6.6, 8.0), (6.6, 10.2), (5.8, 11.0), (5.8, 11.8), (5.0, 12.5), (bore, 12.5)], 28, (0.0, 0.0, 0.0)))                      # hub boss
    for k in range(5):                                                                        # five spokes, tapering towards the hub
        a = math.radians(90.0 + 72.0 * k)
        d, nrm = Vector((math.cos(a), math.sin(a))), Vector((-math.sin(a), math.cos(a)))
        ph, pr = d * 5.8, d * (fr - 0.9)
        put(bm, hp([tuple(ph - nrm * 1.2), tuple(pr - nrm * 1.7), tuple(pr + nrm * 1.7), tuple(ph + nrm * 1.2)], 8.0, 10.0, 0.3))
    brass = finish(bm, N + "Brass", [BRASS], root)
    return [root, coil, brass], dict(closed=True)


BUILDERS = {"winch_base": build_base, "winch_drum": build_drum}


def build(entry: dict, params: dict):
    return BUILDERS[entry["id"]](entry, params)


if __name__ == "__main__":
    raise SystemExit("gen_winch.py is a forge family. Run blender/scripts/forge.py --family winch --only <ids> --out-root <dir>")
