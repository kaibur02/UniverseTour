#!/usr/bin/env python3
"""
Turns the downloaded NASA / ESA files into the compact assets the tour loads.

    python3 -I tools/prepare-assets.py <raw folder> <web/assets folder> [names...]

Needs Pillow, NumPy and ffmpeg. Sources and credits: web/assets/CREDITS.md.
"""
import json
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None


def load(path):
    return Image.open(path).convert("RGB")


def save(img, path, quality=92):
    img.save(path, quality=quality, subsampling=0, optimize=True)
    print(f"{path.name:24} {img.size[0]}x{img.size[1]}  {path.stat().st_size / 1e6:.1f} MB")


def arr(img):
    return np.asarray(img, dtype=np.float32) / 255.0


def img(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def sky(raw, out):
    """The real sky (NASA SVS Deep Star Maps 2020), gamma-encoded for 8 bits."""
    w, h = 8192, 4096
    data = subprocess.run(["ffmpeg", "-v", "error", "-i", str(raw / "starmap_8k.exr"), "-f", "rawvideo", "-pix_fmt", "gbrpf32le", "-"],
                          check=True, capture_output=True).stdout
    planes = np.frombuffer(data, dtype=np.float32).reshape(3, h, w)
    rgb = np.stack([planes[2], planes[0], planes[1]], axis=-1)
    rgb = np.nan_to_num(np.maximum(rgb, 0))
    level = np.percentile(rgb[::4, ::4].sum(axis=-1) / 3, 99.6)
    enc = np.clip(rgb / (level * 6.0), 0, 1) ** (1 / 2.4)
    save(img(enc), out / "sky.jpg", 93)


def fade_disc(a, inner, outer):
    n = a.shape[0]
    y, x = np.mgrid[0:n, 0:n]
    r = np.hypot(x - n / 2, y - n / 2) / (n / 2)
    return a * smooth(outer, inner, r)[..., None]


def square(src, cx, cy, half, size):
    """A square crop that may run off the picture; outside is black."""
    box = (int(cx - half), int(cy - half), int(cx + half), int(cy + half))
    return src.crop(box).resize((size, size), Image.LANCZOS)


def black_sky(a, q=3.0):
    """Take the picture's background level out, so only the object adds light."""
    edge = np.concatenate([a[:24].reshape(-1, 3), a[-24:].reshape(-1, 3), a[:, :24].reshape(-1, 3), a[:, -24:].reshape(-1, 3)])
    base = np.percentile(edge, 50 + q * 10, axis=0)
    return np.clip((a - base) / (1 - base), 0, 1)


def galaxies(raw, out):
    m51 = load(raw / "m51_hubble.jpg")
    # core of the Whirlpool in the 11477x7965 original; the disc reaches about 4300 px
    cx, cy = 4500, 3930
    # feather the picture's own borders first, or they show as straight edges
    full = arr(m51)
    mh, mw = full.shape[:2]
    gy = np.minimum(np.arange(mh), mh - 1 - np.arange(mh))
    gx = np.minimum(np.arange(mw), mw - 1 - np.arange(mw))
    full *= (smooth(0, 2800, gy)[:, None] * smooth(0, 2800, gx)[None, :])[..., None]
    a = black_sky(arr(square(img(full), cx, cy, 5600, 4096)))
    # the companion is cut out here and placed separately
    n = a.shape[0]
    y, x = np.mgrid[0:n, 0:n]
    k = n / 11200
    compx, compy = (9700 - cx) * k + n / 2, (2600 - cy) * k + n / 2
    comp = 1 - np.exp(-((np.hypot(x - compx, y - compy) / (980 * k)) ** 2.4))
    a *= (0.04 + 0.96 * comp)[..., None]
    # the disc fades into the dark as a circle, but reaches further along the arm
    # that bridges to the companion
    toward = np.arctan2(y - n / 2, x - n / 2) - np.arctan2(compy - n / 2, compx - n / 2)
    reach = 1 + 0.24 * np.exp(-np.angle(np.exp(1j * (toward + 0.12))) ** 2 / 0.12)
    radius = np.hypot(x - n / 2, y - n / 2) / (n / 2) / reach
    save(img(a * smooth(0.99, 0.74, radius)[..., None]), out / "m51.jpg", 93)
    # Hubble's frame stops just beyond the companion, so its envelope is carried on
    # past the edge with a softened reflection before cutting it out
    plain = arr(m51)
    pad = 1500
    wide = np.pad(plain, ((0, 0), (0, pad), (0, 0)), mode="reflect")
    blurred = arr(img(wide[:, mw - 2200:]).resize((92, mh // 40), Image.LANCZOS).resize((wide.shape[1] - mw + 2200, mh), Image.BICUBIC))
    mix = smooth(mw - 700, mw + 250, np.arange(wide.shape[1]))[mw - 2200:][None, :, None]
    wide[:, mw - 2200:] = wide[:, mw - 2200:] * (1 - mix) + blurred * mix
    sky_level = np.percentile(plain[-700:, :900].reshape(-1, 3), 60, axis=0)
    c = arr(square(img(wide), 9750, 2560, 3000, 1024))
    c = np.clip((c - sky_level) / (1 - sky_level), 0, 1)
    n = c.shape[0]
    y, x = np.mgrid[0:n, 0:n]
    r = np.hypot(x - n / 2, y - n / 2) / (n / 2)
    c *= (np.exp(-((r / 0.52) ** 2.2)) * smooth(0.98, 0.7, r))[..., None]
    save(img(c), out / "m51_companion.jpg", 93)
    for name, file, centre, half, size in [
        ("sombrero", "sombrero_hubble.jpg", (0.5, 0.5), 0.46, 2048),
        ("ngc1300", "ngc1300_hubble.jpg", (0.5, 0.5), 0.46, 2048),
        ("cartwheel", "cartwheel_hubble.jpg", (0.70, 0.52), 0.30, 1024),
    ]:
        s = load(raw / file)
        w, h = s.size
        g = black_sky(arr(square(s, w * centre[0], h * centre[1], w * half, size)))
        save(img(fade_disc(g, 0.72, 0.99)), out / f"{name}.jpg", 92)


def spiked(a):
    """True for foreground stars: several thin diffraction spikes around a point."""
    cell = a.shape[0]
    lum = a.mean(axis=2)
    angles = np.linspace(0, 2 * np.pi, 180, endpoint=False)
    radii = np.linspace(0.2, 0.55, 24) * cell / 2
    x = (cell / 2 + np.cos(angles)[:, None] * radii).astype(int)
    y = (cell / 2 + np.sin(angles)[:, None] * radii).astype(int)
    profile = lum[y, x].mean(axis=1)
    high = profile > max(profile.mean() * 1.55, 0.012)
    runs = int(np.sum(high & ~np.roll(high, 1)))
    return runs >= 4


# the foreground stars of Webb's first field: x, y and spike length, read off an
# 800 pixel wide copy. They belong to our own galaxy, so they have no place out here.
FIELD_STARS = [(343, 311, 340), (105, 741, 95), (770, 727, 125), (376, 690, 75), (702, 509, 68), (122, 444, 40),
               (333, 494, 28), (67, 49, 66), (145, 16, 34), (68, 630, 34), (167, 625, 34), (160, 622, 24),
               (563, 163, 28), (579, 159, 28), (600, 150, 22), (705, 195, 22), (143, 810, 40), (515, 812, 40),
               (275, 712, 22), (385, 468, 17), (475, 297, 15), (12, 44, 26), (554, 166, 18)]


def unstar(a):
    """Darken each foreground star and its diffraction spikes (at 0, 30, 90 and 150 degrees)."""
    h, w = a.shape[:2]
    k = w / 800
    floor = np.percentile(a[::8, ::8].reshape(-1, 3), 40, axis=0)
    keep = np.ones((h, w))
    for sx, sy, length in FIELD_STARS:
        cx, cy, reach = sx * k, sy * k, length * k * 1.15
        x0, x1 = int(max(cx - reach, 0)), int(min(cx + reach + 1, w))
        y0, y1 = int(max(cy - reach, 0)), int(min(cy + reach + 1, h))
        y, x = np.mgrid[y0:y1, x0:x1]
        dx, dy = x - cx, y - cy
        r = np.hypot(dx, dy)
        core = max(length * 0.13, 4.5) * k
        gone = smooth(core * 1.35, core * 0.7, r)
        for deg, share, wide in [(90, 1.0, 1.0), (30, 1.0, 1.0), (150, 1.0, 1.0), (0, 0.45, 0.7)]:
            c, s = np.cos(np.radians(deg)), np.sin(np.radians(deg))
            off = np.abs(dx * s + dy * c)
            half = (1.5 + length * 0.015) * k * wide
            gone = np.maximum(gone, smooth(half * 1.8, half * 0.8, off) * smooth(reach * share, reach * share * 0.8, r))
        keep[y0:y1, x0:x1] *= 1 - gone
    return patchwork(a, keep, floor)


def patchwork(a, keep, floor, size=4096, tile=512, seed=5):
    """A new seamless square of deep sky, quilted from the stretches of the field that
    no star reaches. Pieces are turned, never mirrored (a mirrored pair is spotted at
    once), the least used and least overlapping chosen first, with soft edges."""
    h, w = a.shape[:2]
    rnd = np.random.default_rng(seed)
    spots = [(y, x) for y in range(0, h - tile, 64) for x in range(0, w - tile, 64)
             if keep[y:y + tile:4, x:x + tile:4].min() > 0.97]
    print("deep field tiles clear of stars:", len(spots))
    half = tile // 2
    ramp = np.sin(np.pi * (np.arange(tile) + 0.5) / tile) ** 2
    window = np.outer(ramp, ramp)[..., None]
    out = np.zeros((size, size, 3))
    at = np.array(spots, dtype=np.float64)
    used = np.zeros(len(spots))
    for oy in range(0, size, half):
        for ox in range(0, size, half):
            # the least used of a few, so no stretch of sky keeps coming back
            few = rnd.integers(len(spots), size=40)
            pick = few[np.argmin(used[few] + rnd.random(len(few)) * 0.05)]
            # taking one wears out its neighbours too
            apart = np.maximum(np.abs(at - at[pick]).max(axis=1), 0)
            used += np.clip(1 - apart / tile, 0, 1)
            y, x = spots[pick]
            t = np.rot90(a[y:y + tile, x:x + tile], int(rnd.integers(4)))
            rows = (np.arange(tile) + oy) % size
            cols = (np.arange(tile) + ox) % size
            out[np.ix_(rows, cols)] += np.clip(t - floor, -floor, 1) * window
    return np.clip(out + floor, 0, 1)


def sprites(raw, out):
    """Cut individual galaxies out of Webb's first deep field into an atlas."""
    src = load(raw / "deepfield_webb.jpg")
    w, h = src.size
    small = src.resize((w // 3, h // 3), Image.BILINEAR)
    lum = arr(small.convert("L").filter(ImageFilter.GaussianBlur(1.2)))
    mask = lum > 0.16
    seen = np.zeros_like(mask)
    found = []
    hh, ww = mask.shape
    for sy, sx in zip(*np.nonzero(mask)):
        if seen[sy, sx]:
            continue
        stack = [(sy, sx)]
        seen[sy, sx] = True
        pts = []
        while stack:
            y, x = stack.pop()
            pts.append((y, x))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < hh and 0 <= nx < ww and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        if not 14 <= len(pts) <= 5000:
            continue
        p = np.array(pts)
        y0, x0 = p.min(axis=0)
        y1, x1 = p.max(axis=0)
        bw, bh = x1 - x0 + 1, y1 - y0 + 1
        fill = len(pts) / (bw * bh)
        peak = lum[p[:, 0], p[:, 1]].max()
        # foreground stars: saturated cores with long thin spikes
        if peak > 0.93 and (fill < 0.36 or len(pts) > 900):
            continue
        cov = np.cov(p.T) if len(pts) > 2 else np.eye(2)
        ev = np.sort(np.linalg.eigvalsh(cov))
        found.append((len(pts), (x0 + x1) * 1.5, (y0 + y1) * 1.5, max(bw, bh) * 3, float(ev[0] / max(ev[1], 1e-6))))
    found.sort(reverse=True)
    cell, grid = 256, 16
    atlas = Image.new("RGB", (cell * grid, cell * grid))
    count = 0
    for area, cx, cy, size, _ in found:
        if count >= grid * grid:
            break
        half = size * 0.95 + 6
        if cx - half < 0 or cy - half < 0 or cx + half > w or cy + half > h:
            continue
        a = arr(square(src, cx, cy, half, cell))
        edge = np.concatenate([a[:12].reshape(-1, 3), a[-12:].reshape(-1, 3), a[:, :12].reshape(-1, 3), a[:, -12:].reshape(-1, 3)])
        a = np.clip(a - np.percentile(edge, 70, axis=0), 0, 1)
        y, x = np.mgrid[0:cell, 0:cell]
        r = np.hypot(x - cell / 2, y - cell / 2) / (cell / 2)
        a *= smooth(0.94, 0.42, r)[..., None]
        if spiked(a):
            continue
        atlas.paste(img(a), ((count % grid) * cell, (count // grid) * cell))
        count += 1
    print("galaxy sprites:", count, "of", len(found))
    save(atlas, out / "deepfield_sprites.jpg", 93)
    save(img(unstar(arr(src.resize((4096, 4180), Image.LANCZOS)))), out / "deepfield.jpg", 90)


CARINA_SKYLINE = [(0, 318), (60, 316), (150, 332), (170, 385), (250, 422), (350, 436), (440, 452), (466, 414),
                  (488, 402), (512, 412), (510, 445), (494, 482), (522, 560), (565, 612), (625, 652), (700, 664),
                  (780, 652), (860, 628), (940, 598), (1000, 570), (1060, 545), (1128, 512), (1185, 535),
                  (1250, 570), (1330, 598), (1420, 610), (1500, 590), (1565, 616), (1620, 652), (1680, 642),
                  (1765, 618), (1850, 590), (1925, 578), (2000, 532), (2060, 498), (2150, 478), (2250, 488),
                  (2330, 458), (2385, 418), (2445, 378), (2520, 320)]


def unbleed(a):
    """Take out the thin upright streaks that bright stars bled down Webb's detector:
    narrow, brighter than what stands to either side, and unbroken for a long way."""
    h, w = a.shape[:2]
    deep = int(h * 0.62)
    reach, tall = 22, 420
    lum = (a[:deep] @ np.array([0.3, 0.55, 0.15], dtype=np.float32)).astype(np.float32)
    sides = np.stack([np.roll(lum, k, axis=1) for k in (-reach, -reach + 5, reach - 5, reach)])
    proud = lum - np.sort(sides, axis=0)[2] > 0.016
    run = np.cumsum(np.pad(proud.astype(np.float32), ((tall // 2 + 1, tall // 2), (0, 0))), axis=0)
    share = (run[tall:] - run[:-tall])[:deep] / tall
    mask = smooth(0.66, 0.82, share).astype(np.float32)
    # widen a little to take the soft shoulders too
    wide = np.max(np.stack([np.roll(mask, k, axis=1) for k in range(-6, 7)]), axis=0)
    out = a.copy()
    cols = np.nonzero(wide.max(axis=0) > 0)[0]
    print("upright streaks: columns", len(cols))
    for c in range(3):
        plane = a[:deep, :, c]
        around = np.median(np.stack([np.roll(plane, k, axis=1) for k in (-34, -28, -22, -17, 17, 22, 28, 34)]), axis=0)
        # only faint excess is a streak: star cores are far above their surroundings
        mix_ = wide * (plane > around) * smooth(0.42, 0.24, plane - around)
        out[:deep, :, c] = plane + (around - plane) * mix_
    return out


def nebula(raw, out):
    """Webb's Cosmic Cliffs with a depth map that separates cliffs from sky."""
    src = load(raw / "carina_webb.jpg")
    full = src.resize((8192, 4745), Image.LANCZOS)
    save(img(unbleed(arr(full))), out / "carina.jpg", 91)
    s = src.resize((2048, 1186), Image.LANCZOS)
    a = arr(s)
    opened = lambda m: arr(Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(15)).filter(ImageFilter.MaxFilter(15)))
    blur = lambda m, r: arr(Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)))
    warm = a[..., 0] - a[..., 2]
    # opening removes star spikes, which are thin; the cliffs are not
    cliff = opened(smooth(-0.12, 0.14, blur(warm * 0.5 + 0.5, 5) * 2 - 1))
    # the cliffs fill the lower part solidly; decide column by column where they begin
    h, w = cliff.shape
    top = np.argmax(blur(cliff, 9) > 0.55, axis=0).astype(np.float32)
    top = np.array([np.median(top[max(0, i - 20):i + 21]) for i in range(w)], dtype=np.float32)
    top = np.convolve(np.pad(top, 8, mode="edge"), np.ones(17) / 17, mode="valid")
    yy = np.arange(h)[:, None]
    solid = smooth(-70, 90, yy - top[None, :])
    layer = np.clip(np.maximum(solid * 0.92, cliff * smooth(-190, 40, yy - top[None, :])), 0, 1)
    # bright stars on the skyline confuse a colour test, so the skyline is also
    # traced by hand (picture drawn 2520 wide) and the mask held close to it
    xs = np.arange(w) * (2520.0 / w)
    px, py = zip(*CARINA_SKYLINE)
    line = np.interp(xs, px, py) * (h / 1460.0)
    below = yy - line[None, :]
    layer = np.clip(np.maximum(layer, smooth(8, 34, below) * 0.9), 0, 1) * smooth(-30, 4, below)
    layer = blur(layer, 4)
    lum = a @ np.array([0.3, 0.55, 0.15], dtype=np.float32)
    # stars must not become mountains: the relief is read from a picture without them
    starless = arr(Image.fromarray((np.clip(lum, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(17)).filter(ImageFilter.MaxFilter(17)))
    relief = blur(starless, 12) - blur(starless, 55)
    nearness = np.clip((yy / h) * 0.75 + relief * 1.25, 0, 1)
    # the cliffs rise gently from their skyline: a steep edge would smear the picture
    rise = smooth(-6, 150, below)
    depth = np.clip(blur(layer, 14) * rise * (0.4 + 0.6 * nearness), 0, 1)
    stacked = np.stack([layer, blur(depth, 9), blur(starless, 14)], axis=-1)
    save(img(stacked), out / "carina_depth.jpg", 93)


def sun(raw, out):
    """SDO's 304 angstrom disc; the caption in the corner is blacked out."""
    a = arr(load(raw / "sun_sdo304.jpg"))
    a[3900:, :2600] = 0
    save(img(a), out / "sun304.jpg", 93)


def earth(raw, out):
    save(load(raw / "earth_ian_truecolor.jpg"), out / "earth_weather.jpg", 90)
    save(load(raw / "earth_base.jpg").resize((4096, 4096), Image.LANCZOS), out / "earth_land.jpg", 91)
    save(load(raw / "earth_night.jpg").resize((4096, 4096), Image.LANCZOS), out / "earth_night.jpg", 90)


def moons(raw, out):
    e = load(raw / "enceladus_pia18435.jpg").resize((8192, 4096), Image.LANCZOS)
    save(e, out / "enceladus.jpg", 91)


def evenly_lit(picture, radius):
    """Divide out the slow change of sunlight across a Juno picture, keeping the clouds."""
    a = arr(picture)
    lum = a @ np.array([0.3, 0.55, 0.15], dtype=np.float32)
    broad = arr(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius)))
    gain = np.clip((np.median(lum) * 1.15 + 0.03) / (broad + 0.03), 0.6, 2.8)
    return img(np.clip(a * gain[..., None] ** 0.8, 0, 1))


def jupiter(raw, out):
    # the whole planet as Cassini mapped it, for the distance
    save(load(raw / "jupiter_pia07782.jpg"), out / "jupiter_global.jpg", 94)
    save(evenly_lit(load(raw / "juno_pia21972.tif"), 170), out / "juno_blues.jpg", 94)
    # the second picture shows the limb; only its cloud-filled middle is used
    storms = load(raw / "juno_pia21984.jpg")
    w, h = storms.size
    save(evenly_lit(storms.crop((int(w * 0.27), int(h * 0.2), int(w * 0.86), h)), 130), out / "juno_storms.jpg", 94)


def rings(raw, out):
    """A radial cut through Cassini's natural colour view of Saturn's rings."""
    a = arr(load(raw / "rings_pia06175.jpg"))
    row = a[490:508].mean(axis=0)[:5815]
    strip = img(row[None, :, :]).resize((4096, 1), Image.LANCZOS)
    strip.save(out / "ring_profile.png")
    print("ring_profile.png", strip.size)


def saturn(raw, out):
    """Saturn's own latitude colours, read off Cassini's natural colour portrait (PIA06193).

    The picture is projected back onto the oblate globe: centre, radius and the
    viewing elevation were measured from the planet's limb and the ring ellipse.
    """
    a = arr(load(Path(__file__).resolve().parents[1] / "refs" / "01_saturn_portrait_cassini.jpg")) ** 2.2
    cx, cy, radius, el, flat = 950.0, 486.0, 342.0, np.radians(15.7), 0.902
    y, x = np.mgrid[395:790, 1000:1230]
    u, v = (x - cx) / radius, (cy - y) / radius
    # the visible pole points down the picture and toward the camera
    ax = np.array([0.0, -np.cos(el), np.sin(el)])
    k = 1.0 / flat ** 2 - 1.0
    c0 = u * u + v * v - 1.0 + k * (v * ax[1]) ** 2
    qa = 1.0 + k * ax[2] ** 2
    qb = 2.0 * k * v * ax[1] * ax[2]
    disc = qb * qb - 4 * qa * c0
    on = disc > 0.02
    z = (-qb + np.sqrt(np.maximum(disc, 0))) / (2 * qa)
    lat = (v * ax[1] + z * ax[2]) / flat
    colour = a[y, x]
    lum = colour @ np.array([0.3, 0.55, 0.15])
    use = on & (lum > 0.12)
    n = 400
    grid = np.linspace(-1, 1, n)
    profile = np.full((n, 3), np.nan)
    which = np.clip(((lat + 1) * 0.5 * (n - 1) + 0.5).astype(int), 0, n - 1)
    for i in range(n):
        m = use & (which == i)
        if m.sum() > 14:
            profile[i] = np.median(colour[m], axis=0)
    have = ~np.isnan(profile[:, 0])
    lo, hi = grid[have][0], grid[have][-1]
    print(f"saturn latitudes measured from {lo:.2f} to {hi:.2f}")
    filled = np.stack([np.interp(grid, grid[have], profile[have, c]) for c in range(3)], axis=1)

    def blur(a1, sigma):
        r = int(sigma * 3) + 1
        g = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
        g /= g.sum()
        return np.convolve(np.pad(a1, r, mode="edge"), g, mode="valid")

    flum = filled @ np.array([0.3, 0.55, 0.15])
    chroma = filled / flum[:, None]
    broad = blur(flum, 22)
    bands = np.clip(blur(flum, 0.8) / broad, 0.85, 1.15)
    # a gentle share of the broad light and dark, which lighting alone would not explain
    zones = np.clip(blur(flum, 9) / blur(flum, 60), 0.88, 1.12)
    level = 0.46 * (1 + (bands - 1) * 2.4) * (1 + (zones - 1) * 1.2)
    result = chroma * level[:, None]
    # south of what the rings left visible: the same bands mirrored, cooling to the winter blue
    for i, g in enumerate(grid):
        if g < lo:
            j = int(np.clip((2 * lo - g + 1) * 0.5 * (n - 1), 0, n - 1))
            t = smooth(0.05, 0.6, lo - g)
            result[i] = result[j] * (1 - t) + np.array([0.27, 0.31, 0.36]) * (result[j] @ np.array([0.3, 0.55, 0.15]) / 0.31) * t
        if g > hi:
            result[i] = result[int(np.clip((hi + 1) * 0.5 * (n - 1), 0, n - 1))] * (1 - 0.35 * smooth(0, 0.1, g - hi))
    strip = img(np.clip(result, 0, 1)[None, :, :] ** (1 / 2.2)).resize((2048, 1), Image.BICUBIC)
    strip.save(out / "saturn_bands.png")
    print("saturn_bands.png", strip.size)


def icosphere(levels):
    t = (1 + 5 ** 0.5) / 2
    norm = lambda v: tuple(np.array(v) / np.linalg.norm(v))
    verts = [norm(v) for v in [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]]
    faces = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(levels):
        cache, finer = {}, []

        def mid(a, b):
            key = (min(a, b), max(a, b))
            if key not in cache:
                verts.append(norm(np.add(verts[a], verts[b])))
                cache[key] = len(verts) - 1
            return cache[key]

        for a, b, c in faces:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            finer += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        faces = finer
    return np.array(verts)


def das_arrays(path):
    """The double and integer arrays of a SPICE DAS file (used by NAIF shape kernels)."""
    b = path.read_bytes()
    nresvr, _, ncomr, _ = struct.unpack("<4i", b[68:84])
    rec = 1 + nresvr + ncomr
    doubles, ints = [], []
    order = [1, 2, 3]
    while rec:
        d = struct.unpack("<256i", b[rec * 1024:(rec + 1) * 1024])
        forward = d[1]
        kind, at = d[8], rec + 1
        for i, count in enumerate(d[9:]):
            if count == 0:
                break
            if i:
                kind = order[(order.index(kind) + (1 if count > 0 else -1)) % 3]
            for _ in range(abs(count)):
                chunk = b[at * 1024:(at + 1) * 1024]
                if kind == 2:
                    doubles.append(np.frombuffer(chunk, "<f8"))
                elif kind == 3:
                    ints.append(np.frombuffer(chunk, "<i4"))
                at += 1
        rec = forward - 1 if forward > 0 else 0
    return np.concatenate(doubles), np.concatenate(ints)


def dsk_vertices(path):
    """Vertices of a type 2 shape segment, found by matching the bounds stored before them."""
    doubles, ints = das_arrays(path)
    for nv in [int(n) for n in ints[:64] if 1000 < n < 5_000_000]:
        for start in range(10, 200):
            chunk = doubles[start:start + 3 * nv]
            if len(chunk) < 3 * nv:
                break
            v = chunk.reshape(-1, 3)
            bounds = np.ravel(np.column_stack([v.min(axis=0), v.max(axis=0)]))
            if np.allclose(bounds, doubles[start - 10:start - 4], rtol=1e-6, atol=1e-9):
                return v
    raise SystemExit(f"{path.name}: vertices not found")


def glb_vertices(path):
    g = path.read_bytes()
    n = struct.unpack("<I", g[12:16])[0]
    j = json.loads(g[20:20 + n])
    acc = j["accessors"][j["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]
    view = j["bufferViews"][acc["bufferView"]]
    offset = 20 + n + 8 + view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = view.get("byteStride", 12)
    raw = np.frombuffer(g[offset:offset + stride * acc["count"]], dtype=np.uint8).reshape(acc["count"], stride)
    return np.frombuffer(raw[:, :12].tobytes(), "<f4").reshape(-1, 3).astype(np.float64)


def radius_along(vertices, dirs):
    """Resample a body's surface as radius against direction, about its centre."""
    v = vertices - (vertices.max(axis=0) + vertices.min(axis=0)) / 2
    r = np.linalg.norm(v, axis=1)
    u = v / r[:, None]
    w, h = 256, 128
    col = np.minimum(((np.arctan2(u[:, 1], u[:, 0]) / (2 * np.pi) + 0.5) * w).astype(int), w - 1)
    row = np.minimum((np.arccos(np.clip(u[:, 2], -1, 1)) / np.pi * h).astype(int), h - 1)
    total, count = np.zeros((h, w)), np.zeros((h, w))
    np.add.at(total, (row, col), r)
    np.add.at(count, (row, col), 1)
    grid = np.where(count > 0, total / np.maximum(count, 1), 0)
    known = count > 0
    value = np.where(known, grid, np.median(r))
    for _ in range(400):
        around = (np.roll(value, 1, 1) + np.roll(value, -1, 1) + np.vstack([value[:1], value[:-1]]) + np.vstack([value[1:], value[-1:]])) / 4
        value = np.where(known, grid, around)
    x = (np.arctan2(dirs[:, 1], dirs[:, 0]) / (2 * np.pi) + 0.5) * w - 0.5
    y = np.clip(np.arccos(np.clip(dirs[:, 2], -1, 1)) / np.pi * h - 0.5, 0, h - 1.001)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - x0, y - y0
    at = lambda i, j: value[j, i % w]
    out = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
    return (out / out.mean()).astype(np.float32)


def shapes(raw, out):
    """Real bodies resampled onto the tour's own sphere: Eros, Itokawa, Phobos, Bennu."""
    dirs = icosphere(6)
    bodies = [("eros", dsk_vertices(raw / "eros_naif.bds")), ("itokawa", dsk_vertices(raw / "itokawa_naif.bds")),
              ("phobos", dsk_vertices(raw / "phobos_naif.bds")), ("bennu", glb_vertices(raw / "bennu_nasa3d.glb"))]
    blob = []
    for name, v in bodies:
        radius = radius_along(v, dirs)
        print(f"{name:8} {len(v)} vertices, radius {radius.min():.2f} to {radius.max():.2f}")
        blob.append(radius)
    (out / "shapes.bin").write_bytes(np.concatenate(blob).tobytes())
    print("shapes.bin", (out / "shapes.bin").stat().st_size)


STEPS = {"sky": sky, "galaxies": galaxies, "sprites": sprites, "nebula": nebula, "sun": sun, "earth": earth,
         "moons": moons, "jupiter": jupiter, "rings": rings, "saturn": saturn, "shapes": shapes}

if __name__ == "__main__":
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    target.mkdir(parents=True, exist_ok=True)
    for step in sys.argv[3:] or STEPS:
        STEPS[step](source, target)
