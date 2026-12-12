"""Extract the snow artwork from the tree PDF for the fixed-camera Blender floor."""

import argparse
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image
import pymupdf


def extract_snow(pdf_path, output):
    with pymupdf.open(pdf_path) as document:
        page = document[0]
        image_id = max(page.get_images(), key=lambda image: image[2] * image[3])[0]
        embedded = document.extract_image(image_id)
        art = Image.open(BytesIO(embedded['image'])).convert('RGB')
        image_rect = page.get_image_rects(image_id)[0]
        x_scale = art.width / image_rect.width
        y_scale = art.height / image_rect.height
        left = round((page.rect.x0 - image_rect.x0) * x_scale)
        right = round((page.rect.x1 - image_rect.x0) * x_scale)
        bottom = round((page.rect.y1 - image_rect.y0) * y_scale)
    if art.size != (4430, 2986):
        raise ValueError('The snow horizon and the ring mask are calibrated for ёлка.pdf.')

    top = 1947
    snow = art.crop((left, top, right, bottom))
    # The PDF contains gold rings and a trunk baked into the artwork. Where they
    # cover the far snow, sample the same photograph beside the visible crop.
    x0, x1 = 1764, 2610
    y0, y1 = 1976, 2125
    repair = art.crop((956, 2085, 1802, 2234))
    xs = np.arange(x0, x1)
    ys = np.arange(y0, y1)
    side = np.clip(np.minimum(xs - x0, x1 - 1 - xs) / 42, 0, 1)
    end = np.clip((y1 - 1 - ys) / 29, 0, 1)
    blend = end[:, None] * side[None, :]
    mask = Image.fromarray(np.round(255 * blend ** 2 * (3 - 2 * blend)).astype(np.uint8))
    snow.paste(repair, (x0 - left, y0 - top), mask)

    # Trace the snow against the graphite backdrop. The middle of this contour
    # continues behind the original tree trunk.
    horizon = [(1615, 2029), (1680, 2021), (1740, 2017), (1800, 2007), (1870, 2005),
               (1945, 1997), (2000, 1993), (2070, 1992), (2170, 1990), (2295, 1996),
               (2350, 1995), (2430, 1993), (2500, 1989), (2580, 1989), (2650, 1992),
               (2715, 1999), (2750, 2003)]
    columns, rows = zip(*horizon)
    edge = np.interp(np.arange(left, right), columns, rows)
    distance = np.arange(top, bottom)[:, None] - edge[None, :]
    alpha = np.round(255 * np.clip((distance - .5) / 2.8, 0, 1)).astype(np.uint8)
    snow.putalpha(Image.fromarray(alpha))
    output.parent.mkdir(parents=True, exist_ok=True)
    snow.save(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    extract_snow(args.pdf, args.output)
