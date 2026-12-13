"""Turns the PNG frames from tools/render_rearcam.py into the demo camera's
WebP frames (assets/demo/rear/) and rear.json, which holds each frame's
distance and the parked car's outline in it.

    python3 tools/pack_rearcam.py /tmp/rear
"""
import json
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    src = sys.argv[1]
    out = os.path.join(ROOT, 'assets', 'demo', 'rear')
    os.makedirs(out, exist_ok=True)
    meta = json.load(open(os.path.join(src, 'rearcam.json')))
    total = 0
    for i in range(len(meta)):
        dst = os.path.join(out, f'{i:03d}.webp')
        Image.open(os.path.join(src, f'{i:03d}.png')).convert('RGB').save(dst, 'WEBP', quality=70, method=6)
        total += os.path.getsize(dst)
    with open(os.path.join(ROOT, 'assets', 'demo', 'rear.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print(f'{len(meta)} frames, {total / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
