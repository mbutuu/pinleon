#!/usr/bin/env python3
"""Builds docs/demo.gif from test-evidence/demo-frames (see record-demo.mjs). Needs Pillow."""
import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

src = Path(sys.argv[1] if len(sys.argv) > 1 else 'test-evidence/demo-frames')
out = Path(sys.argv[2] if len(sys.argv) > 2 else 'docs/demo.gif')
frames = json.loads((src / 'frames.json').read_text())
SCALE = 0.8
BAR = 44

def font(size):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf']:
        if Path(f).exists():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()

F = font(18)

def cursor(d, x, y):
    pts = [(0, 0), (0, 17), (4.5, 13), (7.5, 20), (10, 19), (7, 12), (13, 12)]
    d.polygon([(x + px, y + py) for px, py in pts], fill='white', outline='black')

images, durations = [], []
for fr in frames:
    im = Image.open(fr['file']).convert('RGB')
    d = ImageDraw.Draw(im)
    cursor(d, *fr['cursor'])
    w, h = im.size
    canvas = Image.new('RGB', (w, h + BAR), '#1f2328')
    canvas.paste(im, (0, 0))
    d = ImageDraw.Draw(canvas)
    tw = d.textlength(fr['caption'], font=F)
    d.text(((w - tw) / 2, h + 11), fr['caption'], font=F, fill='white')
    canvas = canvas.resize((int(w * SCALE), int((h + BAR) * SCALE)), Image.LANCZOS)
    images.append(canvas.quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE))
    durations.append(fr['ms'])

images[0].save(out, save_all=True, append_images=images[1:], duration=durations, loop=0, optimize=True, disposal=1)
print(out, f'{out.stat().st_size // 1024} KB', len(images), 'frames', sum(durations) / 1000, 's')
