#!/usr/bin/env python3
"""Draw a shaded top-down map of a capture, to choose a landscape.
  python3 survey.py IN.npz OUT.png"""
import json, os, sys
from pathlib import Path
import numpy as np
from PIL import Image
DATA = Path(os.environ["RUSTMC_DATA"])  # see "Make the parts again" in README.md
d = np.load(sys.argv[1]); st = d["states"]
blocks = json.loads((DATA / "vanilla-data/reports/blocks.json").read_text())
name = {}
for n, b in blocks.items():
    for s in b["states"]: name[s["id"]] = n[10:]
C = {"grass_block":(110,160,70),"water":(60,105,190),"sand":(220,208,160),"stone":(125,125,125),"snow_block":(240,245,248),"snow":(240,245,248),"dirt":(130,95,65),"gravel":(135,130,128),"ice":(160,190,250),"packed_ice":(140,175,240),"cherry_leaves":(235,170,200),"spruce_leaves":(55,85,55),"birch_leaves":(125,160,90),"oak_leaves":(75,125,45),"dark_oak_leaves":(50,95,30),"jungle_leaves":(50,140,30),"acacia_leaves":(130,150,50),"podzol":(95,70,40),"terracotta":(150,92,66),"red_sand":(190,102,33),"mycelium":(110,95,105),"mud":(60,57,60),"moss_block":(90,110,45),"pale_oak_leaves":(150,155,150),"mangrove_leaves":(70,120,40),"orange_terracotta":(162,84,38),"calcite":(220,220,215),"granite":(150,105,88),"andesite":(135,136,136),"diorite":(190,190,190),"clay":(160,165,178),"coarse_dirt":(120,85,58),"powder_snow":(245,250,252),"pink_petals":(230,160,190),"oak_log":(100,80,50),"tuff":(108,109,102)}
rgb = np.array([C.get(name.get(i,"air"), (150,110,150)) for i in range(max(name)+1)], np.float32)
air = np.array([name.get(i,"air") in ("air","cave_air","void_air","short_grass","tall_grass","fern","large_fern") or "tulip" in name.get(i,"") for i in range(max(name)+1)])
solid = ~air[st]; top = 383 - np.argmax(solid[::-1], axis=0)
zz, xx = np.indices(top.shape); img = rgb[st[top, zz, xx]]
h = top.astype(np.float32); shade = 1 + np.clip((h - np.roll(h, 1, 0)) * .06 + (h - np.roll(h, 1, 1)) * .04, -.35, .3) + (h - 126) * .0016
Image.fromarray(np.clip(img * shade[..., None], 0, 255).astype(np.uint8)).save(sys.argv[2])
print(sys.argv[1], "height", top.min()-64, top.max()-64, np.percentile(top, 95)-64)
