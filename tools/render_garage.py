"""Renders the landing page's scroll sequence: the concept car reversing into
bay 14 of a night-time parking garage, in Blender (Cycles).

The page scrubs through these frames as you scroll (src/ui/hero.js), so every
frame here is one step of scroll progress, 0 at the top of the page and 1 when
the car is parked.

Needs Blender 4.2+ or the `bpy` module from PyPI:

    python -m venv .bvenv && .bvenv/bin/pip install bpy fonttools brotli
    .bvenv/bin/python tools/render_garage.py --shot wide --frames 64 --samples 32 --scale 0.9 \
        --car CarConcept-plain.glb --font archivo-bold-wide.ttf --out /tmp/wide
    .bvenv/bin/python tools/render_garage.py --shot tall --frames 64 --samples 32 --scale 0.8 \
        --car CarConcept-plain.glb --font archivo-bold-wide.ttf --out /tmp/tall

then tools/pack_frames.py turns the PNGs into the WebP frames in
assets/garage/.  --only 0.5 renders a single frame for checking a look.

Inputs: the CarConcept model (CC BY 4.0, see README) as a plain .glb, since
Blender's importer can't read the meshopt-compressed copy in assets/3d (an
uncompressed copy of it, made with gltf-transform and no meshopt step), Archivo as a static TTF for the painted
bay numbers (`fonttools varLib.instancer` on assets/fonts, wght=700 wdth=112),
and assets/3d/env-warehouse.exr (Poly Haven, CC0).  The garage itself (floor,
walls, pillars, lights) is modelled here; its materials are Blender
procedurals, so there are no texture files to credit.
"""

import argparse
import math
import os
import sys

import bpy
import mathutils
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ---------------------------------------------------------------- layout ----
# World units are metres, Z up.  The back wall of the bays runs along y=WALL_Y;
# bay 14 is centred on x=0 and the aisle runs along x in front of the bays.
WALL_Y = 2.3
BAY_W = 3.0
BAY_D = 5.6
LINE_W = 0.12
CEIL = 3.1
PARK_GAP = 0.36          # bumper to wall when parked: the readout shows STOP


def smooth(a, b, x):
    x = min(1.0, max(0.0, (x - a) / (b - a)))
    return x * x * (3 - 2 * x)


def ease_in_out(x):
    return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def drive_curve(t, start=0.03, end=0.84, accel=0.14, brake=0.36):
    """How far along its path the car is at scroll t: a short pull-away, an
    even speed, then a long brake, so every rendered frame moves the car about
    the same distance instead of bunching the motion into the middle."""
    u = min(1.0, max(0.0, (t - start) / (end - start)))
    cruise = 1 - accel - brake
    total = accel / 2 + cruise + brake / 2
    if u < accel:
        d = u * u / (2 * accel)
    elif u < accel + cruise:
        d = accel / 2 + (u - accel)
    else:
        r = 1 - u
        d = total - r * r / (2 * brake)
    return d / total


def bezier(p, t):
    u = 1 - t
    return p[0] * u ** 3 + p[1] * 3 * u * u * t + p[2] * 3 * u * t * t + p[3] * t ** 3


# ------------------------------------------------------------- materials ----

def node_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return m, nt, bsdf


def noise(nt, scale, detail=6, rough=0.6, coord=None):
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough
    if coord is not None:
        nt.links.new(coord, n.inputs['Vector'])
    return n


def ramp(nt, src, stops):
    r = nt.nodes.new('ShaderNodeValToRGB')
    els = r.color_ramp.elements
    for i, (pos, col) in enumerate(stops):
        e = els[i] if i < len(els) else els.new(pos)
        e.position = pos
        e.color = col
    nt.links.new(src, r.inputs['Fac'])
    return r


def concrete(name, base=0.07, spread=0.035, rough=(0.5, 0.82), scale=1.0, wet=0.0):
    """Cast concrete: two scales of mottling, pores in the bump, and a few
    smoother, damp-looking patches that catch the strip lights."""
    m, nt, bsdf = node_mat(name)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    co = tc.outputs['Object']
    big = noise(nt, 0.35 * scale, 4, 0.55, co)
    small = noise(nt, 9 * scale, 10, 0.7, co)
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'FLOAT'
    mix.inputs['Factor'].default_value = 0.35
    nt.links.new(big.outputs['Fac'], mix.inputs['A'])
    nt.links.new(small.outputs['Fac'], mix.inputs['B'])
    b0, b1 = base - spread, base + spread
    col = ramp(nt, mix.outputs['Result'], [(0.3, (b0, b0, b0 * 0.98, 1)), (0.72, (b1, b1, b1 * 0.97, 1))])
    nt.links.new(col.outputs['Color'], bsdf.inputs['Base Color'])
    patch = noise(nt, 0.6 * scale, 3, 0.5, co)
    lo, hi = rough
    if wet:
        lo -= wet
    rr = ramp(nt, patch.outputs['Fac'], [(0.42, (lo, lo, lo, 1)), (0.62, (hi, hi, hi, 1))])
    nt.links.new(rr.outputs['Color'], bsdf.inputs['Roughness'])
    pores = noise(nt, 60 * scale, 4, 0.8, co)
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.12
    bump.inputs['Distance'].default_value = 0.002
    nt.links.new(pores.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def paint(name, color, rough=0.55, wear=0.45, wear_scale=7.0):
    """Floor or wall paint, scuffed: a noise mask lets the concrete show
    through where tyres have worn it."""
    m, nt, bsdf = node_mat(name)
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Roughness'].default_value = rough
    if wear:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        n = noise(nt, wear_scale, 8, 0.75, tc.outputs['Object'])
        r = ramp(nt, n.outputs['Fac'], [(wear - 0.06, (0, 0, 0, 1)), (wear + 0.04, (1, 1, 1, 1))])
        nt.links.new(r.outputs['Color'], bsdf.inputs['Alpha'])
        m.blend_method = 'HASHED' if hasattr(m, 'blend_method') else None
    return m


def emitter(name, color, strength):
    m, nt, bsdf = node_mat(name)
    bsdf.inputs['Base Color'].default_value = (0.02, 0.02, 0.02, 1)
    bsdf.inputs['Emission Color'].default_value = color
    bsdf.inputs['Emission Strength'].default_value = strength
    return m


# -------------------------------------------------------------- geometry ----

def box(name, size, loc, mat, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = bevel
        b.segments = 3
        b.limit_method = 'ANGLE'
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = bool(bevel)
    return o


def plane(name, size, loc, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = (size[0], size[1], 1)
    bpy.ops.object.transform_apply(scale=True)
    o.data.materials.append(mat)
    return o


def text(name, body, loc, size, mat, rot=(math.pi / 2, 0, 0), font=None):
    bpy.ops.object.text_add(location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.body = body
    o.data.size = size
    o.data.align_x = 'CENTER'
    o.data.align_y = 'CENTER'
    o.data.extrude = 0.0
    if font:
        o.data.font = font
    o.data.materials.append(mat)
    return o


def build_garage(font_path=None):
    font = bpy.data.fonts.load(font_path) if font_path else None

    floor_m = concrete('Floor', base=0.075, spread=0.03, rough=(0.32, 0.78), scale=1.0, wet=0.06)
    wall_m = concrete('Wall', base=0.16, spread=0.05, rough=(0.75, 0.95), scale=1.4)
    pillar_m = concrete('Pillar', base=0.2, spread=0.05, rough=(0.7, 0.92), scale=2.0)
    ceil_m = concrete('Ceiling', base=0.05, spread=0.02, rough=(0.85, 0.95), scale=1.0)
    line_m = paint('Line', (0.72, 0.71, 0.66, 1), rough=0.5, wear=0.36)
    yellow_m = paint('Kerb yellow', (0.86, 0.52, 0.06, 1), rough=0.45, wear=0.3, wear_scale=5)
    band_m = paint('Wall band', (0.026, 0.03, 0.036, 1), rough=0.6, wear=0.18, wear_scale=3)
    numeral_m = paint('Numeral', (0.78, 0.77, 0.72, 1), rough=0.6, wear=0.4, wear_scale=12)
    led_m = emitter('Strip light', (1.0, 0.93, 0.84, 1), 42.0)
    housing_m, _, hb = node_mat('Housing')
    hb.inputs['Base Color'].default_value = (0.03, 0.03, 0.03, 1)
    hb.inputs['Metallic'].default_value = 0.8
    hb.inputs['Roughness'].default_value = 0.4

    plane('Floor', (60, 40), (0, -8, 0), floor_m)
    plane('Ceiling', (60, 40), (0, -8, CEIL), ceil_m, rot=(math.pi, 0, 0))
    box('Back wall', (60, 0.3, CEIL), (0, WALL_Y + 0.15, CEIL / 2), wall_m)
    box('Far wall', (60, 0.3, CEIL), (0, -14.5, CEIL / 2), wall_m)
    for x in (-26, 26):
        box('End wall', (0.3, 40, CEIL), (x, -6, CEIL / 2), wall_m)
    # a dark painted dado along the back wall, with the bay numbers above it
    box('Wall band', (60, 0.01, 1.05), (0, WALL_Y - 0.004, 0.525 + 0.12), band_m)
    box('Wall kerb', (60, 0.02, 0.12), (0, WALL_Y - 0.01, 0.06), yellow_m)

    for i, n in enumerate(range(11, 18)):
        x = (i - 3) * BAY_W
        text(f'Bay {n}', str(n), (x, WALL_Y - 0.012, 1.95), 0.78, numeral_m, font=font)
        # bay lines, wheel stop
        for side in (-1, 1):
            if side == 1 and i != 6:
                continue
            lx = x + side * BAY_W / 2
            plane(f'Line {n}{side}', (LINE_W, BAY_D), (lx, WALL_Y - BAY_D / 2, 0.002), line_m)
        box(f'Wheel stop {n}', (1.7, 0.16, 0.11), (x, WALL_Y - 0.55, 0.055), pillar_m, bevel=0.025)
        plane(f'Stop paint {n}', (1.72, 0.17), (x, WALL_Y - 0.55, 0.112), yellow_m)
    # the line across the mouth of the bays, and the aisle's centre arrows
    plane('Bay mouth', (60, LINE_W), (0, WALL_Y - BAY_D, 0.002), line_m)

    # pillars between every other bay, standing at the bay mouths too
    for x, y in ((-BAY_W * 2.5, WALL_Y - 0.35), (BAY_W * 1.5, WALL_Y - 0.35), (BAY_W * 4.5, WALL_Y - 0.35),
                 (-BAY_W * 2.5, WALL_Y - BAY_D - 0.55), (BAY_W * 4.5, WALL_Y - BAY_D - 0.55)):
        if True:
            box('Pillar', (0.55, 0.55, CEIL), (x, y, CEIL / 2), pillar_m, bevel=0.02)
            box('Pillar band', (0.57, 0.57, 0.9), (x, y, 0.45), yellow_m, bevel=0.02)

    # concrete beams across the ceiling, which give the light rows a rhythm
    for y in (WALL_Y - 0.4, WALL_Y - BAY_D - 0.55, WALL_Y - BAY_D - 7.5):
        box('Beam', (60, 0.5, 0.55), (0, y, CEIL - 0.275), pillar_m)

    # strip lights: a row over the bays, two rows down the aisle
    rows = [(WALL_Y - 2.6, [x * BAY_W for x in range(-3, 4)]),
            (WALL_Y - BAY_D - 2.3, [x * 3.2 - 0.4 for x in range(-5, 6)]),
            (WALL_Y - BAY_D - 5.2, [x * 3.2 + 1.2 for x in range(-5, 6)])]
    for y, xs in rows:
        for x in xs:
            box('Light housing', (1.5, 0.16, 0.06), (x, y, CEIL - 0.08), housing_m)
            box('Light', (1.42, 0.09, 0.012), (x, y, CEIL - 0.115), led_m)
    return font


# ------------------------------------------------------------------- car ----

class Car:
    def __init__(self, path):
        bpy.ops.import_scene.gltf(filepath=path)
        body = bpy.data.objects['BodyUnderside']
        meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and (o == body or body in self.parents(o))]
        lowest = min((o.matrix_world @ v.co).z for o in meshes for v in o.data.vertices)
        self.rig = bpy.data.objects.new('Car rig', None)
        bpy.context.scene.collection.objects.link(self.rig)
        body.parent = self.rig
        body.location.z -= lowest
        self.rear_y = max((o.matrix_world @ v.co).y for o in meshes for v in o.data.vertices)
        self.wheelbase = abs(bpy.data.objects['WheelFrontL'].matrix_world.translation.y
                             - bpy.data.objects['WheelRearL'].matrix_world.translation.y)
        tire = bpy.data.objects['WheelFrontL'].children
        zs = [(o.matrix_world @ v.co).z for o in tire for v in o.data.vertices]
        self.radius = (max(zs) - min(zs)) / 2
        self.wheels = {n: bpy.data.objects['Wheel' + n] for n in ('FrontL', 'FrontR', 'RearL', 'RearR')}
        for w in self.wheels.values():
            w.rotation_mode = 'XYZ'
        self.pads = [bpy.data.objects[f'Wheel{n}BrakePad'] for n in self.wheels]
        self.tune_materials()

    @staticmethod
    def parents(o):
        out = []
        while o.parent:
            o = o.parent
            out.append(o)
        return out

    def tune_materials(self):
        mats = bpy.data.materials
        for name in ('Paint 1 Carmine', 'Paint 2 Carmine'):
            if name in mats:
                b = mats[name].node_tree.nodes.get('Principled BSDF')
                if b:
                    b.inputs['Coat Weight'].default_value = 1.0
                    b.inputs['Coat Roughness'].default_value = 0.03
        self.lamps = {}
        for name, col in (('Brakelight', (1.0, 0.04, 0.02, 1)), ('Headlight', (1.0, 0.97, 0.92, 1)),
                          ('Signallight', (1.0, 0.45, 0.05, 1))):
            if name in mats:
                b = mats[name].node_tree.nodes.get('Principled BSDF')
                if b:
                    b.inputs['Emission Color'].default_value = col
                    self.lamps[name] = b.inputs['Emission Strength']

    def pose(self, t):
        """Pose the car for scroll progress t in [0, 1]."""
        drive = drive_curve(t)
        parked = Vector((0.0, WALL_Y - PARK_GAP - self.rear_y, 0))
        start = Vector((4.9, parked.y - 5.9, 0))
        p = [start, start + Vector((-2.9, 0, 0)), parked + Vector((0, -3.3, 0)), parked]
        pos = bezier(p, drive)
        e = 1e-3
        ahead = bezier(p, min(1.0, drive + e))
        behind = bezier(p, max(0.0, drive - e))
        v = ahead - behind
        if v.length < 1e-9:
            v = p[3] - p[2]
        fwd = -v.normalized()                         # reversing: the nose points back along the path
        yaw = math.atan2(fwd.x, -fwd.y)
        self.rig.location = pos
        self.rig.rotation_euler = (0, 0, yaw)

        # steering from the path's curvature, front wheels only
        def heading(d):
            a, b = bezier(p, min(1.0, d + e)), bezier(p, max(0.0, d - e))
            f = -(a - b).normalized()
            return math.atan2(f.x, -f.y), (a - b).length
        h1, ds = heading(min(1.0, drive + 0.01))
        h0, _ = heading(max(0.0, drive - 0.01))
        span = (bezier(p, min(1.0, drive + 0.01)) - bezier(p, max(0.0, drive - 0.01))).length
        steer = 0.0
        if span > 1e-5:
            dh = (h1 - h0 + math.pi) % (2 * math.pi) - math.pi
            steer = math.atan(self.wheelbase * dh / -span)
        steer = max(-0.6, min(0.6, steer)) * smooth(0.0, 0.08, drive) * (1 - smooth(0.9, 1.0, drive))

        # distance rolled so far, for the wheel spin
        n = 60
        dist = sum((bezier(p, drive * (i + 1) / n) - bezier(p, drive * i / n)).length for i in range(n))
        spin = dist / self.radius
        for name, w in self.wheels.items():
            w.rotation_euler = (spin, 0, steer if name.startswith('Front') else 0)
        for pad in self.pads:
            pad.rotation_mode = 'XYZ'
            pad.rotation_euler = (-spin, 0, 0)

        gap = (WALL_Y - (pos.y + self.rear_y * math.cos(yaw))) if drive > 0 else None
        moving = 0 < drive < 1
        braking = smooth(0.62, 0.84, t)
        if 'Brakelight' in self.lamps:
            self.lamps['Brakelight'].default_value = 2.5 + 22 * braking + 4 * smooth(0.06, 0.12, t)
        if 'Headlight' in self.lamps:
            self.lamps['Headlight'].default_value = 6.0
        if 'Signallight' in self.lamps:
            self.lamps['Signallight'].default_value = 0.0
        return pos, yaw, gap, moving


# ----------------------------------------------------------------- shots ----

SHOTS = {
    # (scroll t, camera position, how far the aim drifts from the car to the
    #  bumper-and-wall gap, lens mm, shift_x, shift_y).  The camera always
    #  aims at the car; the lens shift keeps it clear of the page's copy.
    'wide': [
        (0.00, (10.6, -11.6, 1.0), 0.0, 40, -0.2, 0.04),
        (0.34, (11.2, -10.4, 1.45), 0.0, 36, -0.16, 0.04),
        (0.62, (7.0, -2.5, 1.6), 0.4, 33, -0.16, 0.03),
        (1.00, (8.2, 0.9, 1.8), 1.0, 32, -0.24, 0.05),
    ],
    'tall': [
        (0.00, (9.6, -11.4, 1.1), 0.0, 30, 0.0, 0.14),
        (0.34, (9.6, -9.6, 1.4), 0.0, 30, 0.0, 0.14),
        (0.62, (7.0, -3.2, 1.7), 0.4, 29, 0.0, 0.13),
        (1.00, (6.0, -3.4, 2.1), 1.0, 30, 0.0, 0.12),
    ],
}


def camera_at(shot, t, car_pos):
    keys = SHOTS[shot]
    for i in range(len(keys) - 1):
        a, b = keys[i], keys[i + 1]
        if t <= b[0] or i == len(keys) - 2:
            k = ease_in_out(min(1.0, max(0.0, (t - a[0]) / (b[0] - a[0]))))
            mix = lambda x, y: x + (y - x) * k
            pos = tuple(mix(a[1][j], b[1][j]) for j in range(3))
            drift = mix(a[2], b[2])
            look = (car_pos.x * (1 - 0.35 * drift), car_pos.y + 1.4 * drift, 0.55 - 0.15 * drift)
            return pos, look, mix(a[3], b[3]), mix(a[4], b[4]), mix(a[5], b[5])
    raise ValueError(t)


def setup_render(args):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = args.samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    sc.cycles.max_bounces = 6
    sc.cycles.diffuse_bounces = 3
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 6
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.cycles.blur_glossy = 1.0
    sc.render.film_transparent = False
    sc.render.use_persistent_data = True
    w, h = {'wide': (1600, 900), 'tall': (900, 1600)}[args.shot]
    sc.render.resolution_x = int(w * args.scale)
    sc.render.resolution_y = int(h * args.scale)
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_depth = '8'
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.view_settings.exposure = args.exposure

    world = bpy.data.worlds.new('World')
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes['Background']
    env = nt.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(os.path.join(ROOT, 'assets', '3d', 'env-warehouse.exr'))
    mapping = nt.nodes.new('ShaderNodeMapping')
    mapping.inputs['Rotation'].default_value[2] = 2.2
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nt.links.new(tc.outputs['Generated'], mapping.inputs['Vector'])
    nt.links.new(mapping.outputs['Vector'], env.inputs['Vector'])
    nt.links.new(env.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 0.35
    # the HDRI lights the scene but is never seen: past the garage's walls is dark
    dark = nt.nodes.new('ShaderNodeBackground')
    dark.inputs['Color'].default_value = (0.004, 0.0045, 0.005, 1)
    lp = nt.nodes.new('ShaderNodeLightPath')
    mix = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs['Fac'])
    nt.links.new(bg.outputs['Background'], mix.inputs[1])
    nt.links.new(dark.outputs['Background'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], nt.nodes['World Output'].inputs['Surface'])

    # a soft light over bay 14 and a cool rim from behind, so the paint reads
    # red rather than maroon once the car is under the low ceiling
    def area(name, loc, rot, size, watts, kelvin_rgb):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.shape = 'RECTANGLE'
        ld.size, ld.size_y = size
        ld.energy = watts
        ld.color = kelvin_rgb
        ob = bpy.data.objects.new(name, ld)
        ob.location = loc
        ob.rotation_euler = rot
        ob.visible_camera = False
        sc.collection.objects.link(ob)
    area('Bay light', (0.0, WALL_Y - 2.4, CEIL - 0.06), (0, 0, 0), (2.4, 0.5), 300, (1.0, 0.89, 0.78))
    area('Rim light', (-3.6, WALL_Y - 0.9, 2.5), (math.radians(62), 0, math.radians(-118)), (1.6, 0.6), 150, (0.78, 0.86, 1.0))

    cam_data = bpy.data.cameras.new('Camera')
    cam_data.sensor_width = 36
    cam_data.sensor_fit = 'HORIZONTAL'
    cam = bpy.data.objects.new('Camera', cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def aim(cam, pos, look, lens, sx, sy):
    cam.location = pos
    d = Vector(look) - Vector(pos)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    cam.data.shift_x = sx
    cam.data.shift_y = sy


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument('--shot', choices=SHOTS, default='wide')
    ap.add_argument('--frames', type=int, default=96)
    ap.add_argument('--first', type=int, default=0)
    ap.add_argument('--last', type=int, default=None)
    ap.add_argument('--only', type=float, nargs='*')
    ap.add_argument('--samples', type=int, default=48)
    ap.add_argument('--scale', type=float, default=1.0)
    ap.add_argument('--exposure', type=float, default=0.0)
    ap.add_argument('--out', required=True)
    ap.add_argument('--car', required=True, help='CarConcept.glb without meshopt compression (see header)')
    ap.add_argument('--font', help='a static TTF for the painted bay numbers')
    args = ap.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_garage(args.font)
    car = Car(args.car)
    cam = setup_render(args)
    os.makedirs(args.out, exist_ok=True)

    if args.only:
        jobs = [(f'check-{t:.2f}', t) for t in args.only]
    else:
        last = args.frames - 1 if args.last is None else args.last
        jobs = [(f'{i:03d}', i / (args.frames - 1)) for i in range(args.first, last + 1)]
    log = open(os.path.join(args.out, 'readout.tsv'), 'a')
    for name, t in jobs:
        pos, yaw, gap, moving = car.pose(t)
        aim(cam, *camera_at(args.shot, t, pos))
        bpy.context.scene.render.filepath = os.path.join(args.out, name + '.png')
        bpy.ops.render.render(write_still=True)
        log.write(f'{name}\t{t:.4f}\t{"" if gap is None else f"{gap:.3f}"}\n')
        log.flush()
        print('rendered', name, t, gap, flush=True)


if __name__ == '__main__':
    main()
