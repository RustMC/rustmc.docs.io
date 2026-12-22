"""Find a flight path through the real caves for "Fly through the caves".

Why computed: nobody dug these caves, so the way has to be found between the
walls. It is the cheapest path through the air that keeps its distance from
rock, by way of the halls worth seeing, then smoothed as far as there is room.

Reads .cache/world_u8.npy; writes site/src/world/flight.json.
"""
import json
from pathlib import Path

import numpy as np
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

ROOT = Path(__file__).resolve().parent.parent
# x, y, z on the page. The halls have no opening at the surface, so the way in
# is on the west of the cut face, and out through the cavern of the miners.
ENTRY = (-59, -20, 197)
BEFORE = [(-20, 128, 330), (-62, 84, 290), (ENTRY[0] + 14, 20, 262), (ENTRY[0] + 4, ENTRY[1] + 6, 226)]
STOPS = [ENTRY, (-101, 2, 81), (-17, -7, 76), (67, -16, 37), (87, 1, -28), (142, 2, -8), (132, -21, 49),
         (187, -17, 82), (188, -9, 147), (141, -9, 189), (122, -5, 190), (118, -2, 197)]
OUTSIDE = [(116, 0, 212), (108, 10, 236), (92, 34, 268)]
STEP = 2
HALF, MIN_Y = 200, -64

world = np.load(ROOT / ".cache/world_u8.npy")
table = json.loads((ROOT / "site/src/world/blocks.json").read_text())["blocks"]
wall = np.array([b["shape"] in (1, 2) or b["name"] in ("water", "lava") for b in table])[world]
padded = np.pad(wall, 1, constant_values=True)
padded[-1] = False
padded[:, -1] = False  # the cut face is open
room = ndimage.distance_transform_edt(~padded).astype(np.float32)[1:-1, 1:-1, 1:-1]


def index(p):
    return np.array([(p[1] - MIN_Y), p[2] + HALF, p[0] + HALF])


low, high = np.array([0, 100, 0]), np.array([110, 400, 400])
grid = room[low[0]:high[0]:STEP, low[1]:high[1]:STEP, low[2]:high[2]:STEP]
free = grid >= 1.7
number = np.full(grid.shape, -1)
number[free] = np.arange(free.sum())
spots = np.argwhere(free)
rows, cols, costs = [], [], []
for dy in (-1, 0, 1):
    for dz in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if (dy, dz, dx) <= (0, 0, 0):
                continue
            to = spots + (dy, dz, dx)
            ok = ((to >= 0) & (to < grid.shape)).all(1)
            a, b = spots[ok], to[ok]
            ok = free[tuple(b.T)]
            a, b = a[ok], b[ok]
            tight = np.minimum(grid[tuple(a.T)], grid[tuple(b.T)])
            rows.append(number[tuple(a.T)])
            cols.append(number[tuple(b.T)])
            costs.append(np.linalg.norm((dy, dz, dx)) * (1 + 14 / (tight - .7) ** 2))
n = len(spots)
graph = coo_matrix((np.concatenate(costs), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)).tocsr()


def nearest(p):
    return int(np.argmin(np.linalg.norm(spots * STEP + low - index(p), axis=1)))


ends = [nearest(p) for p in STOPS]
way = []
for a, b in zip(ends, ends[1:]):
    distance, before = dijkstra(graph, directed=False, indices=a, return_predecessors=True)
    if not np.isfinite(distance[b]):
        raise SystemExit(f"no way from {spots[a] * STEP + low} to {spots[b] * STEP + low}")
    leg = [b]
    while leg[-1] != a:
        leg.append(int(before[leg[-1]]))
    way += leg[::-1][1 if way else 0:]
line = (spots[way] * STEP + low).astype(float) + .5
line = np.concatenate([[index(p) for p in BEFORE], line, [index(p) for p in OUTSIDE]])


def even(points, gap):
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    at = np.linspace(0, along[-1], max(2, round(along[-1] / gap)))
    return np.stack([np.interp(at, along, points[:, k]) for k in range(3)], 1), along[-1]


def space(points):
    """Room around each point; in front of the cut face there is plenty."""
    found = ndimage.map_coordinates(room, np.clip(points - .5, 0, np.array(room.shape)[:, None].T - 1.001).T, order=1)
    return np.where(points[:, 1] > 401, 9., found)


line, _ = even(line, 1.5)
slope = np.gradient(room)
for _ in range(500):
    calm = line.copy()
    calm[1:-1] = line[1:-1] * .4 + (line[:-2] + line[2:]) * .3
    at = np.clip(calm - .5, 0, np.array(room.shape) - 1.001).T
    push = np.stack([ndimage.map_coordinates(s, at, order=1) for s in slope], 1)
    need = np.clip(3.4 - space(calm), 0, 1)[:, None]
    calm[1:-1] += (push * need * .5)[1:-1]
    # Never trade room away below what the camera needs.
    fits = space(calm) >= np.minimum(1.8, space(line))
    line[fits] = calm[fits]
line, length = even(line, 3)
fine, _ = even(line, .5)
worst = np.argsort(space(fine))[:3]
print("tightest at", [[int(v) for v in fine[i][[2, 0, 1]] - (HALF, -MIN_Y, HALF)] for i in worst])
print(f"{length:.0f} blocks long, least room {space(fine).min():.1f} blocks, {len(line)} points")
out = [[round(float(x - HALF), 1), round(float(y + MIN_Y), 1), round(float(z - HALF), 1)] for y, z, x in line]
(ROOT / "site/src/world/flight.json").write_text(json.dumps({"length": round(float(length)), "points": out}) + "\n")
