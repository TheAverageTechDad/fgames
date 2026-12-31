"""Builds every Duck Crossing model and packs them into one file the game loads.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python scripts/duck/models.py -- static/duck/models-v1.bin [preview.png]

1 unit = 1 tile. Vehicles face +X, Z is up here (the export turns it to Y-up). Each model is one mesh with, per vertex:
position (int16, scaled per model), normal (int8), colour (uint8, ambient occlusion baked in) and surface
(uint8 x4: roughness, metalness, glow, paint mask). The game tints the paint-masked parts per instance.
"""
import bpy, bmesh, json, math, random, struct, sys
from mathutils import Vector, Matrix, Euler, noise
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
OUT, PREVIEW = argv[0], (argv[1] if len(argv) > 1 else None)
MODELS = {}
rnd = random.Random(7)


def rgb(h):
    h = h.lstrip('#')
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


class S:
    """A surface: colour, roughness, metalness, glow, paint mask."""
    def __init__(self, color, rough=0.6, metal=0.0, glow=0.0, paint=0.0, jitter=0.0):
        self.c, self.s, self.j = rgb(color), (rough, metal, glow, paint), jitter


PAINT = S('#ffffff', 0.22, 0.25, 0, 1)
GLASS = S('#0b1016', 0.06, 0.4)
RUBBER = S('#131417', 0.85)
CHROME = S('#c9ced4', 0.2, 0.9)
DARK = S('#1b1d21', 0.6)
HEAD = S('#fff3d0', 0.3, 0, 1)
TAIL = S('#ff1a12', 0.3, 0, 0.8)
AMBER = S('#ffb020', 0.3, 0, 1)
WHITE = S('#e9e9e4', 0.45)


class Model:
    def __init__(self, name, ao=True, floor=True):
        self.name, self.parts, self.ao, self.floor = name, [], ao, floor
        MODELS[name] = self

    def add(self, bm, surf, at=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=40, color=None):
        """color: optional fn(position) -> colour, evaluated in model space."""
        m = Matrix.LocRotScale(Vector(at), Euler([math.radians(a) for a in rot]), Vector(scale))
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        if m.determinant() < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.normal_update()
        self.parts.append((bm, surf, smooth, color))
        return self

    # --- shapes ---
    def box(self, size, at, surf, bevel=0.02, seg=2, rot=(0, 0, 0), **k):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.45), segments=seg, profile=0.6, affect='EDGES')
        return self.add(bm, surf, at, rot, **k)

    def cyl(self, r, h, at, surf, r2=None, seg=16, rot=(0, 0, 0), bevel=0.0, **k):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
        if bevel:
            edges = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, profile=0.6, affect='EDGES')
        return self.add(bm, surf, at, rot, **k)

    def ball(self, r, at, surf, scale=(1, 1, 1), seg=16, rot=(0, 0, 0), **k):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg * 2 // 3), radius=r)
        return self.add(bm, surf, at, rot, scale, smooth=180, **k)

    def loft(self, sections, surf, seg=20, smooth=38, **k):
        """sections: (x, halfwidth, z0, z1, squareness) along X, each a superellipse."""
        bm = bmesh.new(); rings = []
        for x, hw, z0, z1, n in sections:
            ring = []
            for i in range(seg):
                a = (i + 0.5) / seg * math.tau; c, s = math.cos(a), math.sin(a); e = 2 / n
                ring.append(bm.verts.new((x, hw * math.copysign(abs(c) ** e, c), (z0 + z1) / 2 + (z1 - z0) / 2 * math.copysign(abs(s) ** e, s))))
            rings.append(ring)
        for a, b in zip(rings, rings[1:]):
            for i in range(seg): bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.add(bm, surf, smooth=smooth, **k)

    def tube(self, pts, r, surf, seg=8):
        for a, b in zip(pts, pts[1:]):
            a, b = Vector(a), Vector(b); d = b - a
            bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=d.length)
            bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4(), verts=bm.verts)
            self.add(bm, surf)
        return self

    def blob(self, balls, surf, res=0.03, bumps=0.0, bump_scale=18, **k):
        """Metaballs melted into one soft body: (x, y, z, rx, ry, rz)."""
        mb = bpy.data.metaballs.new('m'); mb.resolution = res; mb.threshold = 0.6
        ob = bpy.data.objects.new('m', mb); bpy.context.collection.objects.link(ob)
        for x, y, z, rx, ry, rz, *rot in balls:
            e = mb.elements.new(type='ELLIPSOID'); e.co = (x, y, z); e.radius = 1.0; e.stiffness = 6
            e.size_x, e.size_y, e.size_z = rx, ry, rz
            e.radius = 1.366     # puts the surface of a lone ball exactly at its given radii
            if rot: e.rotation = Euler([math.radians(a) for a in rot[0]]).to_quaternion()
        bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bm = bmesh.new(); bm.from_mesh(me); bpy.data.objects.remove(ob)
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.normal_update()
        if bumps:
            for v in bm.verts: v.co += v.normal * noise.noise(v.co * bump_scale) * bumps
        return self.add(bm, surf, smooth=180, **k)

    def text(self, body, size, at, surf, rot=(0, 0, 0)):
        cu = bpy.data.curves.new('t', 'FONT'); cu.body = body; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.resolution_u = 1; cu.offset = size * 0.018
        ob = bpy.data.objects.new('t', cu); bpy.context.collection.objects.link(ob); bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bm = bmesh.new(); bm.from_mesh(me); bpy.data.objects.remove(ob)
        return self.add(bm, surf, at, rot)

    def leaves(self, n, center, radii, size, colors, seed=1):
        r = random.Random(seed); cols = [rgb(c) for c in colors]
        for ci, col in enumerate(cols):
            bm = bmesh.new()
            for _ in range(n // len(cols)):
                d = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized() * (r.random() ** 0.35)
                p = Vector(center) + Vector((d.x * radii[0], d.y * radii[1], d.z * radii[2]))
                q = Euler((r.uniform(-0.9, 0.9), r.uniform(-0.9, 0.9), r.uniform(0, 6.28))).to_matrix(); s = size * r.uniform(0.7, 1.3)
                vs = [bm.verts.new(p + q @ Vector(v)) for v in ((-s, 0, 0), (0, -s * 0.5, s * 0.15), (s, 0, 0), (0, s * 0.5, s * 0.15))]
                bm.faces.new(vs)
            self.add(bm, S(colors[ci], 0.7), smooth=0)
        return self

    # --- pack ---
    def bake(self):
        tris, verts_all, faces_all = [], [], []
        for bm, surf, smooth, color in self.parts:
            base = len(verts_all); bm.verts.index_update()
            verts_all += [v.co.copy() for v in bm.verts]
            faces_all += [[base + v.index for v in f.verts] for f in bm.faces]
        if self.floor:
            b = len(verts_all); verts_all += [Vector(p) for p in ((-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0))]; faces_all.append([b, b + 1, b + 2, b + 3])
        tree = BVHTree.FromPolygons(verts_all, faces_all) if self.ao else None
        r = random.Random(3); rays = []
        for i in range(28):
            z = (i + 0.5) / 28; a = i * 2.39996; q = math.sqrt(1 - z * z); rays.append(Vector((q * math.cos(a), q * math.sin(a), z)))
        table, vdata, idx, cache = {}, [], [], {}
        for bm, surf, smooth, color in self.parts:
            lim = math.cos(math.radians(smooth))
            for f in bm.faces:
                if f.calc_area() < 1e-9: continue
                for v in f.verts:
                    n = Vector()
                    for g in v.link_faces:
                        if g is f or g.normal.dot(f.normal) >= lim - 1e-4: n += g.normal * g.calc_area()
                    n = n.normalized() if n.length > 1e-9 else f.normal.copy()
                    c = color(v.co) if color else surf.c
                    if surf.j: k = 1 + surf.j * noise.noise(v.co * 9); c = tuple(min(1, x * k) for x in c)
                    key = (tuple(round(x, 4) for x in v.co), tuple(round(x, 1) for x in n), c, surf.s)
                    if key not in table:
                        occ = 1.0
                        if tree and surf.s[2] < 0.3:
                            basis = n.to_track_quat('Z', 'Y'); hit = 0
                            for d in rays:
                                h = tree.ray_cast(v.co + n * 0.008, basis @ d, 0.45)
                                if h[0]: hit += 1 - h[3] / 0.45 * 0.6
                            occ = 1 - 0.85 * hit / len(rays)
                        table[key] = len(vdata); vdata.append((v.co.copy(), n, tuple(x * occ for x in c), surf.s))
                    idx.append(table[key])
        return vdata, idx


# ------------------------------------------------------------------ vehicles
def wheel(m, x, y, r, w=0.13):
    side = 1 if y > 0 else -1
    m.cyl(r, w, (x, y, r), RUBBER, seg=18, rot=(90, 0, 0), bevel=0.02)
    m.cyl(r * 0.6, 0.02, (x, y + side * w / 2, r), CHROME, seg=14, rot=(90, 0, 0))
    m.cyl(r * 0.2, 0.03, (x, y + side * w / 2, r), DARK, seg=8, rot=(90, 0, 0))
    for k in range(5):
        a = k / 5 * math.tau; m.box((r * 0.16, 0.012, r * 0.3), (x + math.sin(a) * r * 0.38, y + side * (w / 2 + 0.008), r + math.cos(a) * r * 0.38), DARK, 0, rot=(0, math.degrees(a), 0))


def car(name, body=PAINT, L=2.3, W=0.92, hood=0.47, roof=0.74, cab=(-0.72, 0.42), wagon=False, extra=None):
    """cab: where the roof's glasshouse starts and ends at the belt line."""
    m = Model(name); h = L / 2; w = W / 2
    tail = hood + 0.03
    m.loft([(-h, w * 0.8, 0.17, tail - 0.07, 3.4), (-h + 0.05, w * 0.92, 0.13, tail - 0.02, 4), (-h + 0.25, w * 0.99, 0.12, tail, 5), (cab[0] + 0.1, w, 0.12, tail, 5.5), (0, w, 0.12, hood + 0.02, 5.5),
            (cab[1], w, 0.12, hood, 5.5), (h - 0.4, w * 0.98, 0.12, hood - 0.03, 5), (h - 0.12, w * 0.92, 0.13, hood - 0.07, 4), (h, w * 0.78, 0.17, hood - 0.13, 3.2)], body, seg=28)
    back, front = cab; rb = back + (0.08 if wagon else 0.3); rf = front - 0.36
    m.loft([(back, w * 0.86, hood - 0.06, hood + 0.03, 4), (rb, w * 0.8, hood - 0.06, roof - 0.02, 5), (rf, w * 0.8, hood - 0.06, roof - 0.02, 5), (front, w * 0.84, hood - 0.06, hood + 0.01, 4)], GLASS, seg=24)
    m.loft([(rb - 0.03, w * 0.66, roof - 0.05, roof - 0.02, 5), (rb + 0.07, w * 0.72, roof - 0.055, roof + 0.012, 5), ((rb + rf) / 2, w * 0.74, roof - 0.055, roof + 0.022, 5), (rf - 0.05, w * 0.72, roof - 0.055, roof + 0.01, 5), (rf + 0.04, w * 0.66, roof - 0.05, roof - 0.025, 5)], body, seg=20)
    for s in (-1, 1):
        # pillars: windscreen, middle, rear
        for (x0, x1) in ((rf + 0.02, front - 0.01), ((rb + rf) / 2, (rb + rf) / 2 + 0.02), (rb - 0.01, back + 0.03)):
            m.tube([(x0, s * w * 0.76, roof - 0.03), (x1, s * w * 0.86, hood + 0.01)], 0.022, body, 6)
        m.box((L * 0.62, 0.012, 0.025), (0, s * (w + 0.002), 0.27), DARK, 0)                         # sill trim
        for x in (cab[0] + 0.28, (rb + rf) / 2 + 0.02, cab[1] - 0.06): m.box((0.01, 0.01, 0.24), (x, s * (w - 0.001), 0.33), DARK, 0)  # door lines
        for x in ((rb + rf) / 2 - 0.12, cab[1] - 0.2): m.box((0.09, 0.02, 0.02), (x, s * (w + 0.004), 0.4), CHROME, 0.006)
        m.box((0.07, 0.1, 0.07), (front - 0.17, s * (w + 0.05), hood + 0.05), body, 0.025)
        for x in (-h + 0.46, h - 0.46):
            m.cyl(0.215, 0.05, (x, s * (w - 0.018), 0.19), DARK, seg=20, rot=(90, 0, 0)); wheel(m, x, s * (w - 0.05), 0.17)
        m.box((0.05, 0.2, 0.075), (h - 0.035, s * w * 0.62, hood - 0.16), HEAD, 0.02)
        m.box((0.05, 0.22, 0.07), (-h + 0.025, s * w * 0.62, hood - 0.09), TAIL, 0.02)
    m.box((0.04, W * 0.34, 0.09), (h - 0.012, 0, hood - 0.19), DARK, 0.01)
    for k in range(3): m.box((0.045, W * 0.32, 0.01), (h - 0.008, 0, hood - 0.22 + k * 0.03), CHROME, 0)
    for s in (-1, 1): m.box((0.09, W * 0.86, 0.06), (s * (h - 0.0), 0, 0.2), CHROME if s > 0 else DARK, 0.025)
    m.box((0.02, 0.2, 0.07), (-h - 0.035, 0, 0.3), WHITE, 0.004)
    m.box((0.5, 0.008, 0.004), (h - 0.42, 0.24, hood - 0.012), DARK, 0); m.box((0.5, 0.008, 0.004), (h - 0.42, -0.24, hood - 0.012), DARK, 0)
    for s in (-1, 1): m.tube([(front + 0.0, s * 0.1 + 0.05, hood + 0.025), (front - 0.14, s * 0.1 + 0.22, hood + 0.13)], 0.007, DARK, 4)
    if extra: extra(m, roof)
    return m


def taxi_top(m, roof):
    m.box((0.15, 0.36, 0.1), (-0.12, 0, roof + 0.065), S('#fff4c4', 0.4, 0, 0.75), 0.025)
    m.text('TAXI', 0.09, (-0.042, 0, roof + 0.065), DARK, (90, 0, 90)); m.text('TAXI', 0.09, (-0.198, 0, roof + 0.065), DARK, (90, 0, -90))
    for s in (-1, 1):
        for k in range(9): m.box((0.05, 0.008, 0.035), (-0.42 + k * 0.1, s * 0.463, 0.355 + (k % 2) * 0.035), DARK, 0)


def police_top(m, roof):
    m.box((0.14, 0.58, 0.03), (-0.1, 0, roof + 0.03), DARK, 0.01)
    for s, c in ((-1, '#2458ff'), (1, '#ff1c1c')): m.box((0.12, 0.24, 0.07), (-0.1, s * 0.15, roof + 0.07), S(c, 0.3, 0, 0.9), 0.025)
    for s in (-1, 1):
        m.box((0.8, 0.01, 0.18), (-0.1, s * 0.461, 0.345), S('#15181f', 0.3), 0); m.text('POLICE', 0.12, (-0.1, s * 0.468, 0.345), WHITE, (90, 0, 0 if s < 0 else 180))


car('taxi', S('#f2a80c', 0.22, 0.15), extra=taxi_top)
car('sedan', L=2.35)
car('police', S('#eef0f2', 0.22, 0.15), extra=police_top)
car('suv', L=2.45, W=0.96, hood=0.56, roof=0.92, cab=(-1.12, 0.46), wagon=True,
    extra=lambda m, r: [m.tube([(-0.85, s * 0.33, r + 0.045), (0.05, s * 0.33, r + 0.045)], 0.014, CHROME, 6) for s in (-1, 1)])


def truck(name, cab, box, lettering, sub, ink):
    m = Model(name)
    m.box((3.0, 0.7, 0.12), (0, 0, 0.28), DARK, 0.02)
    m.box((2.05, 0.98, 1.0), (-0.52, 0, 0.88), box, 0.025)
    for x in (-1.54, 0.5): m.box((0.03, 1.0, 1.02), (x, 0, 0.88), CHROME, 0.01)
    for k in range(9): m.box((0.012, 0.94, 0.01), (-1.35 + k * 0.21, 0, 1.382), S('#9ea2a4', 0.5), 0)
    m.box((0.02, 0.86, 0.86), (-1.55, 0, 0.86), S('#9aa0a6', 0.4, 0.5), 0.01); m.box((0.03, 0.02, 0.8), (-1.565, 0, 0.86), DARK, 0)
    m.loft([(0.56, 0.44, 0.2, 1.02, 6), (0.7, 0.45, 0.2, 1.06, 6), (0.98, 0.45, 0.2, 1.04, 6), (1.2, 0.45, 0.2, 0.74, 5.5), (1.42, 0.44, 0.2, 0.66, 5), (1.52, 0.38, 0.24, 0.58, 4)], cab, seg=28)
    m.loft([(0.985, 0.405, 0.72, 1.0, 5), (1.0, 0.41, 0.68, 1.0, 5), (1.2, 0.42, 0.66, 0.765, 5)], GLASS, seg=20)
    for s in (-1, 1):
        m.box((0.3, 0.012, 0.24), (0.84, s * 0.45, 0.83), GLASS, 0.004)
        m.box((0.05, 0.08, 0.16), (1.1, s * 0.53, 0.85), DARK, 0.02)
        m.box((0.05, 0.13, 0.1), (1.5, s * 0.3, 0.44), HEAD, 0.02); m.box((0.03, 0.12, 0.08), (-1.56, s * 0.38, 0.34), TAIL, 0.01)
        for x in (-1.05, 1.08): m.cyl(0.24, 0.05, (x, s * 0.43, 0.22), DARK, seg=20, rot=(90, 0, 0)); wheel(m, x, s * 0.4, 0.205, 0.16)
        r = (90, 0, 0 if s < 0 else 180)
        m.text(lettering, 0.24, (-0.52, s * 0.4935, 1.0), ink, r); m.text(sub, 0.095, (-0.52, s * 0.4935, 0.78), ink, r)
    m.box((0.05, 0.6, 0.16), (1.52, 0, 0.44), DARK, 0.01); m.box((0.1, 0.92, 0.09), (1.54, 0, 0.26), CHROME, 0.03)


truck('truck_fish', S('#e4e6e4', 0.35), S('#d9dad6', 0.5), 'PUDDLE FISH', 'fresh off the boat', S('#1f4f86', 0.5))
truck('truck_move', S('#17402c', 0.28), S('#1c4f37', 0.45), 'QUACK MOVERS', 'we waddle, you relax', S('#ecd9a0', 0.5))

m = Model('bus'); white = S('#dfe3e6', 0.3, 0.1); blue = S('#1d3f86', 0.3, 0.1)
m.loft([(-2.4, 0.46, 0.18, 1.2, 7), (-2.34, 0.52, 0.16, 1.28, 8), (2.3, 0.52, 0.16, 1.28, 8), (2.42, 0.47, 0.18, 1.2, 7)], white, seg=32)
m.box((4.72, 1.05, 0.26), (0, 0, 0.33), blue, 0.03)
for s in (-1, 1):
    for k in range(7): m.box((0.56, 0.012, 0.36), (-1.95 + k * 0.62, s * 0.523, 0.86), S('#ffdf9a', 0.2, 0, 0.35) if k % 3 else GLASS, 0.003)
    m.text('CITY BUS', 0.17, (-0.3, s * 0.53, 0.34), WHITE, (90, 0, 0 if s < 0 else 180))
    for x in (-1.45, 1.5): m.cyl(0.25, 0.05, (x, s * 0.51, 0.22), DARK, seg=20, rot=(90, 0, 0)); wheel(m, x, s * 0.47, 0.205, 0.16)
    m.box((0.04, 0.16, 0.1), (2.42, s * 0.34, 0.4), HEAD, 0.02); m.box((0.04, 0.12, 0.16), (-2.4, s * 0.38, 0.5), TAIL, 0.02)
    m.box((0.05, 0.08, 0.2), (2.36, s * 0.58, 0.95), DARK, 0.02)
m.box((0.05, 0.86, 0.46), (2.4, 0, 0.8), GLASS, 0.02); m.box((0.06, 0.6, 0.13), (2.4, 0, 1.12), S('#ff9d1e', 0.4, 0, 0.8), 0.01); m.box((0.05, 0.8, 0.4), (-2.38, 0, 0.88), GLASS, 0.02)
m.text('24 DUCK POND', 0.09, (2.434, 0, 1.12), DARK, (90, 0, 90))
for x in (-1.6, 0.2, 1.5):
    m.box((0.62, 0.62, 0.07), (x, 0, 1.3), S('#c3c8cb', 0.4, 0.2), 0.03)
    for k in range(7): m.box((0.03, 0.48, 0.02), (x - 0.21 + k * 0.07, 0, 1.34), DARK, 0)
m.text('2417', 0.3, (-0.7, 0, 1.283), DARK, (0, 0, 90))

m = Model('scooter'); green = S('#0f7f57', 0.35)
for x in (-0.33, 0.33): m.cyl(0.115, 0.06, (x, 0, 0.115), RUBBER, seg=16, rot=(90, 0, 0), bevel=0.015); m.cyl(0.06, 0.07, (x, 0, 0.115), CHROME, seg=10, rot=(90, 0, 0))
m.loft([(-0.42, 0.05, 0.22, 0.34, 3), (-0.3, 0.09, 0.17, 0.4, 3), (-0.05, 0.09, 0.15, 0.4, 3), (0.02, 0.08, 0.13, 0.2, 4), (0.2, 0.08, 0.13, 0.2, 4)], PAINT, seg=14)
m.loft([(0.18, 0.09, 0.13, 0.5, 3), (0.24, 0.09, 0.16, 0.56, 3), (0.29, 0.05, 0.24, 0.56, 3)], PAINT, seg=12)
m.tube([(0.26, 0, 0.5), (0.2, 0, 0.62)], 0.02, DARK); m.tube([(0.19, -0.16, 0.62), (0.19, 0.16, 0.62)], 0.015, DARK); m.ball(0.045, (0.29, 0, 0.5), HEAD, seg=10); m.box((0.02, 0.06, 0.04), (-0.42, 0, 0.3), TAIL, 0.008)
m.box((0.34, 0.36, 0.32), (-0.37, 0, 0.6), green, 0.03); m.box((0.345, 0.365, 0.03), (-0.37, 0, 0.72), S('#eef3ea', 0.4), 0.01); m.text('QUICK', 0.09, (-0.37, 0, 0.762), WHITE, (0, 0, 90))
coat = S('#e07b1c', 0.6); m.blob([(-0.08, 0, 0.56, 0.1, 0.11, 0.17), (-0.05, 0, 0.7, 0.09, 0.12, 0.06)], coat, 0.03)
for s in (-1, 1): m.tube([(-0.05, s * 0.12, 0.7), (0.05, s * 0.17, 0.6), (0.18, s * 0.13, 0.63)], 0.034, coat); m.tube([(-0.08, s * 0.07, 0.45), (0.08, s * 0.1, 0.42), (0.08, s * 0.08, 0.22)], 0.042, S('#20283a', 0.8))
m.ball(0.105, (-0.02, 0, 0.87), S('#f1efe8', 0.25)); m.box((0.05, 0.13, 0.06), (0.07, 0, 0.86), GLASS, 0.02)

steel = S('#8f9aa3', 0.3, 0.6)
for name in ('train_front', 'train_car'):
    m = Model(name); f = name == 'train_front'
    m.loft([(-2.95, 0.46, 0.2, 1.3, 8), (-2.9, 0.5, 0.18, 1.36, 8), (2.6 if f else 2.9, 0.5, 0.18, 1.36, 8), (2.95, 0.42 if f else 0.46, 0.22, 1.2 if f else 1.3, 6)], steel, seg=32)
    m.box((5.7, 1.02, 0.09), (0, 0, 0.42), S('#1f8a5b', 0.35), 0.01)
    for s in (-1, 1):
        for k in range(9): m.box((0.44, 0.012, 0.36), (-2.4 + k * 0.6, s * 0.503, 0.88), S('#ffe2a0', 0.3, 0, 0.8), 0.003)
        for x in (-2.1, -1.5, 1.5, 2.1): m.cyl(0.14, 0.08, (x, s * 0.38, 0.14), DARK, seg=14, rot=(90, 0, 0))
        if f: m.ball(0.075, (2.95, s * 0.26, 0.5), HEAD, (0.5, 1, 1), 10)
    m.box((5.2, 0.6, 0.18), (0, 0, 0.18), DARK, 0.02)
    for x in (-1.8, 0, 1.8): m.box((0.9, 0.5, 0.09), (x, 0, 1.38), S('#6d767d', 0.5, 0.4), 0.03)
    if f: m.box((0.06, 0.7, 0.4), (2.94, 0, 0.9), GLASS, 0.03)

# ------------------------------------------------------------------ river
def bark(p):
    n = noise.noise(Vector((p.x * 2.2, p.y * 16, p.z * 16))); g = noise.noise(p * 5)
    a, b = rgb('#4a3421'), rgb('#8a6743'); k = max(0, min(1, 0.45 + n * 0.8)); c = tuple(x + (y - x) * k for x, y in zip(a, b))
    if g > 0.2 and p.z > 0: moss = rgb('#5c7434'); c = tuple(x + (y - x) * min(1, (g - 0.2) * 3) for x, y in zip(c, moss))
    return c


for name, L in (('log_long', 3.7), ('log_short', 2.7)):
    m = Model(name, floor=False); secs = []
    for i in range(25):
        t = i / 24; x = (t - 0.5) * L; r = 0.27 + 0.025 * noise.noise(Vector((x * 1.4, 3, 0)))
        secs.append((x, r * 1.12, -r, r * 0.72, 2.3))
    m.loft(secs, S('#6b4c30', 0.75), seg=26, color=bark)
    for s in (-1, 1):
        m.cyl(0.235, 0.012, (s * (L / 2 + 0.004), 0, -0.035), S('#c79a62', 0.7), seg=20, rot=(0, 90, 0))
        for r in (0.17, 0.1): m.cyl(r, 0.016, (s * (L / 2 + 0.005), 0, -0.035), S('#a97b48' if r > 0.12 else '#d2a872', 0.7), seg=16, rot=(0, 90, 0))
    m.cyl(0.06, 0.2, (L * 0.22, 0.16, 0.17), S('#6b4c30', 0.8), r2=0.045, rot=(-35, 0, 0), seg=8, color=bark)

m = Model('lily', floor=False)
for (cx, cy, r, a0, tone) in ((0, 0, 0.46, 0.6, '#4b9a34'),):
    bm = bmesh.new(); c = bm.verts.new((0, 0, 0.0)); rings = []
    for k, rr in enumerate((0.35, 0.7, 0.92, 1.0)):
        ring = []
        for i in range(33):
            a = a0 + 0.22 + i / 32 * (math.tau - 0.44); ring.append(bm.verts.new((math.cos(a) * r * rr, math.sin(a) * r * rr, 0.012 * math.sin(a * 9) * rr + (0.035 if k == 3 else 0))))
        rings.append(ring)
    for i in range(32): bm.faces.new((c, rings[0][i], rings[0][i + 1]))
    for a, b in zip(rings, rings[1:]):
        for i in range(32): bm.faces.new((a[i], b[i], b[i + 1], a[i + 1]))
    def pad(p):
        a = math.atan2(p.y, p.x); d = p.length / 0.46; k = 0.55 + 0.45 * abs(math.sin(a * 7)); base = rgb('#3f8a2c'); lite = rgb('#7cc24e')
        return tuple((x * k + y * (1 - k)) * (0.8 + 0.3 * d) for x, y in zip(base, lite))
    m.add(bm, S(tone, 0.35), (cx, cy, 0.03), smooth=180, color=pad)
m = Model('lotus', floor=False)
for ring, (n, r, tilt, s) in enumerate(((8, 0.075, 28, 1.0), (7, 0.045, 55, 0.85), (5, 0.02, 75, 0.7))):
    for i in range(n): a = 360 / n * (i + ring * 0.5); m.ball(0.075 * s, (math.cos(math.radians(a)) * r, math.sin(math.radians(a)) * r, 0.07 + ring * 0.02), S('#f29cc4' if ring else '#e879ae', 0.5), (1, 0.45, 0.16), 8, (0, -tilt, a))
m.ball(0.03, (0, 0, 0.11), S('#ffd34d', 0.5), seg=8)

m = Model('turtle', floor=False)
def shell(p):
    c = rgb('#5b7a35') if noise.cell(Vector((p.x * 7, p.y * 7, 0))) > 0 else rgb('#3f5a2a'); return c
m.ball(0.36, (0, 0, 0.02), S('#4c6b30', 0.45), (1.12, 0.95, 0.56), 22, color=shell); m.ball(0.37, (0, 0, -0.01), S('#b89d58', 0.6), (1.14, 0.98, 0.22), 20)
skin = S('#7d9a4c', 0.6); m.blob([(0.45, 0, 0.09, 0.1, 0.08, 0.08), (0.36, 0, 0.04, 0.1, 0.06, 0.05)], skin, 0.03)
for s in (-1, 1): m.ball(0.018, (0.52, s * 0.05, 0.13), DARK, seg=8); m.ball(0.11, (0.24, s * 0.35, -0.03), skin, (1, 1, 0.35), 10, (0, 0, s * 40)); m.ball(0.1, (-0.28, s * 0.3, -0.03), skin, (1, 0.8, 0.35), 10, (0, 0, -s * 40))

# ------------------------------------------------------------------ street props
red = S('#a81c18', 0.35, 0.1); iron = S('#22262b', 0.45, 0.6); blue = S('#1c2f7c', 0.35, 0.15)
m = Model('hydrant')
m.cyl(0.13, 0.05, (0, 0, 0.025), red, bevel=0.01); m.cyl(0.095, 0.34, (0, 0, 0.2), red, r2=0.085); m.cyl(0.12, 0.035, (0, 0, 0.36), red, bevel=0.01); m.ball(0.1, (0, 0, 0.375), S('#d8d8d4', 0.35, 0.3), (1, 1, 0.8)); m.cyl(0.028, 0.06, (0, 0, 0.47), S('#d8d8d4', 0.35, 0.3), seg=6)
for s in (-1, 1): m.cyl(0.045, 0.07, (0, s * 0.11, 0.27), S('#d8d8d4', 0.35, 0.3), rot=(90, 0, 0), seg=10)
m.cyl(0.058, 0.08, (0.11, 0, 0.24), S('#d8d8d4', 0.35, 0.3), rot=(0, 90, 0), seg=10)
for k in range(8): a = k / 8 * math.tau; m.cyl(0.012, 0.02, (math.cos(a) * 0.108, math.sin(a) * 0.108, 0.06), iron, seg=6)

m = Model('mailbox')
m.loft([(-0.17, 0.2, 0.14, 0.7, 7), (0.17, 0.2, 0.14, 0.7, 7)], blue, seg=24); m.cyl(0.172, 0.4, (0, 0, 0.6), blue, rot=(90, 0, 0), seg=24)
for x in (-0.14, 0.14):
    for y in (-0.16, 0.16): m.box((0.04, 0.04, 0.16), (x, y, 0.08), blue, 0.005)
m.box((0.02, 0.3, 0.1), (0.165, 0, 0.62), S('#0f1a48', 0.4), 0.005); m.box((0.04, 0.3, 0.025), (0.185, 0, 0.57), CHROME, 0.01); m.box((0.01, 0.24, 0.13), (0.173, 0, 0.36), WHITE, 0); m.text('MAIL', 0.09, (0.18, 0, 0.36), blue, (90, 0, 90))

m = Model('bags')
for x, y, r, c, sd in ((-0.13, 0.05, 0.23, '#17181b', 1), (0.16, 0.1, 0.2, '#1d1f24', 2), (0.06, -0.15, 0.21, '#1c2330', 3)):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r)
    for v in bm.verts:
        d = v.co.normalized(); f = 1 + 0.16 * abs(noise.noise(d * 4 + Vector((sd, 0, 0)))) + 0.07 * noise.noise(d * 9 + Vector((0, sd, 0)))
        v.co *= f; v.co.z = max(v.co.z * 0.86, -r * 0.7)
    m.add(bm, S(c, 0.28), (x, y, r * 0.7), smooth=70)
    m.cyl(0.03, 0.08, (x, y, r * 1.63), S(c, 0.3), r2=0.06, seg=8)
m.box((0.2, 0.15, 0.13), (-0.28, -0.22, 0.065), S('#8a6a45', 0.85), 0.006, rot=(0, 0, 20))

terra = S('#8d8880', 0.8, jitter=0.2)
for name, cols, sd in (('planter', ('#c8741c', '#d98a24', '#a85a16', '#e2a43a'), 1), ('planter_green', ('#46662c', '#5c7e35', '#38561f', '#7a9a48'), 2)):
    m = Model(name)
    m.box((0.62, 0.62, 0.26), (0, 0, 0.13), terra, 0.02); m.box((0.68, 0.68, 0.05), (0, 0, 0.26), terra, 0.015); m.box((0.56, 0.56, 0.02), (0, 0, 0.285), S('#2f2219', 0.95), 0)
    m.tube([(0, 0, 0.25), (0.02, 0.01, 0.6), (-0.02, 0.0, 0.9)], 0.032, S('#4c3726', 0.9)); m.tube([(0.02, 0.01, 0.6), (0.16, 0.08, 0.85)], 0.018, S('#4c3726', 0.9), 6); m.tube([(0.02, 0.01, 0.62), (-0.15, -0.1, 0.86)], 0.018, S('#4c3726', 0.9), 6)
    m.leaves(560, (0, 0, 0.92), (0.42, 0.42, 0.38), 0.062, cols, sd)
    m.leaves(60, (0, 0, 0.31), (0.27, 0.27, 0.05), 0.04, (cols[1], '#6d7f34'), sd + 5)
m = Model('tree')
m.tube([(0, 0, 0), (0.03, 0, 0.5), (0, 0.03, 1.1)], 0.07, S('#46362a', 0.95))
for a in range(5): r = a / 5 * math.tau; m.tube([(0, 0.02, 0.8), (math.cos(r) * 0.4, math.sin(r) * 0.4, 1.25)], 0.03, S('#46362a', 0.95), 6)
m.leaves(1100, (0, 0, 1.4), (0.75, 0.75, 0.55), 0.085, ('#3b5324', '#5b6f2c', '#8c7a2a', '#b0802a'), 4)

m = Model('cone'); org = S('#e2491a', 0.45)
m.box((0.32, 0.32, 0.035), (0, 0, 0.018), S('#1a1a1c', 0.7), 0.01)
for z0, z1, s in ((0.035, 0.17, org), (0.17, 0.25, WHITE), (0.25, 0.32, org), (0.32, 0.38, WHITE), (0.38, 0.46, org)):
    f = lambda z: 0.115 - 0.2 * (z - 0.035); m.cyl(f(z0), z1 - z0, (0, 0, (z0 + z1) / 2), s, r2=f(z1), seg=18)

m = Model('barricade')
for z in (0.2, 0.4):
    m.box((0.84, 0.035, 0.13), (0, 0, z), WHITE, 0.006)
    for k in range(6):
        for s in (-1, 1): m.box((0.065, 0.004, 0.148), (-0.35 + k * 0.14, s * 0.019, z), S('#d33a1c', 0.45), 0, rot=(0, 35, 0))
for s in (-1, 1):
    for t in (-1, 1): m.tube([(s * 0.36, 0, 0.5), (s * 0.36, t * 0.15, 0)], 0.018, iron, 6)
    m.cyl(0.05, 0.05, (s * 0.36, 0, 0.53), S('#c8860e', 0.4), seg=12)
m.cyl(0.045, 0.035, (0.36, 0, 0.57), AMBER, seg=12, rot=(90, 0, 0)); m.cyl(0.045, 0.035, (-0.36, 0, 0.57), S('#8a5c10', 0.35), seg=12, rot=(90, 0, 0))

m = Model('pipes'); conc = S('#83888a', 0.8, jitter=0.25)
for y, z in ((-0.21, 0.2), (0.21, 0.2), (0, 0.55)):
    if z < 0.5 or True:
        m.cyl(0.2, 0.92, (0, y, z), conc, rot=(0, 90, 0), seg=22)
        for s in (-1, 1): m.cyl(0.21, 0.06, (s * 0.43, y, z), conc, rot=(0, 90, 0), seg=22, bevel=0.01); m.cyl(0.145, 0.004, (s * 0.463, y, z), S('#0c0d0f', 0.95), rot=(0, 90, 0), seg=18)

m = Model('manhole', ao=False); m.cyl(0.3, 0.012, (0, 0, 0.004), S('#23262a', 0.4, 0.6), seg=28); m.cyl(0.25, 0.018, (0, 0, 0.004), S('#34383d', 0.35, 0.7), seg=28)
for k in range(-3, 4): m.box((math.sqrt(max(0, 0.055 - (k * 0.06) ** 2)) * 1.7, 0.022, 0.026), (0, k * 0.06, 0.004), S('#1a1c20', 0.5, 0.5), 0)

m = Model('lamp')
m.cyl(0.11, 0.1, (0, 0, 0.05), iron, bevel=0.02); m.cyl(0.07, 0.3, (0, 0, 0.22), iron, r2=0.045); m.tube([(0, 0, 0.3), (0, 0, 2.5)], 0.034, iron)
m.tube([(0, 0, 2.5), (0.12, 0, 2.68), (0.35, 0, 2.76), (0.68, 0, 2.76)], 0.026, iron)
m.loft([(0.6, 0.05, 2.72, 2.8, 4), (0.72, 0.11, 2.71, 2.82, 4), (1.0, 0.1, 2.71, 2.8, 4), (1.1, 0.05, 2.72, 2.77, 4)], iron, seg=16); m.box((0.32, 0.16, 0.02), (0.85, 0, 2.7), HEAD, 0.005)

m = Model('crossing')
m.cyl(0.07, 0.04, (0, 0, 0.02), iron); m.tube([(0, 0, 0), (0, 0, 1.05)], 0.025, S('#d5d6d2', 0.5))
for a in (-40, 40): m.box((0.62, 0.025, 0.1), (0, -0.035, 1.0), S('#ece6d2', 0.5), 0.006, rot=(0, a, 0))
m.box((0.36, 0.04, 0.05), (0, -0.02, 0.72), iron, 0.01)
for s in (-1, 1): m.cyl(0.075, 0.03, (s * 0.14, -0.04, 0.72), DARK, rot=(90, 0, 0), seg=16); m.cyl(0.05, 0.02, (s * 0.14, -0.065, 0.72), S('#6d1512', 0.3), rot=(90, 0, 0), seg=14)

wood = S('#6d4526', 0.8, jitter=0.25)
m = Model('stall')
m.box((0.92, 0.62, 0.42), (0, 0.06, 0.21), wood, 0.01); m.box((0.98, 0.7, 0.04), (0, 0.04, 0.44), S('#8a5a32', 0.7), 0.01)
for x in (-0.45, 0.45):
    for y in (-0.3, 0.38): m.tube([(x, y, 0), (x, y, 1.08 if y < 0 else 1.25)], 0.018, wood, 6)
for k in range(9): m.box((0.112, 0.92, 0.02), (-0.448 + k * 0.112, 0.02, 1.2), S('#b3211b' if k % 2 else '#e8c65a', 0.7), 0.004, rot=(10, 0, 0)); m.box((0.112, 0.015, 0.1), (-0.448 + k * 0.112, -0.435, 1.07), S('#b3211b' if k % 2 else '#e8c65a', 0.7), 0.004)
for k in range(8): m.ball(0.022, (-0.42 + k * 0.12, -0.45, 1.0), S('#ffe3a0', 0.3, 0, 1), seg=6)
for x, c in ((-0.32, '#d9871f'), (-0.08, '#b9271c'), (0.16, '#6b9a2c'), (0.36, '#e2b62f')):
    m.box((0.2, 0.3, 0.07), (x, -0.08, 0.49), wood, 0.005)
    for i in range(3):
        for j in range(4): m.ball(0.035, (x - 0.055 + i * 0.055, -0.18 + j * 0.065, 0.54 + rnd.random() * 0.015), S(c, 0.4), seg=7)

m = Model('crate')
for z in (0.05, 0.15, 0.25): 
    for s in (-1, 1): m.box((0.62, 0.02, 0.07), (0, s * 0.25, z), wood, 0.004); m.box((0.02, 0.5, 0.07), (s * 0.3, 0, z), wood, 0.004)
m.box((0.58, 0.46, 0.2), (0, 0, 0.1), S('#2c1f14', 0.9), 0)
for i in range(6):
    for j in range(5): m.ball(0.056, (-0.24 + i * 0.096, -0.18 + j * 0.09, 0.24 + rnd.random() * 0.03), S(('#d8531b', '#e07a22', '#c9431a')[(i + j) % 3], 0.45), seg=8)

m = Model('lantern', ao=False)
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=12, radius=0.17); m.add(bm, S('#f01d10', 0.5, 0, 0.32), scale=(1, 1, 0.82), smooth=20)
for s in (-1, 1): m.cyl(0.07, 0.03, (0, 0, s * 0.135), S('#d6a63a', 0.4, 0.5), seg=12)
m.cyl(0.012, 0.14, (0, 0, -0.21), S('#d6a63a', 0.6), seg=6)

m = Model('bench')
for y, z in ((-0.12, 0.24), (0, 0.24), (0.12, 0.24)): m.box((0.9, 0.09, 0.03), (0, y, z), wood, 0.008)
for z in (0.36, 0.47): m.box((0.9, 0.03, 0.08), (0, 0.2 + (z - 0.36) * 0.3, z), wood, 0.008)
for x in (-0.36, 0.36): m.tube([(x, -0.14, 0), (x, -0.14, 0.22), (x, 0.17, 0.22), (x, 0.24, 0.52)], 0.02, iron, 6); m.tube([(x, 0.17, 0.22), (x, 0.17, 0)], 0.02, iron, 6)

m = Model('rails')
for k in range(8): m.box((0.24, 0.94, 0.07), (-1.75 + k * 0.5, 0, 0.02), S('#5a4636', 0.9, jitter=0.35), 0.012)
for s in (-1, 1): m.box((4, 0.05, 0.03), (0, s * 0.3, 0.07), S('#4d4640', 0.5, 0.6), 0); m.box((4, 0.032, 0.05), (0, s * 0.3, 0.1), S('#b9c0c6', 0.18, 0.95), 0.006)

m = Model('shop')     # a lit shopfront, 2.6 wide, facing -Y (toward the player) with the awning over the pavement
brick = S('#4a2d26', 0.85, jitter=0.3)
m.box((2.7, 1.0, 1.9), (0, 0.5, 0.95), brick, 0.01); m.box((2.8, 1.1, 0.12), (0, 0.5, 1.93), S('#6b645c', 0.7), 0.03)
for x in (-0.8, 0.15): m.box((0.8, 0.03, 0.72), (x, -0.01, 0.72), S('#ffc56e', 0.4, 0, 0.55), 0); m.box((0.86, 0.05, 0.05), (x, -0.02, 0.34), DARK, 0.01); m.box((0.03, 0.05, 0.72), (x, -0.02, 0.72), DARK, 0)
m.box((0.5, 0.04, 1.0), (0.98, -0.01, 0.5), S('#1e4437', 0.5), 0.01); m.box((0.34, 0.05, 0.55), (0.98, -0.015, 0.66), S('#ffcf82', 0.4, 0, 0.5), 0.005)
for k in range(12): m.box((0.22, 0.6, 0.02), (-1.21 + k * 0.22, -0.28, 1.3), PAINT if k % 2 else S('#ece6d8', 0.7), 0, rot=(24, 0, 0)); m.box((0.22, 0.012, 0.11), (-1.21 + k * 0.22, -0.555, 1.13), PAINT if k % 2 else S('#ece6d8', 0.7), 0)
m.box((1.7, 0.05, 0.26), (0, -0.02, 1.66), DARK, 0.01); m.text("DUCK & DAUGHTERS", 0.15, (0, -0.05, 1.66), S('#ffd98a', 0.4, 0, 0.9), (90, 0, 0))
m.box((0.7, 0.6, 0.35), (-0.6, 0.6, 2.1), S('#777f84', 0.5, 0.4), 0.03); m.cyl(0.2, 0.02, (-0.6, 0.6, 2.285), DARK)

m = Model('reeds')
for i in range(26):
    a, d = rnd.uniform(0, 6.28), rnd.uniform(0, 0.28); x, y, h = math.cos(a) * d, math.sin(a) * d, rnd.uniform(0.4, 0.8); lx, ly = rnd.uniform(-0.12, 0.12), rnd.uniform(-0.12, 0.12)
    m.tube([(x, y, 0), (x + lx, y + ly, h)], 0.009, S(rnd.choice(('#5d7434', '#768a3c', '#4b6229')), 0.8), 4)
    if i % 4 == 0: m.cyl(0.024, 0.13, (x + lx, y + ly, h), S('#5b3a20', 0.9), seg=8)

# ------------------------------------------------------------------ power-ups
m = Model('umbrella', ao=False, floor=False)     # its handle's bottom at 0
for k in range(8):
    bm = bmesh.new(); rows = []
    for i in range(7):
        t = i / 6; rr = math.sin(t * 1.35) * 0.43 / math.sin(1.35); z = 0.62 + math.cos(t * 1.35) * 0.25 - 0.055; row = []
        for j in range(5): u = j / 4; a = (k + u) / 8 * math.tau; sag = 1 - 0.09 * math.sin(u * math.pi) * t; row.append(bm.verts.new((math.cos(a) * rr * sag, math.sin(a) * rr * sag, z)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for j in range(4): 
            f = bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
    m.add(bm, S('#c9150f' if k % 2 else '#f4f1ea', 0.45), smooth=180)
m.tube([(0, 0, 0.05), (0, 0, 0.9)], 0.012, CHROME, 6); m.tube([(0, 0, 0.06), (0.03, 0, 0.01), (0.07, 0, 0.02), (0.08, 0, 0.06)], 0.018, S('#7a4a22', 0.5), 6); m.ball(0.02, (0, 0, 0.9), CHROME, seg=8)

m = Model('whistle', floor=False); gold = S('#e9b53a', 0.18, 0.85)
m.cyl(0.15, 0.15, (-0.05, 0, 0.17), gold, rot=(90, 0, 0), seg=28, bevel=0.015); m.box((0.3, 0.13, 0.11), (0.16, 0, 0.255), gold, 0.02); m.box((0.05, 0.1, 0.06), (0.07, 0, 0.3), DARK, 0.005); m.cyl(0.05, 0.16, (-0.05, 0, 0.17), DARK, rot=(90, 0, 0), seg=14); m.cyl(0.035, 0.02, (-0.21, 0, 0.23), CHROME, rot=(90, 0, 0), seg=12)

m = Model('bread', floor=False)
def crust(p): k = max(0, min(1, (p.z - 0.05) * 5)); return tuple(a + (b - a) * k for a, b in zip(rgb('#d9a55c'), rgb('#9a5420')))
m.blob([(x, 0, 0.13, 0.12, 0.13, 0.12) for x in (-0.18, -0.06, 0.06, 0.18)], S('#b9702e', 0.6), 0.03, 0.008, color=crust)
for x in (-0.14, 0, 0.14): m.box((0.03, 0.2, 0.02), (x, 0, 0.268), S('#f0d59a', 0.8), 0.008, rot=(0, 0, 25))

m = Model('boots', floor=False); wel = S('#e8b90f', 0.2)
for y in (-0.1, 0.1):
    m.blob([(0, y, 0.09, 0.085, 0.07, 0.07), (0.1, y, 0.07, 0.1, 0.07, 0.055)], wel, 0.025); m.cyl(0.075, 0.24, (-0.02, y, 0.22), wel, r2=0.085, seg=16); m.cyl(0.092, 0.035, (-0.02, y, 0.335), S('#b03018', 0.3), seg=16, bevel=0.008); m.cyl(0.07, 0.01, (-0.02, y, 0.35), DARK, seg=14)
    m.box((0.28, 0.13, 0.03), (0.045, y, 0.018), S('#7a2a14', 0.6), 0.012)

# ------------------------------------------------------------------ birds (facing +X)
def fluff(a, b, lo=0.0, hi=0.5):
    a, b = rgb(a), rgb(b)
    def f(p):
        k = max(0, min(1, (p.z - lo) / (hi - lo))) * 0.8 + 0.2 * noise.noise(p * 30); k = max(0, min(1, k)); return tuple(x + (y - x) * k for x, y in zip(a, b))
    return f


yel = fluff('#d98a0a', '#ffc926', 0.05, 0.5); beak = S('#e8680c', 0.4); foot = S('#e0650f', 0.5)
m = Model('duck')
m.blob([(-0.02, 0, 0.2, 0.2, 0.185, 0.145), (0.08, 0, 0.2, 0.13, 0.155, 0.125), (-0.19, 0, 0.27, 0.1, 0.1, 0.07), (-0.27, 0, 0.34, 0.055, 0.06, 0.035, (0, 35, 0)), (0.1, 0, 0.33, 0.11, 0.115, 0.1), (0.13, 0, 0.48, 0.16, 0.155, 0.148)], S('#ffc926', 0.75), 0.024, 0.008, 26, color=yel)
for k, (x, z, t) in enumerate(((0.1, 0.645, -25), (0.07, 0.64, -50), (0.13, 0.64, 0))): m.ball(0.03, (x, 0, z), S('#ffcf33', 0.75), (0.45, 0.4, 1.3), 8, (0, t, 0))
def duckface(m, x, z, k, bill=beak, eye=None):
    e = eye or 0.082 * k
    m.loft([(x + 0.09 * k, 0.05 * k, z - 0.05 * k, z + 0.015 * k, 2.4), (x + 0.14 * k, 0.055 * k, z - 0.05 * k, z - 0.005 * k, 2.6), (x + 0.2 * k, 0.06 * k, z - 0.05 * k, z - 0.022 * k, 2.8), (x + 0.235 * k, 0.045 * k, z - 0.046 * k, z - 0.026 * k, 2.6)], bill, seg=16, smooth=70)
    for s in (-1, 1): m.ball(0.024 * k, (x + 0.078 * k, s * e * 0.86, z + 0.032 * k), S('#0a0a0c', 0.08), seg=12); m.ball(0.008 * k, (x + 0.097 * k, s * e * 0.88, z + 0.046 * k), S('#ffffff', 0.2, 0, 0.6), seg=6)
duckface(m, 0.152, 0.485, 1.12, eye=0.118)
def feet(m, k=1.0, gap=0.075):
    for s in (-1, 1):
        m.tube([(0.0, s * gap, 0.09 * k), (0.0, s * gap, 0.012)], 0.016 * k, foot, 6)
        bm = bmesh.new(); pts = [(-0.02, 0), (0.05, 0.05), (0.075, 0.022), (0.1, 0), (0.075, -0.022), (0.05, -0.05)]; top = [bm.verts.new((x * k, y * k, 0.016)) for x, y in pts]; bot = [bm.verts.new((x * k, y * k, 0.002)) for x, y in pts]
        bm.faces.new(top); bm.faces.new(bot[::-1]); [bm.faces.new((bot[i], bot[(i + 1) % 6], top[(i + 1) % 6], top[i])) for i in range(6)]
        m.add(bm, foot, (0, s * gap, 0))
feet(m)
# wings: pivot at the shoulder, lying along -X against the body
for name, s in (('duck_wing_l', 1), ('duck_wing_r', -1)):
    m = Model(name, ao=False, floor=False); m.blob([(-0.06, s * 0.0, -0.02, 0.12, 0.036, 0.085), (-0.17, s * -0.012, 0.0, 0.08, 0.026, 0.05)], S('#f7b81a', 0.75), 0.022, 0.006, 26, color=fluff('#d5860a', '#ffcc33', -0.1, 0.08))

for name, lo, hi in (('duckling', '#d9920f', '#ffd23a'), ('duckling_gold', '#c9820a', '#ffe27a')):
    m = Model(name); g = name.endswith('gold')
    m.blob([(-0.01, 0, 0.105, 0.105, 0.098, 0.08), (-0.11, 0, 0.14, 0.045, 0.045, 0.03), (0.05, 0, 0.17, 0.065, 0.07, 0.05), (0.055, 0, 0.245, 0.098, 0.096, 0.09)], S('#ffd23a', 0.25 if g else 0.8, 0.75 if g else 0, 0.12 if g else 0), 0.021, 0.006, 40, color=fluff(lo, hi, 0.02, 0.28))
    duckface(m, 0.07, 0.24, 0.7, eye=0.074); feet(m, 0.62, 0.04)
    for s in (-1, 1): m.ball(0.05, (-0.025, s * 0.098, 0.12), S('#f3bd22', 0.8), (1.25, 0.35, 0.75), 10)

# the hen on the nest: a mottled brown mallard
def hen(p):
    k = noise.noise(Vector((p.x * 34, p.y * 34, p.z * 26))); a, b, c = rgb('#4b3120'), rgb('#a57c4e'), rgb('#d9b98a')
    col = tuple(x + (y - x) * max(0, min(1, 0.5 + k * 1.4)) for x, y in zip(a, b)); return tuple(x + (y - x) * max(0, k - 0.35) * 2 for x, y in zip(col, c))
m = Model('hen')
m.blob([(0, 0, 0.27, 0.3, 0.2, 0.15), (-0.27, 0, 0.32, 0.12, 0.1, 0.06), (0.16, 0, 0.36, 0.1, 0.1, 0.12), (0.22, 0, 0.53, 0.12, 0.105, 0.1)], S('#8a6440', 0.75), 0.022, 0.007, 26, color=hen); duckface(m, 0.22, 0.54, 1.0, S('#c98a2c', 0.4))
for s in (-1, 1): m.ball(0.17, (-0.07, s * 0.185, 0.3), S('#7a5636', 0.75), (1.35, 0.25, 0.62), 22, (0, -8, 0), color=hen); m.box((0.12, 0.02, 0.05), (-0.17, s * 0.225, 0.29), S('#2a55b8', 0.35, 0.3), 0.01, rot=(0, -8, 0))
m = Model('nest')
r2 = random.Random(5)
for i in range(190):
    a = r2.uniform(0, math.tau); rr = r2.uniform(0.3, 0.48); z = 0.03 + (0.12 * (rr - 0.3) / 0.18) + r2.uniform(0, 0.05); L = r2.uniform(0.12, 0.26); t = a + math.pi / 2 + r2.uniform(-0.5, 0.5)
    p = Vector((math.cos(a) * rr, math.sin(a) * rr, z)); d = Vector((math.cos(t), math.sin(t), r2.uniform(-0.25, 0.25))) * L / 2
    m.tube([p - d, p + d], 0.0085, S(r2.choice(('#a88348', '#c9a566', '#7b5c32', '#dcc084')), 0.9), 4)
m.cyl(0.36, 0.05, (0, 0, 0.03), S('#8a6a3a', 0.95), seg=20)
for x, y in ((0.28, 0.16), (0.3, -0.12)): m.ball(0.06, (x, y, 0.11), S('#dfe8dc', 0.5), (1, 0.8, 0.8), 12)

# the hawk: wings spread, gliding along +X, each wing on its own shoulder pivot
def plume(p):
    k = noise.noise(Vector((p.x * 22, p.y * 9, 1))); return tuple(x + (y - x) * max(0, min(1, 0.45 + k)) for x, y in zip(rgb('#3a2415'), rgb('#8a5a32')))
m = Model('hawk', floor=False)
m.blob([(0, 0, 0, 0.32, 0.13, 0.12), (0.27, 0, 0.04, 0.12, 0.1, 0.1), (0.38, 0, 0.07, 0.095, 0.085, 0.085)], S('#6b4526', 0.75), 0.026, 0.008, 24, color=lambda p: plume(p) if p.z > -0.03 else tuple(x * (0.7 + 0.5 * noise.noise(p * 30)) for x in rgb('#d8c09a')))
m.loft([(0.45, 0.035, 0.04, 0.1, 2.4), (0.5, 0.026, 0.02, 0.09, 2.4), (0.54, 0.01, -0.01, 0.05, 2.2)], S('#e2b13a', 0.35), seg=12, smooth=70); m.ball(0.018, (0.545, 0, 0.012), DARK, seg=8)
for s in (-1, 1):
    m.ball(0.02, (0.44, s * 0.062, 0.095), S('#ffb21a', 0.1, 0, 0.5), seg=10); m.ball(0.011, (0.452, s * 0.073, 0.097), S('#050505', 0.1), seg=8); m.box((0.07, 0.02, 0.014), (0.435, s * 0.062, 0.122), S('#2c1a0e', 0.8), 0.004, rot=(0, 18, 0))
    m.tube([(0.02, s * 0.07, -0.08), (0.08, s * 0.08, -0.22)], 0.022, S('#d9a92e', 0.5), 6)
    for t in (-0.05, 0, 0.05): m.tube([(0.08, s * 0.08, -0.22), (0.14, s * 0.08 + t, -0.26), (0.15, s * 0.08 + t, -0.31)], 0.011, S('#d9a92e', 0.5), 5)
def feather(m, a, b, w, c):
    a, b = Vector(a), Vector(b); d = (b - a); side = Vector((-d.y, d.x, 0)).normalized() * w; bm = bmesh.new(); rows = []
    for t, k in ((0, 0.6), (0.4, 1), (0.8, 0.85), (0.95, 0.45), (1, 0.05)): p = a + d * t; rows.append([bm.verts.new(p - side * k), bm.verts.new(p + Vector((0, 0, 0.012))), bm.verts.new(p + side * k)])
    for p, q in zip(rows, rows[1:]): bm.faces.new((p[0], q[0], q[1], p[1])); bm.faces.new((p[1], q[1], q[2], p[2]))
    m.add(bm, S(c, 0.75), smooth=180)
for k in range(-3, 4): feather(m, (-0.25, k * 0.02, 0.0 - abs(k) * 0.002), (-0.68 + abs(k) * 0.02, k * 0.085, 0), 0.05, '#8c4a24' if k % 2 else '#a55a2c')
for name, s in (('hawk_wing_l', 1), ('hawk_wing_r', -1)):
    m = Model(name, ao=False, floor=False)
    m.blob([(0.03, s * 0.12, 0, 0.13, 0.16, 0.04), (0.08, s * 0.42, 0.01, 0.12, 0.2, 0.032), (0.05, s * 0.72, 0.0, 0.09, 0.18, 0.024)], S('#5f3d22', 0.75), 0.035, 0.007, 24, color=plume)
    for i in range(16):
        t = i / 15; y = s * (0.08 + 0.78 * t); out = max(0, t - 0.55) / 0.45
        feather(m, (0.02, y, -0.012 - i * 0.0012), (-0.38 + 0.28 * out ** 2, y + s * (0.05 + 0.5 * out), -0.012 - i * 0.0012), 0.043, ('#4a2e1a', '#6e4a2a')[i % 2] if t < 0.75 else '#2b1a10')


# ------------------------------------------------------------------ export
def main():
    blob, table = bytearray(), {}
    for name, m in MODELS.items():
        v, idx = m.bake()
        lo = [min(p[0][i] for p in v) for i in range(3)]; hi = [max(p[0][i] for p in v) for i in range(3)]
        scale = max(max(abs(a), abs(b)) for a, b in zip(lo, hi))
        assert len(v) < 65536, name
        at = len(blob)
        for p, _, _, _ in v: blob += struct.pack('<4h', *(round(x / scale * 32767) for x in (p.x, p.z, -p.y)), 0)
        for _, n, _, _ in v: blob += struct.pack('<4b', *(max(-127, min(127, round(x * 127))) for x in (n.x, n.z, -n.y)), 0)
        for _, _, c, _ in v: blob += struct.pack('<4B', *(round(max(0, min(1, x)) ** 0.5 * 255) for x in c), 255)     # sqrt keeps the darks smooth; squared in the shader
        for _, _, _, s in v: blob += struct.pack('<4B', *(round(max(0, min(1, x)) * 255) for x in s))
        for i in idx: blob += struct.pack('<H', i)
        while len(blob) % 4: blob.append(0)
        table[name] = [at, len(v), len(idx), round(scale, 5)]
        print(f'{name:16} {len(v):6} verts {len(idx) // 3:6} tris')
    head = json.dumps(table, separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
    with open(OUT, 'wb') as f: f.write(struct.pack('<I', len(head))); f.write(head); f.write(blob)
    print('wrote', OUT, 4 + len(head) + len(blob), 'bytes')


main()
