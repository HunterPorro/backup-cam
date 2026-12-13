"""Renders the demo's simulated camera feed: what the Camera phone on the back
of the car sees while reversing across the aisle towards a car parked nose-out
in bay 14.  Same garage as the landing page (tools/render_garage.py).

Each frame is one distance from the lens to the parked car's front bumper, so
src/demo/scene.js can show the frame that matches its scripted distance.  The
parked car's outline in each frame goes into rearcam.json, and the demo feeds
it through the same scoring as a real detection.

    .bvenv/bin/python tools/render_rearcam.py --car CarConcept-plain.glb \\
        --font archivo-bold-wide.ttf --out /tmp/rear
    python3 tools/pack_rearcam.py /tmp/rear
"""

import argparse
import json
import math
import os
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import render_garage as G  # noqa: E402

NEAR, FAR = 0.45, 6.2


def distances(n):
    # closer frames are where the picture changes fastest, so space them by 1/d
    a, b = 1 / FAR, 1 / NEAR
    return [1 / (a + (b - a) * i / (n - 1)) for i in range(n)]


def import_parked(path):
    before = set(bpy.data.objects)
    mats_before = set(bpy.data.materials)
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.data.objects if o not in before]
    for m in set(bpy.data.materials) - mats_before:
        m.name = 'Parked ' + m.name
        b = m.node_tree.nodes.get('Principled BSDF') if m.node_tree else None
        if not b:
            continue
        if 'Paint' in m.name:
            # a pearl-white second car, so the two don't read as one
            b.inputs['Base Color'].default_value = (0.62, 0.63, 0.64, 1)
            for link in list(m.node_tree.links):
                if link.to_socket == b.inputs['Base Color']:
                    m.node_tree.links.remove(link)
            b.inputs['Coat Weight'].default_value = 1.0
            b.inputs['Coat Roughness'].default_value = 0.04
        if any(k in m.name for k in ('Headlight', 'Brakelight', 'Signallight')):
            b.inputs['Emission Strength'].default_value = 0.0
    for o in objs:
        o.name = 'Parked ' + o.name
    body = next(o for o in objs if o.name == 'Parked BodyUnderside')
    meshes = [o for o in objs if o.type == 'MESH']
    lowest = min((o.matrix_world @ v.co).z for o in meshes for v in o.data.vertices)
    rear = max((o.matrix_world @ v.co).y for o in meshes for v in o.data.vertices)
    front = min((o.matrix_world @ v.co).y for o in meshes for v in o.data.vertices)
    shift = G.WALL_Y - G.PARK_GAP - rear
    body.location.z -= lowest
    body.location.y += shift
    bpy.context.view_layer.update()
    return meshes, front + shift


def outline(cam, meshes):
    sc = bpy.context.scene
    xs, ys = [], []
    for o in meshes:
        mw = o.matrix_world
        for v in list(o.data.vertices)[::7]:
            p = world_to_camera_view(sc, cam, mw @ v.co)
            if p.z > 0.05 and -0.2 < p.x < 1.2 and -0.2 < p.y < 1.2:
                xs.append(p.x)
                ys.append(p.y)
    if not xs:
        return None
    x0, x1 = max(0.0, min(xs)), min(1.0, max(xs))
    y0, y1 = max(0.0, min(ys)), min(1.0, max(ys))
    # image coordinates: y from the top
    return [round(x0, 4), round(1 - y1, 4), round(x1 - x0, 4), round(y1 - y0, 4)]


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument('--frames', type=int, default=40)
    ap.add_argument('--samples', type=int, default=24)
    ap.add_argument('--width', type=int, default=960)
    ap.add_argument('--only', type=float, nargs='*', help='distances in metres, for checking a look')
    ap.add_argument('--car', required=True)
    ap.add_argument('--font')
    ap.add_argument('--out', required=True)
    args = ap.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    G.build_garage(args.font)
    parked_meshes, parked_front = import_parked(args.car)
    car = G.Car(args.car)
    setup = argparse.Namespace(shot='wide', samples=args.samples, scale=1.0, exposure=0.35)
    cam = G.setup_render(setup)
    sc = bpy.context.scene
    sc.render.resolution_x = args.width
    sc.render.resolution_y = args.width * 9 // 16
    cam.data.lens = 12.5               # about 110 degrees across, like a backup camera
    os.makedirs(args.out, exist_ok=True)

    jobs = args.only or distances(args.frames)
    meta = []
    for i, d in enumerate(jobs):
        # our car reverses straight back (+y) towards the parked car's nose
        lens_y = parked_front - d
        sway = 0.08 * math.sin(d * 1.3)
        car.rig.location = (sway, lens_y - car.rear_y - 0.03, 0)
        car.rig.rotation_euler = (0, 0, 0.015 * math.sin(d))
        for w in car.wheels.values():
            w.rotation_euler = (-(FAR - d) / car.radius, 0, 0)
        if 'Brakelight' in car.lamps:
            car.lamps['Brakelight'].default_value = 3.0 + 18 * (1 - min(1, (d - NEAR) / 0.4))
        cam.location = (sway, lens_y, 0.86)
        cam.rotation_euler = (math.radians(90 - 17), 0, 0)
        bpy.context.view_layer.update()
        name = f'check-{d:.2f}' if args.only else f'{i:03d}'
        sc.render.filepath = os.path.join(args.out, name + '.png')
        bpy.ops.render.render(write_still=True)
        meta.append({'d': round(d, 3), 'box': outline(cam, parked_meshes)})
        print('rendered', name, d, meta[-1]['box'], flush=True)
    with open(os.path.join(args.out, 'rearcam.json'), 'w') as f:
        json.dump(meta, f)


if __name__ == '__main__':
    main()
