# Nebula app icon: a glowing planet whose ring is a sound spectrum.
# One bold shape that still reads at 16 px: a pink-to-blue sphere, and a tilted ring made of
# spectrum bars that passes behind and in front of it.
# Usage: python3 scripts/make-icon.py [outdir=build]   (needs numpy and Pillow)
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops
S = 2048                       # supersampled, reduced to 1024 at the end

PINK, VIOLET, BLUE = np.array([255, 96, 190], np.float32), np.array([132, 92, 255], np.float32), np.array([64, 196, 255], np.float32)
def tone(t):                   # t: 0 (blue) .. 1 (pink), array or scalar
    t = np.clip(np.asarray(t, np.float32), 0, 1)[..., None]
    return np.where(t < 0.5, BLUE + (VIOLET - BLUE) * (t * 2), VIOLET + (PINK - VIOLET) * ((t - 0.5) * 2))

yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
cx, cy, R = 0.5, 0.5, 0.225

# ── background: deep night gradient with a soft light behind the planet
d = (xx * 0.35 + yy * 0.65)[..., None]
bg = np.array([10, 7, 30], np.float32) + (np.array([34, 16, 78], np.float32) - np.array([10, 7, 30], np.float32)) * d ** 1.2
r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
bg = bg + np.exp(-(r / 0.36) ** 2)[..., None] * np.array([70, 40, 170], np.float32) * 0.55

# ── planet: lit from the upper left, pink through violet to blue, with a rim of light
nx, ny = (xx - cx) / R, (yy - cy) / R
inside = np.clip((1 - np.sqrt(nx ** 2 + ny ** 2)) * R * S / 1.5 + 0.5, 0, 1)
nz = np.sqrt(np.clip(1 - nx ** 2 - ny ** 2, 0, 1))
L = np.array([-0.5, -0.62, 0.6], np.float32); L /= np.linalg.norm(L)
lam = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
col = tone(0.5 - (nx * 0.55 + ny * 0.75) * 0.62)
shade = (0.46 + 0.72 * lam ** 0.9)[..., None]
rim = ((1 - nz) ** 2.2)[..., None] * tone(0.5 - (nx * 0.55 + ny * 0.75) * 0.62) * 0.75
spec = np.exp(-(((nx + 0.38) ** 2 + (ny + 0.44) ** 2) / 0.07))[..., None] * 90
planet = col * shade + rim + spec

# ── ring: 60 spectrum bars on a tilted ellipse; the far half goes behind the planet
tilt, A, B, N = math.radians(-18), 0.335, 0.108, 56
back = Image.new('RGB', (S, S)); front = Image.new('RGB', (S, S)); bd, fd = ImageDraw.Draw(back), ImageDraw.Draw(front)
ct, st = math.cos(tilt), math.sin(tilt)
for i in range(N):
    a = (i + 0.5) / N * 2 * math.pi
    lvl = 0.22 + 0.78 * (0.5 + 0.5 * math.sin(a * 3 + 0.6)) * (0.55 + 0.45 * math.sin(a * 7 + 1.3) ** 2)
    ex, ey = math.cos(a), math.sin(a)                    # ey > 0 is the near half
    def pt(k):
        x, y = ex * A * k, ey * B * k
        return ((cx + x * ct - y * st) * S, (cy + x * st + y * ct) * S)
    c = tuple(int(v) for v in tone(0.5 - ex * 0.5))
    near = ey > 0
    w = int(S * (0.0085 if near else 0.006))
    (fd if near else bd).line([pt(1.0), pt(1.0 + 0.06 + 0.12 * lvl)], fill=c if near else tuple(int(v * 0.5) for v in c), width=w)
def arr(im): return np.asarray(im, np.float32)
def glow(im, k): return arr(im) + arr(im.filter(ImageFilter.GaussianBlur(S * 0.006))) * 0.9 * k + arr(im.filter(ImageFilter.GaussianBlur(S * 0.02))) * 0.7 * k

halo = np.exp(-((r - R) / 0.05) ** 2)[..., None] * (r > R)[..., None] * tone(0.5 - (nx * 0.55 + ny * 0.75) * 0.4) * 0.5
out = bg + halo + glow(back, 0.7)
out = out * (1 - inside[..., None]) + planet * inside[..., None]
out = out + glow(front, 1.0)
out = 255 * (1 - np.exp(-out / 255 * 1.2))            # soft roll-off instead of clipping
img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGB')

# ── macOS shape: 824/1024 rounded square (continuous-corner approximation) with margin
mask = Image.new('L', (S, S), 0); md = ImageDraw.Draw(mask)
m = int(S * 100 / 1024); rad = int(S * 185 / 1024)
k = 5.0  # superellipse exponent
ys, xs = np.mgrid[0:S, 0:S].astype(np.float32)
half = (S - 2 * m) / 2
sx, sy = np.abs(xs - S / 2) / half, np.abs(ys - S / 2) / half
se = (sx ** k + sy ** k) ** (1 / k)
alpha = np.clip((1 - se) * half / 1.5 + 0.5, 0, 1)
rgba = np.dstack([np.asarray(img), (alpha * 255).astype(np.uint8)])
# subtle inner rim light at the top edge
icon = Image.fromarray(rgba, 'RGBA')
shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0)); sh = Image.fromarray((alpha * 110).astype(np.uint8)).filter(ImageFilter.GaussianBlur(S * 0.012))
shadow.putalpha(ImageChops.offset(sh, 0, int(S * 0.008)))
final = Image.alpha_composite(shadow, icon).resize((1024, 1024), Image.LANCZOS)
import os, sys
OUT = sys.argv[1] if len(sys.argv) > 1 else 'build'
os.makedirs(f'{OUT}/icon.iconset', exist_ok=True)
final.save(f'{OUT}/icon_1024.png')
for size in (16, 32, 128, 256, 512):
    final.resize((size, size), Image.LANCZOS).save(f'{OUT}/icon.iconset/icon_{size}x{size}.png')
    final.resize((size * 2, size * 2), Image.LANCZOS).save(f'{OUT}/icon.iconset/icon_{size}x{size}@2x.png')
# Then, on a Mac:  iconutil -c icns build/icon.iconset -o build/icon.icns
