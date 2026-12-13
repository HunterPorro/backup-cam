"""Turns the PNG frames from tools/render_garage.py into the WebP frames the
landing page plays (assets/garage/), plus frames.json with the frame count and
the bumper-to-wall distance each frame was rendered at, for the sensor readout.

    python3 tools/pack_frames.py /tmp/wide /tmp/tall

The tall set is optional; without it, phones fall back to the wide frames.
"""
import json
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def pack(src, shape, quality):
    out = os.path.join(ROOT, 'assets', 'garage', shape)
    os.makedirs(out, exist_ok=True)
    names = sorted(n for n in os.listdir(src) if n.endswith('.png') and n[:3].isdigit())
    total = 0
    for n in names:
        dst = os.path.join(out, n.replace('.png', '.webp'))
        Image.open(os.path.join(src, n)).convert('RGB').save(dst, 'WEBP', quality=quality, method=6)
        total += os.path.getsize(dst)
    print(f'{shape}: {len(names)} frames, {total / 1e6:.1f} MB')
    return len(names)


def main():
    wide, tall = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else None)
    count = pack(wide, 'wide', 82)
    sets = ['wide']
    if tall:
        assert pack(tall, 'tall', 82) == count, 'wide and tall need the same number of frames'
        sets.append('tall')
    gaps = {}
    for line in open(os.path.join(wide, 'readout.tsv')):
        name, _, gap = line.rstrip('\n').split('\t')
        if name[:3].isdigit():
            gaps[int(name)] = round(float(gap), 3) if gap else None
    meta = {'count': count, 'sets': sets, 'gaps': [gaps.get(i) for i in range(count)]}
    with open(os.path.join(ROOT, 'assets', 'garage', 'frames.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))


if __name__ == '__main__':
    main()
