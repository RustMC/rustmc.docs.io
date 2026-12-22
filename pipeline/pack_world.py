#!/usr/bin/env python3
"""Turn a capture into the files the browser loads.

Why: the page needs one small byte per block instead of protocol state ids.
The terrain is kept exactly as RustMC sent it; the only thing added is the
RustMC sign on the hill, built like a player would build it.

Writes site/public/world/world.bin.gz (blocks as [y][z][x] bytes, then a
200x200 RGB grass colour map) and site/src/world/world.json (sizes, origin).
"""
import gzip, json, os
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ["RUSTMC_DATA"])  # see "Make the parts again" in README.md
HEIGHT = 240
d = np.load(ROOT / ".cache/world.npz")
states, biomes = d["states"][:HEIGHT], d["biomes"]
report = json.loads((DATA / "vanilla-data/reports/blocks.json").read_text())
table = json.loads((ROOT / "site/src/world/blocks.json").read_text())["blocks"]
ids = {b["name"]: i for i, b in enumerate(table)}

SAME = {"cave_air": "air", "void_air": "air", "infested_stone": "stone", "infested_deepslate": "deepslate",
        "budding_amethyst": "amethyst_block", "sculk_catalyst": "sculk", "sculk_sensor": "sculk", "sculk_shrieker": "sculk",
        "bubble_column": "water", "kelp_plant": "kelp", "tall_seagrass": "seagrass", "cave_vines_plant": "cave_vines",
        "vine": "vines", "large_fern": "fern", "large_amethyst_bud": "amethyst_cluster",
        "medium_amethyst_bud": "amethyst_cluster", "small_amethyst_bud": "amethyst_cluster", "sweet_berry_bush": "bush",
        "firefly_bush": "bush", "big_dripleaf": "moss_carpet", "small_dripleaf": "fern", "big_dripleaf_stem": "vines",
        # Thin wall growths and single mushrooms have no shape here.
        "sculk_vein": "air", "glow_lichen": "air", "spore_blossom": "air", "brown_mushroom": "air", "red_mushroom": "air"}
lookup = np.zeros(65536, np.uint8)
unknown = set()
for key, b in report.items():
    name = key[10:]
    for s in b["states"]:
        p = s.get("properties", {})
        n = SAME.get(name, name)
        if name in ("tall_grass",):
            n = f"tall_grass_{p['half']}"
        elif name == "pointed_dripstone":
            n = "pointed_dripstone_" + p["vertical_direction"]
        elif name in ("lilac", "peony", "rose_bush") and p.get("half") == "lower":
            n = "bush"
        if n in ids:
            lookup[s["id"]] = ids[n]
        elif (states == s["id"]).any() if s.get("default") else False:
            unknown.add(name)
print("not drawn:", unknown or "nothing")
world = lookup[states]

# The sign: seven rows per letter, four blocks per dot, standing on the ridge.
GLYPHS = {"R": ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
          "u": [".....", ".....", "#..#.", "#..#.", "#..#.", "#..#.", ".###."],
          "s": [".....", ".....", ".###.", "#....", ".##..", "...#.", "###.."],
          "t": [".....", ".#...", "###..", ".#...", ".#...", ".#...", "..#.."],
          "M": ["#...#", "##.##", "#.#.#", "#...#", "#...#", "#...#", "#...#"],
          "C": [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."]}
WIDTH = {"R": 5, "u": 4, "s": 4, "t": 3, "M": 5, "C": 5}
DOT = 4
solid = np.isin(world, [i for i, b in enumerate(table) if b["shape"] == 1])
top = HEIGHT - 1 - np.argmax(solid[::-1], 0)
span = (sum(WIDTH.values()) + 5) * DOT
best = max(((top[z, x:x + span].mean(), x, z) for z in range(120, 320, 4) for x in range(120, 280 - 0, 4) if x + span < 390))
_, x0, z0 = best
base = int(top[z0:z0 + DOT, x0:x0 + span].max()) + 7
rng = np.random.default_rng(3)
STAGES = [ids[n] for n in ("copper", "copper_exposed", "copper_weathered", "copper_oxidized")]
cx = x0
posts = []
for ch in "RustMC":
    for r, row in enumerate(GLYPHS[ch]):
        for k, c in enumerate(row):
            if c != "#":
                continue
            for dx in range(DOT):
                for dy in range(DOT):
                    x, y = cx + k * DOT + dx, base + (6 - r) * DOT + dy
                    # Green from the top, where rain lands, down to fresh copper.
                    age = (y - base) / (7 * DOT) * 3.1 + (x - x0) / span * .9 + rng.normal(0, .33) - .35
                    world[y, z0:z0 + DOT, x] = STAGES[int(np.clip(round(age), 0, 3))]
            if r == 6:
                posts.append(cx + k * DOT + 1)
    cx += (WIDTH[ch] + 1) * DOT
for x in posts:
    for px in (x, x + 1):
        for pz in (z0 + 1, z0 + 2):
            y = base - 1
            while y > 0 and not solid[y, pz, px]:
                world[y, pz, px] = ids["planks"]
                y -= 1

COLORS = {"plains": "#8fbb50", "forest": "#74ad45", "flower_forest": "#7db44a", "cherry_grove": "#a9cf62",
          "taiga": "#7da565", "birch_forest": "#86b355", "old_growth_birch_forest": "#86b355", "stony_shore": "#8aab62",
          "beach": "#97b95c"}
names = [str(n)[10:] for n in d["biome_names"]]
rgb = np.array([[int(COLORS.get(n, "#86b558")[i:i + 2], 16) for i in (1, 3, 5)] for n in names], float)
quart = np.minimum(top, 383)[::4, ::4] // 4
zz, xx = np.indices(quart.shape)
tint = np.kron(rgb[biomes[quart, zz, xx]], np.ones((2, 2, 1)))
k = np.exp(-np.linspace(-1.6, 1.6, 13) ** 2)
k /= k.sum()
for axis in (0, 1):
    tint = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 6, "edge"), k, "valid"), axis, tint)
patch = np.random.default_rng(9).random((26, 26))
from PIL import Image
patch = np.asarray(Image.fromarray((patch * 255).astype(np.uint8)).resize((200, 200), Image.BICUBIC), float) / 255
tint *= (.93 + .14 * patch)[..., None]

raw = world.tobytes() + np.clip(tint, 0, 255).astype(np.uint8).tobytes()
packed = gzip.compress(raw, 9, mtime=0)
(ROOT / "site/public/world/world.bin.gz").write_bytes(packed)
# The commit-independent facts the page shows about this world.
ground = [int(v) for v in np.percentile(top, [0, 50, 100])]
(ROOT / "site/src/world/world.json").write_text(json.dumps({
    "size": 400, "height": HEIGHT, "minY": -64, "originX": int(d["origin"][0]), "originZ": int(d["origin"][1]),
    "seed": int(d["seed"]), "version": "0.3.0", "chunks": 625, "sign": [int(x0), int(base), int(z0), span, 7 * DOT],
    "blocks": int((world != 0).sum())}, indent=1) + "\n")
np.save(ROOT / ".cache/world_u8.npy", world)
print("sign at", x0, base, z0, "span", span, "ridge", best[0], "ground", ground, "file", round(len(packed) / 1e6, 2), "MB")
