# Nebula app icon: a glowing two-tone wireframe orb with its spectrum ring on a night sky.
# Usage: python3 scripts/make-icon.py [outdir=build]   (needs numpy and Pillow)
import math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops
S = 2048                       # supersampled, reduced to 1024 at the end
random.seed(7)

def lerp(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))
PINK, VIOLET, BLUE = (255, 110, 210), (150, 100, 255), (80, 200, 255)
def tone(t):                   # t: 0 (bottom) .. 1 (top)
    return lerp(BLUE, VIOLET, t * 2) if t < 0.5 else lerp(VIOLET, PINK, (t - 0.5) * 2)

# ── background: deep gradient, low band of light, soft glow behind the orb
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
bg = np.zeros((S, S, 3), np.float32)
top, bot = np.array([6, 4, 18], np.float32), np.array([24, 12, 58], np.float32)
bg[:] = top + (bot - top) * (yy[..., None] ** 1.3)
band = np.exp(-((yy - 0.80) / 0.16) ** 2)[..., None] * np.array([70, 30, 120], np.float32) * 0.55
r = np.sqrt((xx - 0.5) ** 2 + (yy - 0.49) ** 2)
halo = np.exp(-(r / 0.30) ** 2)[..., None] * np.array([90, 50, 190], np.float32) * 0.55
corner = np.clip(1 - np.sqrt((xx - 0.92) ** 2 + (yy - 0.10) ** 2) / 0.6, 0, 1)[..., None] ** 2 * np.array([70, 20, 80], np.float32) * 0.35
bg = bg + band + halo + corner

# ── stars
stars = Image.new('L', (S, S), 0); sd = ImageDraw.Draw(stars)
for _ in range(120):
    x, y = random.random() * S, random.random() * S
    if math.hypot(x - S / 2, y - S * 0.49) < S * 0.36: continue
    rr = random.choice([1.5, 2, 2, 3, 4]); sd.ellipse([x - rr, y - rr, x + rr, y + rr], fill=random.randint(90, 220))
stars = stars.filter(ImageFilter.GaussianBlur(1.2))
bg += np.asarray(stars, np.float32)[..., None] * np.array([0.9, 0.9, 1.0], np.float32) * 0.8

# ── geodesic sphere (icosahedron, frequency 3)
phi = (1 + 5 ** 0.5) / 2
V = [(-1, phi, 0), (1, phi, 0), (-1, -phi, 0), (1, -phi, 0), (0, -1, phi), (0, 1, phi), (0, -1, -phi), (0, 1, -phi), (phi, 0, -1), (phi, 0, 1), (-phi, 0, -1), (-phi, 0, 1)]
F = [(0,11,5),(0,5,1),(0,1,7),(0,7,10),(0,10,11),(1,5,9),(5,11,4),(11,10,2),(10,7,6),(7,1,8),(3,9,4),(3,4,2),(3,2,6),(3,6,8),(3,8,9),(4,9,5),(2,4,11),(6,2,10),(8,6,7),(9,8,1)]
V = [np.array(v, np.float64) / np.linalg.norm(v) for v in V]
edges = set(); n = 3
for a, b, c in F:
    A, B, C = V[a], V[b], V[c]; pts = {}
    for i in range(n + 1):
        for j in range(n + 1 - i):
            p = (A * (n - i - j) + B * i + C * j); pts[(i, j)] = tuple(np.round(p / np.linalg.norm(p), 6))
    for i in range(n):
        for j in range(n - i):
            for p, q in (((i, j), (i + 1, j)), ((i, j), (i, j + 1)), ((i + 1, j), (i, j + 1))):
                e = tuple(sorted((pts[p], pts[q]))); edges.add(e)
ax, ay = math.radians(-24), math.radians(32)
def rot(p):
    x, y, z = p
    x, z = x * math.cos(ay) + z * math.sin(ay), -x * math.sin(ay) + z * math.cos(ay)
    y, z = y * math.cos(ax) - z * math.sin(ax), y * math.sin(ax) + z * math.cos(ax)
    return x, y, z
R, cx, cy = S * 0.285, S * 0.5, S * 0.49
front = Image.new('RGB', (S, S)); back = Image.new('RGB', (S, S)); fd, bd = ImageDraw.Draw(front), ImageDraw.Draw(back)
for p, q in edges:
    (x1, y1, z1), (x2, y2, z2) = rot(p), rot(q)
    zc = (z1 + z2) / 2; col = tuple(int(v) for v in tone(((y1 + y2) / 2 + 1) / 2))
    P = [(cx + x1 * R, cy - y1 * R), (cx + x2 * R, cy - y2 * R)]
    if zc >= 0: fd.line(P, fill=col, width=int(S * 0.0042))
    else: bd.line(P, fill=tuple(int(v * 0.42) for v in col), width=int(S * 0.0028))

# ── spectrum ring: soft ticks around the orb, tallest at the bottom
ring = Image.new('RGB', (S, S)); rd = ImageDraw.Draw(ring); N = 84
for i in range(N):
    a = -math.pi / 2 + (i + 0.5) / N * 2 * math.pi
    lvl = 0.25 + 0.75 * (0.5 + 0.5 * math.cos(a - math.pi / 2)) ** 1.5 * (0.6 + 0.4 * abs(math.sin(i * 1.7)))
    r0, r1 = R * 1.17, R * (1.17 + 0.05 + 0.15 * lvl)
    col = tuple(int(v * (0.35 + 0.5 * lvl)) for v in tone((-math.sin(a) + 1) / 2))
    rd.line([(cx + math.cos(a) * r0, cy + math.sin(a) * r0), (cx + math.cos(a) * r1, cy + math.sin(a) * r1)], fill=col, width=int(S * 0.0045))

def arr(im): return np.asarray(im, np.float32)
lines = arr(front); glow = arr(front.filter(ImageFilter.GaussianBlur(S * 0.004))) * 0.9 + arr(front.filter(ImageFilter.GaussianBlur(S * 0.014))) * 1.1 + arr(front.filter(ImageFilter.GaussianBlur(S * 0.04))) * 0.9
out = bg + arr(back) * 0.9 + arr(back.filter(ImageFilter.GaussianBlur(S * 0.006))) * 0.5 + arr(ring) + arr(ring.filter(ImageFilter.GaussianBlur(S * 0.006))) * 0.8 + lines * 1.25 + glow
# inner light
core = np.exp(-(r / 0.07) ** 2)[..., None] * np.array([150, 110, 255], np.float32) * 0.5
out = out + core
out = 255 * (1 - np.exp(-out / 255 * 1.15))          # soft roll-off instead of clipping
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
