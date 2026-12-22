#!/usr/bin/env python3
"""Draw the site's block textures and its block table.

Why: the 3D world needs a texture per block, and none of Mojang's may be used.
Every 16x16 tile here is drawn by this script from noise and small stencils.

Alpha is a tint mask, not only transparency: 255 keeps the drawn colour, 128
is multiplied by the biome's grass colour (so greys here turn green there),
0 is a hole in a cut-out texture.

Writes site/public/world/textures.bin (RGBA, 16x16 per layer),
site/src/world/blocks.json (names, shapes, layers) and .cache/textures.png.
"""
import json
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
N = 16
layers, index = [], {}


def rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)


def noise(rng, sx, sy):
    """Tileable value noise with cells of sx by sy pixels."""
    gx, gy = max(1, N // sx), max(1, N // sy)
    g = rng.random((gy, gx))
    y, x = np.indices((N, N))
    u, v = x / sx, y / sy
    x0, y0 = u.astype(int), v.astype(int)
    fx, fy = u - x0, v - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = g[y0 % gy, x0 % gx] * (1 - fx) + g[y0 % gy, (x0 + 1) % gx] * fx
    b = g[(y0 + 1) % gy, x0 % gx] * (1 - fx) + g[(y0 + 1) % gy, (x0 + 1) % gx] * fx
    return a * (1 - fy) + b * fy


def grain(seed, tones, weights=None, sx=4, sy=4, rough=0.5):
    """Tones laid out by the rank of a noise field, so coverage is exact."""
    rng = np.random.default_rng(seed)
    f = noise(rng, sx, sy) * (1 - rough) + rng.random((N, N)) * rough
    if sx > 2:
        f += noise(rng, max(1, sx // 2), max(1, sy // 2)) * (1 - rough) * .6
    order = f.reshape(-1).argsort().argsort() / (N * N)
    w = np.cumsum(weights or [1] * len(tones)) / np.sum(weights or [1] * len(tones))
    pick = np.searchsorted(w, order, side="right").clip(0, len(tones) - 1).reshape(N, N)
    out = np.zeros((N, N, 4), float)
    out[..., :3] = np.array([rgb(t) for t in tones])[pick]
    out[..., 3] = 255
    return out


def put(name, img):
    index[name] = len(layers)
    layers.append(np.clip(img, 0, 255).astype(np.uint8))
    return name


def stencil(img, art, colors, ox=0, oy=0):
    """Paint rows of characters; '.' leaves the pixel alone."""
    for y, row in enumerate(art):
        for x, c in enumerate(row):
            if c in colors:
                px = colors[c]
                img[(oy + y) % N, (ox + x) % N, :3] = rgb(px)
                img[(oy + y) % N, (ox + x) % N, 3] = 255
    return img


def empty():
    return np.zeros((N, N, 4), float)


STONE = ["#74777a", "#7d8083", "#85888a", "#8e9092"]
DEEP = ["#3c3f45", "#46494f", "#4f5258", "#595c61"]
DIRT = ["#6b4a33", "#79553b", "#865f43", "#946c4e"]


def stone(seed=1):
    return grain(seed, STONE, [2, 4, 4, 2], 8, 2, .35)


def deepslate(seed=2):
    t = grain(seed, DEEP, [3, 4, 3, 1], 8, 2, .28)
    t[[3, 4, 9, 14], ::, :3] *= .93
    return t


put("stone", stone())
put("deepslate", deepslate())
put("deepslate_top", grain(3, DEEP, [2, 4, 4, 1], 4, 4, .5))
put("dirt", grain(4, DIRT, [2, 4, 4, 1], 4, 4, .62))
# Grass: greys that the biome colour turns green.
g = grain(5, ["#b3b3b3", "#c4c4c4", "#d4d4d4", "#e6e6e6"], [2, 4, 4, 2], 4, 4, .6)
g[..., 3] = 128
put("grass_top", g)
side = grain(4, DIRT, [2, 4, 4, 1], 4, 4, .62)
rng = np.random.default_rng(6)
for x in range(N):
    depth = 4 + int(rng.integers(0, 4)) + (2 if x % 5 == 0 else 0)
    side[:depth, x, :3] = g[:depth, x, :3]
    side[:depth, x, 3] = 128
    side[depth, x, :3] *= .78
put("grass_side", side)
put("sand", grain(7, ["#d8c594", "#dfcfa0", "#e6d8ad", "#eee2bd"], [2, 4, 4, 2], 8, 4, .6))
s = grain(8, ["#ccb780", "#d6c38f", "#dfcf9f"], [2, 4, 3], 8, 2, .3)
s[[0, 7, 8, 15], :, :3] *= .93
put("sandstone", s)
put("gravel", grain(9, ["#6d6966", "#7f7b78", "#918c88", "#a39d98", "#857468"], [2, 3, 3, 2, 1], 2, 2, .4))
put("clay", grain(10, ["#949db0", "#9ca5b7", "#a6aebf"], [2, 4, 2], 8, 4, .35))
put("granite", grain(11, ["#866253", "#927060", "#9f7d6c", "#ae8f7f"], [2, 4, 3, 1], 4, 4, .7))
put("diorite", grain(12, ["#93969a", "#a5a8ab", "#b3b6b8", "#c3c5c7"], [2, 3, 4, 3], 4, 4, .7))
put("andesite", grain(13, ["#777a78", "#838684", "#8f918f", "#9b9d9a"], [2, 4, 4, 1], 4, 4, .65))
put("tuff", grain(14, ["#5c5f58", "#686b63", "#74776f", "#81837a"], [2, 4, 3, 1], 4, 2, .55))
put("calcite", grain(15, ["#d2d4ce", "#dfe0db", "#e9eae6", "#f2f3ef"], [2, 4, 4, 2], 4, 4, .5))
put("smooth_basalt", grain(16, ["#3f4046", "#494a51", "#54555c"], [3, 4, 2], 8, 4, .4))
put("bedrock", grain(17, ["#26272a", "#3e4044", "#5f6266", "#898c8f"], [3, 3, 3, 2], 4, 4, .45))
c = grain(18, STONE, [2, 3, 3, 2], 4, 4, .3)
for x0, y0, w, h in ((0, 0, 6, 5), (7, 1, 5, 4), (13, 3, 5, 5), (3, 6, 6, 5), (10, 7, 5, 5), (0, 12, 6, 4), (7, 12, 6, 4)):
    for i in range(w):
        c[y0 % N, (x0 + i) % N, :3] *= 1.13
        c[(y0 + h - 1) % N, (x0 + i) % N, :3] *= .72
    for j in range(h):
        c[(y0 + j) % N, (x0 + w - 1) % N, :3] *= .74
put("cobblestone", c)
m = c.copy()
moss = grain(19, ["#5d7a33", "#6b8a3b", "#7b9a47"], None, 4, 4, .5)
mask = noise(np.random.default_rng(20), 4, 4) > .52
m[mask] = moss[mask]
put("mossy_cobblestone", m)
put("moss", grain(21, ["#55732e", "#637f35", "#71903e", "#83a34c"], [2, 4, 4, 1], 4, 4, .55))
put("magma", grain(22, ["#43211b", "#5c2a1e", "#8d3a1c", "#e0701f", "#ffbd4a"], [5, 4, 2, 2, 1], 4, 4, .3))
put("dripstone", grain(23, ["#735b4d", "#806657", "#8e7363", "#9c8271"], [2, 4, 3, 1], 2, 8, .35))
put("amethyst", grain(24, ["#6f4aa0", "#855fb9", "#9d78cf", "#bd9ce6", "#dcc6f7"], [2, 4, 4, 2, 1], 4, 4, .35))
sc = grain(25, ["#071a20", "#0b252d", "#0f323b", "#16505a"], [5, 4, 2, 1], 4, 4, .5)
for x, y in ((3, 2), (11, 5), (6, 9), (13, 12), (2, 13), (8, 14)):
    sc[y, x, :3] = rgb("#2fc4c9")
    sc[y, (x + 1) % N, :3] = rgb("#1b8a93")
put("sculk", sc)
put("raw_copper", grain(26, ["#8a4a35", "#a65f43", "#c07552", "#6a9c80"], [2, 4, 3, 1], 4, 4, .4))
put("raw_iron", grain(27, ["#9a7a64", "#b3917a", "#caa98f", "#dcc1a8"], [2, 4, 3, 1], 4, 4, .4))
sp = grain(28, ["#1a2a35", "#22343f"], None, 4, 4, .5)
for k in range(0, N, 5):
    sp[k, :, :3] = rgb("#405766")
    sp[:, k, :3] = rgb("#4c6677")
put("spawner", sp)

# Ores: nuggets with a lit upper left and a shaded lower right edge.
NUGGETS = [((3, 2), ["ab.", "bbc", ".cc"]), ((10, 1), ["abb.", ".bcc"]), ((7, 6), ["aab.", "abbc", ".bcc"]),
           ((1, 9), ["ab", "bc", "cc"]), ((11, 10), [".ab", "abc", "bc."]), ((5, 13), ["abb", ".cc"])]
ORES = {
    "coal": ("#474a4d", "#2b2d30", "#1b1c1f"), "copper": ("#f0a27d", "#cc7450", "#5da283"),
    "iron": ("#f0d3bd", "#d8ad90", "#a87d63"), "gold": ("#fff3a1", "#f3cb45", "#c08a1f"),
    "redstone": ("#ff8a70", "#e3311f", "#97140f"), "lapis": ("#7fa3f2", "#345fc4", "#1c3a86"),
    "diamond": ("#d5fbf6", "#5fded4", "#2b9c9b"), "emerald": ("#b4f7c5", "#2ecb68", "#128044"),
}
for k, (ore, (a, b, cc)) in enumerate(ORES.items()):
    for base, fn in (("", stone), ("deepslate_", deepslate)):
        t = fn()
        for j, ((x, y), art) in enumerate(NUGGETS):
            stencil(t, art, {"a": a, "b": b, "c": cc}, x + (k * 3 + j) % 3, y + (k * 5 + j * 2) % 3)
        put(f"{base}{ore}_ore", t)


def bark(seed, tones, lines):
    t = grain(seed, tones, None, 1, 8, .25)
    t[:, lines, :3] *= .8
    return t


def rings(seed, wood, edge):
    t = grain(seed, wood, None, 4, 4, .4)
    y, x = np.indices((N, N))
    r = np.maximum(abs(x - 7.5), abs(y - 7.5))
    t[(r.astype(int) % 3 == 1), :3] *= .87
    e = grain(seed + 1, edge, None, 2, 2, .5)
    t[r > 7] = e[r > 7]
    return t


put("oak_log", bark(30, ["#5e472c", "#6d5434", "#7c603d"], [2, 6, 11, 14]))
put("oak_top", rings(31, ["#a98654", "#b89362", "#c4a270"], ["#5e472c", "#6d5434"]))
b = grain(32, ["#d9d8d0", "#e4e3dc", "#eeede7"], None, 8, 4, .4)
for y, x, w in ((1, 2, 4), (4, 9, 5), (7, 0, 3), (9, 5, 4), (12, 11, 5), (14, 3, 3)):
    b[y, [(x + i) % N for i in range(w)], :3] = rgb("#3b3a35")
put("birch_log", b)
put("birch_top", rings(33, ["#c3b07b", "#cfbd89", "#dac999"], ["#d9d8d0", "#4a4942"]))
put("spruce_log", bark(34, ["#35241a", "#422e20", "#4f3828"], [1, 5, 8, 13]))
put("spruce_top", rings(35, ["#775637", "#856140", "#926c49"], ["#35241a", "#422e20"]))
put("cherry_log", bark(36, ["#33202a", "#402935", "#4f3441"], [3, 7, 12]))
put("cherry_top", rings(37, ["#d99f9a", "#e3aea7", "#ecbdb6"], ["#33202a", "#402935"]))
bn = grain(38, ["#c98f35", "#dba244", "#ecb95a"], None, 8, 2, .3)
stencil(bn, ["dddddddd", "dkkkkkkd", "dddddddd"], {"d": "#8a5a1d", "k": "#2b1b0c"}, 4, 7)
put("bee_nest", bn)


def leaves(seed, tones, holes=.2, petals=None):
    """Leaf clumps: rounded blobs lit from above, with gaps between them."""
    r = np.random.default_rng(seed)
    t = empty()
    base = rgb(tones[0]) * .72
    t[..., :3], t[..., 3] = base, 255
    f = noise(r, 4, 4) * .6 + r.random((N, N)) * .4
    t[f < np.quantile(f, holes), 3] = 0
    for _ in range(30):
        x, y = r.integers(0, N, 2)
        tone = tones[int(r.integers(0, len(tones)))]
        for dx, dy, k in ((0, 0, 1.12), (1, 0, 1.), (0, 1, .92), (1, 1, .8), (-1, 0, .95)):
            t[(y + dy) % N, (x + dx) % N, :3] = np.minimum(255, rgb(tone) * k)
            t[(y + dy) % N, (x + dx) % N, 3] = 255
    if petals:
        for _ in range(9):
            x, y = r.integers(0, N, 2)
            t[y, x, :3], t[y, x, 3] = rgb(petals), 255
    return t


def dense(img):
    """The same leaves without holes, for the cube behind the loose leaves."""
    o = img.copy()
    o[o[..., 3] == 0, :3] *= .8
    o[..., 3] = 255
    return o


for name, tones, petals in (
    ("oak", ["#3f6b26", "#4d7d2e", "#5c8f38", "#6da345"], None),
    ("birch", ["#5a8038", "#6b9443", "#7ca850", "#90bb60"], None),
    ("spruce", ["#2c4d35", "#365c3f", "#416b4a", "#4d7a55"], None),
    ("cherry", ["#d988ae", "#e79fc0", "#f1b7d1", "#f9cfe1"], "#fff0f6"),
    ("azalea", ["#4f6e2b", "#5f8033", "#71933e"], None),
    ("azalea_flower", ["#4f6e2b", "#5f8033", "#71933e"], "#e07ad0"),
):
    lv = leaves(40 + len(name) * 3, tones, .22, petals)
    put(f"{name}_leaves", dense(lv))
    put(f"{name}_loose", lv)


def blades(seed, count, height, tones, tint=False):
    r = np.random.default_rng(seed)
    t = empty()
    for k in range(count):
        x = float(r.integers(1, 15))
        lean = (r.random() - .5) * .7
        h = int(height * (.55 + .45 * r.random()))
        for j in range(h):
            px = int(round(x + lean * j * j / max(6, h))) % N
            tone = rgb(tones[min(len(tones) - 1, int(j / max(1, h) * len(tones)))])
            t[N - 1 - j, px, :3], t[N - 1 - j, px, 3] = tone, 255
    return t


GREY = ["#8f8f8f", "#b0b0b0", "#cfcfcf", "#eeeeee"]
put("short_grass", blades(50, 13, 11, GREY))
put("tall_grass_bottom", blades(51, 15, 16, GREY[:3]))
put("tall_grass_top", blades(52, 9, 12, GREY[1:]))
fern = empty()
for j in range(13):
    w = max(1, int(6 * np.sin((j + 2) / 15 * np.pi)))
    for x in range(8 - w, 8 + w + 1):
        if (x + j) % 2 == 0 or x == 8:
            fern[15 - j, x, :3], fern[15 - j, x, 3] = rgb(GREY[min(3, j // 4)]), 255
put("fern", fern)
put("kelp", blades(53, 5, 16, ["#3b5f22", "#4d7a2b", "#639235"]))
put("seagrass", blades(54, 11, 12, ["#1f5a34", "#2c7543", "#3f9156"]))
put("vines", blades(55, 9, 16, ["#4b6d2a", "#5b8033", "#6e933f"])[::-1])
gb = blades(56, 6, 15, ["#50702c", "#64873a"])[::-1]
for x, y in ((3, 6), (9, 10), (12, 4), (6, 13)):
    gb[y:y + 2, x:x + 2, :3], gb[y:y + 2, x:x + 2, 3] = rgb("#ffb545"), 255
put("glow_berries", gb)
cane = empty()
for x in (3, 7, 12):
    cane[:, x:x + 2, :3], cane[:, x:x + 2, 3] = rgb("#86b45a"), 255
    cane[::5, x:x + 2, :3] = rgb("#5d8a3b")
put("sugar_cane", cane)


def flower(petal, core, art, stem="#4a7a2c", h=8, x=6):
    t = empty()
    t[N - h:, x + 1, :3], t[N - h:, x + 1, 3] = rgb(stem), 255
    t[N - 3, x - 1:x + 1, :3], t[N - 3, x - 1:x + 1, 3] = rgb("#5e9238"), 255
    t[N - 4, x + 2:x + 4, :3], t[N - 4, x + 2:x + 4, 3] = rgb("#5e9238"), 255
    dark = "#%02x%02x%02x" % tuple(int(v * .8) for v in rgb(petal))
    return stencil(t, art, {"p": petal, "c": core, "d": dark}, x - 1, N - h - len(art) + 1)


TULIP = ["p.p.p", "ppppp", "dpppd", ".ddd."]
DAISY = [".ppp.", "ppcpp", ".pdp."]
PUFF = [".ppp.", "ppppp", "pdppd", ".ddd."]
for name, petal, core, art in (
    ("dandelion", "#ffd83c", "#e8a81c", DAISY), ("poppy", "#dc3527", "#2b1210", DAISY),
    ("azure_bluet", "#f2f5ee", "#f2d95b", DAISY), ("oxeye_daisy", "#f4f4f0", "#f0c93c", DAISY),
    ("cornflower", "#4b6fdc", "#2b3f9b", DAISY), ("red_tulip", "#d93a2b", "#a02318", TULIP),
    ("orange_tulip", "#ea8b32", "#b8611b", TULIP), ("pink_tulip", "#efb0d0", "#c97fa8", TULIP),
    ("white_tulip", "#eef0ea", "#c5cbbf", TULIP), ("lily_of_the_valley", "#f6f8f4", "#cfd6ca", PUFF),
):
    put(name, flower(petal, core, art))
bushy = leaves(60, ["#3f6b26", "#4d7d2e", "#5c8f38"], .45)
for nm, col in (("lilac", "#c79ad6"), ("peony", "#eeb6d8"), ("rose_bush", "#cf2f2a"), ("bush", None)):
    t = bushy.copy()
    t[:3, :, 3] = 0
    if col:
        r = np.random.default_rng(len(nm))
        for _ in range(8):
            x, y = r.integers(1, 14), r.integers(2, 12)
            t[y:y + 2, x:x + 2, :3], t[y:y + 2, x:x + 2, 3] = rgb(col), 255
            t[y + 1, x + 1, :3] *= .8
    put(nm, t)
cl = empty()
for x, h, w in ((3, 7, 2), (7, 12, 3), (12, 8, 2)):
    for j in range(h):
        ww = w if j < h - 3 else 1
        cl[15 - j, x:x + ww, :3] = rgb(["#8a63c4", "#a981dd", "#d3b7f5"][min(2, j * 3 // h)])
        cl[15 - j, x:x + ww, 3] = 255
put("amethyst_cluster", cl)
dr = empty()
for j in range(16):
    w = max(1, int((15 - j) / 4) + 1)
    dr[j, 8 - w:8 + w, :3], dr[j, 8 - w:8 + w, 3] = rgb("#80675a") * (1.1 - .3 * (j % 3 == 0)), 255
put("pointed_dripstone_down", dr)
put("pointed_dripstone_up", dr[::-1].copy())


def scatter(seed, colors, count, size=2):
    r = np.random.default_rng(seed)
    t = empty()
    for _ in range(count):
        x, y = r.integers(0, N, 2)
        cc = rgb(colors[int(r.integers(0, len(colors)))])
        for dx in range(size):
            for dy in range(size):
                t[(y + dy) % N, (x + dx) % N, :3] = cc * (1 - .1 * (dx + dy))
                t[(y + dy) % N, (x + dx) % N, 3] = 255
    return t


put("pink_petals", scatter(61, ["#f4b9d4", "#f9d3e4", "#e79fc0"], 20))
put("wildflowers", scatter(62, ["#ffd84c", "#fff0a0", "#ffffff"], 12))
put("leaf_litter", scatter(63, ["#8a5f35", "#a3743f", "#73492a", "#b98a4d"], 24))
put("moss_carpet", grain(21, ["#55732e", "#637f35", "#71903e", "#83a34c"], [2, 4, 4, 1], 4, 4, .55))

# Copper in the four stages it goes through as it weathers.
for k, (nm, tones) in enumerate((
    ("copper", ["#b85f41", "#c76d4c", "#d57c59", "#e39270"]),
    ("copper_exposed", ["#93705c", "#a17e69", "#ab8c76", "#b2806a"]),
    ("copper_weathered", ["#5b8a70", "#669a7c", "#73a888", "#8a8f73"]),
    ("copper_oxidized", ["#449078", "#4e9f86", "#5bb097", "#6dc0a7"]),
)):
    t = grain(70 + k, tones, [2, 4, 4, 1], 8, 4, .4)
    t[0, :, :3] *= 1.14
    t[:, 0, :3] *= 1.08
    t[15, :, :3] *= .74
    t[:, 15, :3] *= .8
    t[8, :, :3] *= .9
    put(nm, t)
pl = grain(75, ["#9c7a49", "#ab8855", "#b99662"], None, 8, 1, .3)
pl[[3, 7, 11, 15], :, :3] *= .74
for y, x in ((1, 5), (5, 12), (9, 3), (13, 9)):
    pl[y - 1:y + 2, x, :3] *= .8
put("planks", pl)
la = grain(76, ["#fff3b8", "#ffd873", "#ffb83d", "#e88f22"], [2, 3, 3, 1], 4, 4, .3)
la[[0, 15], :, :3] = la[:, [0, 15], :3] = rgb("#5b4630")
put("lantern", la)
ch = grain(77, ["#8a5f2c", "#9a6c35", "#ab7a3f"], None, 8, 2, .3)
ch[[0, 15], :, :3] = rgb("#3a2712")
ch[:, [0, 15], :3] = rgb("#3a2712")
ch[6, :, :3] = rgb("#3a2712")
stencil(ch, ["kk", "ww", "kk"], {"k": "#55575b", "w": "#c9ccd0"}, 7, 5)
put("chest", ch)
put("lava", grain(78, ["#c33d0c", "#e25a10", "#f58420", "#ffb43c", "#ffe07a"], [2, 4, 4, 3, 1], 8, 8, .16))
put("water", grain(79, ["#3f74c8", "#467dd0", "#4e87d8"], None, 8, 4, .3))

# Shapes: 0 nothing, 1 full block, 2 leaves, 3 crossed quads, 4 flat on the
# ground, 5 water, 6 lava, 7 crossed quads under water.
AIR, CUBE, LEAF, CROSS, FLAT, WATER, LAVA, PLANT_WATER = range(8)
blocks = [dict(name="air", shape=AIR, faces=[0, 0, 0], light=0, tint=0)]


def block(name, shape, top, side=None, bottom=None, light=0, tint=0):
    side, bottom = side or top, bottom or top
    blocks.append(dict(name=name, shape=shape, faces=[index[top], index[side], index[bottom]], light=light, tint=tint))


for n in ("stone", "dirt", "sand", "sandstone", "gravel", "clay", "granite", "diorite", "andesite", "tuff", "calcite",
          "smooth_basalt", "bedrock", "cobblestone", "mossy_cobblestone"):
    block(n, CUBE, n)
block("deepslate", CUBE, "deepslate_top", "deepslate", "deepslate_top")
block("grass_block", CUBE, "grass_top", "grass_side", "dirt")
block("moss_block", CUBE, "moss")
block("magma_block", CUBE, "magma", light=3)
block("dripstone_block", CUBE, "dripstone")
block("amethyst_block", CUBE, "amethyst", light=2)
block("sculk", CUBE, "sculk", light=1)
block("raw_copper_block", CUBE, "raw_copper")
block("raw_iron_block", CUBE, "raw_iron")
block("spawner", CUBE, "spawner")
block("chest", CUBE, "planks", "chest")
block("bee_nest", CUBE, "bee_nest")
for ore in ORES:
    block(f"{ore}_ore", CUBE, f"{ore}_ore")
    block(f"deepslate_{ore}_ore", CUBE, f"deepslate_{ore}_ore")
for w in ("oak", "birch", "spruce", "cherry"):
    block(f"{w}_log", CUBE, f"{w}_top", f"{w}_log", f"{w}_top")
    block(f"{w}_leaves", LEAF, f"{w}_leaves", f"{w}_loose")
block("azalea", LEAF, "azalea_leaves", "azalea_loose")
block("flowering_azalea", LEAF, "azalea_flower_leaves", "azalea_flower_loose")
for n in ("short_grass", "fern"):
    block(n, CROSS, n, tint=1)
block("tall_grass_lower", CROSS, "tall_grass_bottom", tint=1)
block("tall_grass_upper", CROSS, "tall_grass_top", tint=1)
for n in ("dandelion", "poppy", "azure_bluet", "oxeye_daisy", "cornflower", "red_tulip", "orange_tulip", "pink_tulip",
          "white_tulip", "lily_of_the_valley", "lilac", "peony", "rose_bush", "bush", "sugar_cane", "amethyst_cluster",
          "pointed_dripstone_up", "pointed_dripstone_down"):
    block(n, CROSS, n, light=5 if n == "amethyst_cluster" else 0)
block("vines", CROSS, "vines")
block("cave_vines", CROSS, "glow_berries", light=14)
for n in ("pink_petals", "wildflowers", "leaf_litter", "moss_carpet"):
    block(n, FLAT, n)
block("water", WATER, "water")
block("lava", LAVA, "lava", light=15)
block("kelp", PLANT_WATER, "kelp")
block("seagrass", PLANT_WATER, "seagrass")
for n in ("copper", "copper_exposed", "copper_weathered", "copper_oxidized", "planks"):
    block(n, CUBE, n)
block("lantern", CUBE, "lantern", light=15)

out = ROOT / "site/public/world"
out.mkdir(parents=True, exist_ok=True)
(ROOT / "site/src/world").mkdir(parents=True, exist_ok=True)
(out / "textures.bin").write_bytes(np.stack(layers).tobytes())
(ROOT / "site/src/world/blocks.json").write_text(json.dumps(
    {"layers": len(layers), "layerNames": list(index), "blocks": blocks}, separators=(",", ":")) + "\n")
S = 5
cols = 16
rows = -(-len(layers) // cols)
sheet = np.full((rows * (N * S + 6), cols * (N * S + 6), 3), 210, np.uint8)
for k, t in enumerate(layers):
    t = t.astype(float)
    c3 = t[..., :3].copy()
    c3[t[..., 3] == 128] *= np.array([.49, .74, .32])
    c3[t[..., 3] == 0] = 210
    y, x = k // cols * (N * S + 6), k % cols * (N * S + 6)
    sheet[y:y + N * S, x:x + N * S] = np.kron(c3, np.ones((S, S, 1)))
Image.fromarray(sheet).save(ROOT / ".cache/textures.png")
print(len(layers), "textures,", len(blocks), "blocks")
