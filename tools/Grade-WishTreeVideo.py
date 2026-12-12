"""Color-grade the tree in the fixed-camera video frames and tier poses."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import shutil

import cv2
import numpy as np


LUMA = (0.2126, 0.7152, 0.0722)
TONE_INPUT = (0, .055, .15, .28, .42, .55, .69, .82, 1)
TONE_OUTPUT = (0, .041, .108, .211, .349, .492, .66, .816, 1)


def smooth(low, high, value):
    weight = np.clip((value - low) / (high - low), 0, 1)
    return weight * weight * (3 - 2 * weight)


def read_rgb(path):
    image = cv2.imread(str(path))
    if image is None:
        raise ValueError(f'Cannot read {path}')
    return cv2.cvtColor(image, cv2.COLOR_BGR2RGB)


def make_grader(background):
    height, width = background.shape[:2]
    x = (np.arange(width, dtype=np.float32)[None, :] + .5) / width
    y = (np.arange(height, dtype=np.float32)[:, None] + .5) / height
    # Leave room for the lateral movement of the tiers during the dance.
    half_width = np.interp(y.ravel(), (.18, .24, .38, .52, .66, .73, .78, .81),
                           (.13, .16, .225, .315, .405, .49, .43, .22)).astype(np.float32)[:, None]
    body = smooth(.153, .202, y) * (1 - smooth(.783, .811, y))
    body = body * (1 - smooth(half_width - .04, half_width + .035, np.abs(x - .5)))
    ground = smooth(.671, .748, y)
    background = background.astype(np.float32) / 255
    tone = np.interp(np.linspace(0, 1, 4096), TONE_INPUT, TONE_OUTPUT).astype(np.float32)

    def grade(image):
        if image.shape != background.shape:
            raise ValueError('The backdrop and film frames must share the same size.')
        rgb = image.astype(np.float32) / 255
        luma = rgb[:, :, 0] * LUMA[0] + rgb[:, :, 1] * LUMA[1] + rgb[:, :, 2] * LUMA[2]
        peak = np.max(rgb, axis=2)
        delta = np.max(np.abs(rgb - background), axis=2)
        # Below the lowest tiers, ignore modest differences from dancing shadows and snow lights.
        foreground = smooth(.024 + ground * .115, .092 + ground * .119, delta)
        highlights = smooth(.69, .92, luma)
        golden_glow = smooth(.86, .995, peak) * smooth(.48, .82, luma)
        strength = body * foreground * (1 - np.maximum(highlights, golden_glow))
        value = tone[np.round(luma * (len(tone) - 1)).astype(np.int32)]
        chroma = rgb - luma[:, :, None]
        target = value[:, :, None] + 1.13 * chroma
        result = rgb + (np.clip(target, 0, 1) - rgb) * strength[:, :, None]
        return np.round(result * 255).astype(np.uint8)

    return grade


def grade_frames(source, output, background, preview):
    if source.resolve() == output.resolve():
        raise ValueError('Use a separate directory for the graded frames.')
    grade = make_grader(read_rgb(background))
    clips = ('calm', 'dance', 'poses')
    jobs = []
    for clip in clips:
        (output / clip).mkdir(exist_ok=True, parents=True)
        for path in sorted((source / clip).glob('*.png')):
            if not preview or path.name in {'0000.png', '0065.png', '5-4.png'}:
                jobs.append((clip, path))

    def write(job):
        clip, path = job
        result = cv2.cvtColor(grade(read_rgb(path)), cv2.COLOR_RGB2BGR)
        if not cv2.imwrite(str(output / clip / path.name), result, [cv2.IMWRITE_PNG_COMPRESSION, 2]):
            raise OSError(f'Cannot write {clip}/{path.name}')

    cv2.setNumThreads(1)
    with ThreadPoolExecutor(max_workers=4) as executor:
        for _ in executor.map(write, jobs):
            pass
    shutil.copyfile(source / 'poses' / 'layout.json', output / 'poses' / 'layout.json')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--background', type=Path,
                        default=Path(__file__).parent / 'assets' / 'wish-tree-grade-background.png')
    parser.add_argument('--preview', action='store_true', help='Grade only a few frames for visual review.')
    args = parser.parse_args()
    grade_frames(args.source, args.output, args.background, args.preview)
