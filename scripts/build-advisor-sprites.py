#!/usr/bin/env python3
"""
Build the Iznob Buddy sprite strips from the BonziBuddy frame set.

Source frames: spriters-resource asset 61851 (1253 PNGs, 200x160, cyan #00ffff bg).
Pass the extracted "Images" dir as argv[1]. Outputs green, chroma-keyed,
commonly-aligned horizontal strips + meta.json to the renderer public dir.

Pipeline per frame: chroma-key cyan -> transparent, THEN recolor saturated
(purple) pixels to green (key first so the cyan bg isn't recolored). All frames
are cropped to one shared bbox so the animations stay spatially aligned.
"""
import sys, os, json
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else 'Images'
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'app', 'renderer', 'public', 'iznob')

# 1-based frame labels (file NNNN.png). Tweak here to retune animations.
ANIMS = {
    'greet': {'frames': [2, 3, 4, 5, 6, 7, 8, 9, 10], 'fps': 12, 'loop': False},  # pop-out grow-in
    'idle':  {'frames': [8, 9, 10, 11, 12],            'fps': 5,  'loop': True},   # standing
    'talk':  {'frames': [14, 15, 16, 17, 18, 19, 20, 21, 22], 'fps': 8, 'loop': True},  # gesturing
    'point': {'frames': [139, 140, 141],               'fps': 8,  'loop': False},  # raise + present (tour)
    'wave':  {'frames': [29, 30, 31, 32, 33],          'fps': 10, 'loop': False},  # arms-spread celebrate
    'mouthflap': {'frames': [19, 20],                  'fps': 6,  'loop': True},   # closed/open (lip-flap; externally driven)
    'flourish': {'frames': [621, 622, 623, 624, 625, 626], 'fps': 10, 'loop': False},  # smoke-puff "ta-da" -> thumbs-up -> idle
    'ponder':   {'frames': [74, 75, 76, 77, 78, 79],        'fps': 6,  'loop': True},   # hands clasped at chest, attentive
}
GREEN_H = 95   # ~135 deg on PIL's 0-255 hue scale
KEY_TOL = 70   # chroma-key tolerance (sum of abs channel diffs to corner)
SAT_MIN = 60   # only recolor pixels at least this saturated

def load_keyed(path):
    im = Image.open(path).convert('RGBA')
    r0, g0, b0 = im.getpixel((0, 0))[:3]
    px = list(im.getdata())
    keyed = [(r, g, b, 0) if abs(r-r0)+abs(g-g0)+abs(b-b0) < KEY_TOL else (r, g, b, a) for (r, g, b, a) in px]
    im.putdata(keyed)
    return im

def recolor(im):
    r, g, b, a = im.split()
    H, S, V = Image.merge('RGB', (r, g, b)).convert('HSV').split()
    hp, sp = H.load(), S.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            if sp[x, y] > SAT_MIN:
                hp[x, y] = GREEN_H
    out = Image.merge('HSV', (H, S, V)).convert('RGB')
    out.putalpha(a)
    return out

# Load + process every referenced frame.
frames = {}
for cfg in ANIMS.values():
    for n in cfg['frames']:
        if n not in frames:
            frames[n] = recolor(load_keyed(f'{SRC}/{n:04d}.png'))

# Per-animation bbox: each strip is tight to its own frames (so idle stays
# compact while point/wave can extend an arm), bottom-aligned so feet match.
os.makedirs(OUT, exist_ok=True)
meta = {'anims': {}}
for name, cfg in ANIMS.items():
    seq = cfg['frames']
    boxes = [frames[n].getbbox() for n in seq if frames[n].getbbox()]
    L = min(b[0] for b in boxes); T = min(b[1] for b in boxes)
    R = max(b[2] for b in boxes); B = max(b[3] for b in boxes)
    fw, fh = R - L, B - T
    strip = Image.new('RGBA', (fw * len(seq), fh), (0, 0, 0, 0))
    for i, n in enumerate(seq):
        strip.paste(frames[n].crop((L, T, R, B)), (i * fw, 0))
    strip.save(os.path.join(OUT, f'{name}.png'))
    meta['anims'][name] = {'frames': len(seq), 'fps': cfg['fps'], 'loop': cfg['loop'],
                           'frameWidth': fw, 'frameHeight': fh}

# Static fallback (green idle frame, own bbox) at the existing path.
idle0 = frames[ANIMS['idle']['frames'][0]]
frames_bb = idle0.getbbox()
idle0.crop(frames_bb).save(os.path.join(OUT, '..', 'advisor.png'))
with open(os.path.join(OUT, 'meta.json'), 'w') as f:
    json.dump(meta, f, indent=2)
print('built', list(meta['anims']), 'frame', fw, 'x', fh)
