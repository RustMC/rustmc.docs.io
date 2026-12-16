"""Draws the site's ground textures: dirt, stone, deepslate and bedrock.

Why: the home page is a slice through a world, and the textures of the real
game belong to Mojang. These are drawn from random numbers and a few colours
chosen for this site.

    python3 scripts/make_tiles.py

Done: four tiles of 6x6 blocks, 16 pixels each, that repeat without a seam,
with a few ores in the rock. Not done: nothing known.
Writes static/tiles/*.png; the result is the same on every run.
"""

import random
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "static" / "tiles"
BLOCK = 16
BLOCKS = 6
SIZE = BLOCK * BLOCKS

# Shades from most to least common.
TILES = {
    "dirt": ["7b5638", "6d4b30", "87613f", "5f4029", "93704d"],
    "stone": ["777a78", "6d706e", "828583", "636664"],
    "deepslate": ["45474d", "3c3e44", "4f5157", "33353a"],
    "bedrock": ["2b2c30", "1c1d20", "3d3e43", "121315", "505157"],
}
# Ore colours and the blocks of the 6x6 tile that hold them.
ORES = {
    "stone": [((1, 1), ["26282a", "35383a"]), ((4, 3), ["c99a7c", "e0b696"])],
    "deepslate": [((2, 4), ["5fd6cf", "a8f0ea"]), ((5, 1), ["d7b53c", "f3dc76"])],
}


def rgb(value):
    return bytes.fromhex(value)


def blobs(rng, pixels, shades, count, spread):
    """Short horizontal runs, wrapped at the edges so the tile repeats."""
    for _ in range(count):
        x, y = rng.randrange(SIZE), rng.randrange(SIZE)
        shade = rgb(rng.choice(shades))
        for step in range(rng.randint(1, spread)):
            pixels[y % SIZE][(x + step) % SIZE] = shade


def ore(rng, pixels, block, shades):
    left, top = block[0] * BLOCK, block[1] * BLOCK
    for _ in range(5):
        x, y = left + rng.randint(2, 11), top + rng.randint(2, 11)
        for dx, dy, shade in ((0, 0, 1), (1, 0, 0), (0, 1, 0), (1, 1, 0)):
            pixels[y + dy][x + dx] = rgb(shades[shade])


def png(pixels):
    rows = b"".join(b"\0" + b"".join(row) for row in pixels)

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    header = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, shades in TILES.items():
        rng = random.Random(name)
        pixels = [[rgb(shades[0])] * SIZE for _ in range(SIZE)]
        spread = {"dirt": 2, "stone": 6, "deepslate": 8, "bedrock": 5}[name]
        blobs(rng, pixels, shades[1:], SIZE * SIZE // (spread + 1), spread)
        for block, colours in ORES.get(name, []):
            ore(rng, pixels, block, colours)
        (OUT / f"{name}.png").write_bytes(png(pixels))
    print(f"make_tiles: {len(TILES)} tiles in {OUT}")


if __name__ == "__main__":
    main()
