"""Merge a newly rendered lower region into the existing fixed-camera frames."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import shutil

from PIL import Image


def combine_frames(base, lower, output, fade_top, fade_bottom, clips):
    if output.resolve() in (base.resolve(), lower.resolve()):
        raise ValueError('Use a separate directory for the combined frames.')
    layout_path = base / 'poses' / 'layout.json'
    layout = json.loads(layout_path.read_text(encoding='utf-8'))
    if 'poses' in clips:
        rendered = json.loads((lower / 'poses' / 'layout.json').read_text(encoding='utf-8'))
        if any(layout[key] != rendered[key] for key in ('width', 'height', 'tiers', 'steps')):
            raise ValueError('The snow render must preserve the frame and tier geometry.')
    width, height = layout['width'], layout['height']
    with Image.open(lower / 'calm' / '0000.png') as first:
        region_top = height - first.height
        region_size = first.size
    if region_size[0] != width or not 0 <= region_top <= fade_top < fade_bottom <= height:
        raise ValueError('The blend must fit within the full-width lower render.')

    weights = [max(0, min(1, (row - fade_top) / (fade_bottom - fade_top)))
               for row in range(region_top, height)]
    mask = Image.new('L', (1, region_size[1]))
    mask.putdata([round(255 * t ** 2 * (3 - 2 * t)) for t in weights])
    mask = mask.resize(region_size)

    jobs = []
    for clip in dict.fromkeys(clips):
        originals = {path.name for path in (base / clip).glob('*.png')}
        if clip == 'poses':
            expected = {f'{sector}-{step}.png' for sector in range(1, len(layout['tiers']) + 1)
                        for step in range(1, layout['steps'] + 1)}
        else:
            expected = {path.name for path in (lower / clip).glob('*.png')}
        if not originals or originals != expected:
            raise ValueError(f'The source and lower render differ for {clip}.')
        (output / clip).mkdir(parents=True, exist_ok=True)
        jobs.extend((clip, name) for name in sorted(originals))

    def combine(job):
        clip, name = job
        original = base / clip / name
        region = lower / clip / name
        destination = output / clip / name
        outside = clip == 'poses' and layout['tiers'][int(Path(name).stem.split('-')[0]) - 1][3] <= fade_top
        if outside:
            shutil.copyfile(original, destination)
            return
        with Image.open(original) as full, Image.open(region) as patch:
            if full.size != (width, height) or patch.size != region_size:
                raise ValueError(f'Frame dimensions do not match for {clip}/{name}.')
            full.paste(patch, (0, region_top), mask)
            full.save(destination, compress_level=2)

    with ThreadPoolExecutor(max_workers=4) as executor:
        for _ in executor.map(combine, jobs):
            pass
    if 'poses' in clips:
        shutil.copyfile(layout_path, output / 'poses' / 'layout.json')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    parser.add_argument('lower', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--fade-top', type=int, default=1278)
    parser.add_argument('--fade-bottom', type=int, default=1340)
    parser.add_argument('--clips', nargs='+', choices=('calm', 'dance', 'poses'),
                        default=('calm', 'dance', 'poses'))
    args = parser.parse_args()
    combine_frames(args.base, args.lower, args.output, args.fade_top, args.fade_bottom, args.clips)
