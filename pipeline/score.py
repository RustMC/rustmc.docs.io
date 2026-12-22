#!/usr/bin/env python3
"""Rank 256x256 windows of a capture by how much landscape they hold."""
import json, os, sys
from pathlib import Path
import numpy as np
DATA = Path(os.environ["RUSTMC_DATA"])  # see "Make the parts again" in README.md
B = json.loads((DATA / "vanilla-data/reports/blocks.json").read_text())
ids = lambda *n: np.array([s["id"] for k in n for s in B["minecraft:" + k]["states"]])
airs = ids("air", "cave_air", "void_air")
for f in sys.argv[1:]:
    d = np.load(f); st = d["states"]
    a = np.zeros(65536, bool); a[airs] = 1
    top = 383 - np.argmax(~a[st[::-1]], axis=0); zz, xx = np.indices(top.shape); t = st[top, zz, xx]
    sets = {k: np.isin(t, v) for k, v in dict(cherry=ids("cherry_leaves"), snow=ids("snow", "snow_block", "powder_snow"), water=ids("water"), stone=ids("stone", "calcite", "gravel"), tree=ids("spruce_leaves", "oak_leaves", "birch_leaves", "dark_oak_leaves", "jungle_leaves")).items()}
    best = []
    n = top.shape[0]
    for z in range(0, n - 255, 32):
        for x in range(0, n - 255, 32):
            w = np.s_[z:z + 256, x:x + 256]; h = top[w] - 64
            m = {k: v[w].mean() for k, v in sets.items()}
            s = (np.percentile(h, 98) - 63) / 100 + 6 * min(m["cherry"], .12) + 1.5 * min(m["snow"], .25) + 2 * min(m["water"], .25) + 1.5 * min(m["tree"], .2) + min(m["stone"], .2)
            best.append((s, x, z, int(h.max()), {k: round(float(v), 2) for k, v in m.items()}))
    print(f.split("/")[-1], d["origin"], *max(best, key=lambda b: b[0]))
