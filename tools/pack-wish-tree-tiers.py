"""Pack the fixed-camera Blender tier poses into cropped WebP strips."""

import argparse
import json
from pathlib import Path

from PIL import Image


def pack_poses(source, output):
    layout = json.loads((source / 'layout.json').read_text())
    output.mkdir(parents=True, exist_ok=True)
    for sector, bounds in enumerate(layout['tiers'], 1):
        x0, y0, x1, y1 = bounds
        width, height = x1 - x0, y1 - y0
        feather = 14
        mask = Image.new('L', (width, height))
        mask.putdata([
            min(255, round(255 * min(x, width - x - 1, y, height - y - 1) / feather))
            for y in range(height) for x in range(width)
        ])
        strip = Image.new('RGBA', (width, height * layout['steps']))
        for step in range(1, layout['steps'] + 1):
            with Image.open(source / f'{sector}-{step}.png') as frame:
                crop = frame.crop(bounds).convert('RGBA')
            crop.putalpha(mask)
            strip.paste(crop, (0, (step - 1) * height))
        strip.save(output / f'tree-tier-{sector}.webp', lossless=True, method=5)

    (output / 'tree-tiers.json').write_text(json.dumps(layout, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    pack_poses(args.source, args.output)
