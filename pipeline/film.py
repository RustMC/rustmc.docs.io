"""Render the film: a flight through the RustMC world from dawn to night.

Why: ray-traced light at 24 pictures a second is more than a browser can draw
live, so the best view of the world is a film. Also renders the short loops
at the top of the pages where the crabs live.

  blender -b -P pipeline/film.py -- [--fast] [--still N] SHOT[:FIRST-LAST] ...

Writes .cache/film/SHOT/0001.png and so on. Pictures that exist are skipped,
so a stopped run goes on where it was. pipeline/film.sh joins them.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scene import ROOT, SKIES, add_crab, back, cam, drift, paint, ripple, scene, set_haze, set_stars, sun, yz  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
fast = "--fast" in args
still = int(args[args.index("--still") + 1]) if "--still" in args else 0
names = [a for i, a in enumerate(args) if not a.startswith("--") and (i == 0 or args[i - 1] != "--still")]
FPS = 24


def mix(a, b, t):
    if isinstance(a, (tuple, list)):
        return tuple(mix(x, y, t) for x, y in zip(a, b))
    return a + (b - a) * t


def ease(t):
    return t * t * (3 - 2 * t)


def path(points, t):
    """A smooth curve through the points, t from 0 to 1."""
    n = len(points) - 1
    x = min(max(t, 0), 1) * n
    i = min(int(x), n - 1)
    f = x - i
    p = [Vector(points[min(max(k, 0), n)]) for k in (i - 1, i, i + 1, i + 2)]
    return .5 * (2 * p[1] + (p[2] - p[0]) * f + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * f * f + (3 * p[1] - p[0] - 3 * p[2] + p[3]) * f ** 3)


# Skies for the film; the day ones are shared with the pictures.
DAWN = dict(sun=(-.95, .17, .42), power=3.9, colour=(1, .62, .36), stops=[(1, .56, .28), (1, .70, .48), (.24, .48, .98)], fill=.85)
DUSK = dict(sun=(.95, .12, .30), power=3.6, colour=(1, .50, .24), stops=[(1, .46, .22), (1, .52, .38), (.16, .24, .66)], fill=.7)
MOON = dict(sun=(.45, .62, .5), power=.5, colour=(.62, .76, 1), stops=[(.08, .13, .27), (.045, .085, .21), (.010, .020, .075)], fill=.6)
DAY, GOLD = SKIES["day"], SKIES["gold"]


def sky(a, b=None, t=0., haze=.00085):
    s = {k: mix(a[k], (b or a)[k], t) if k != "stops" else [mix(x, y, t) for x, y in zip(a[k], (b or a)[k])] for k in a}
    sun.rotation_euler = yz(s["sun"]).to_track_quat("Z", "Y").to_euler()
    sun.data.energy, sun.data.color = s["power"], s["colour"]
    paint(s["stops"])
    back.inputs[1].default_value = s["fill"]
    # `haze` is the share of the light that one block of air swallows.
    set_haze(haze, s["stops"][0], s["fill"] * .8)


# Each shot: seconds, crabs, lamps, and what the camera and sky do at time t.
SHOTS = {
    # Low over the river at sunrise, towards the hill.
    "1-dawn": dict(seconds=6, crabs=[(-106, 100, 166, .6, 2.4, "walk", 0), (-98, 100, 158, .2, 2, "idle", 10)],
                   eye=[(-186, 78, 150), (-160, 80, 168), (-134, 88, 176), (-112, 98, 172)],
                   look=[(-60, 92, 60), (-40, 104, 60), (-24, 114, 70), (-6, 122, 80)], fov=(48, 44), sky=(DAWN, GOLD)),
    # Out of the cherry trees, up the letters to the crab on top.
    "2-sign": dict(seconds=6, crabs=[(42, 175, 106, .15, 6, "idle", 0), (-9, 124, 117, .25, 3.4, "idle", 30), (3, 124, 119, .1, 2.2, "walk", 6)],
                   eye=[(-24, 121.5, 140), (-4, 126, 146), (26, 144, 146), (52, 163.5, 134)],
                   look=[(-8, 120, 112), (4, 128, 104), (30, 148, 104), (42, 161.6, 105)], fov=(46, 40), sky=(GOLD, DAY), focus=True),
    # Back and up until the whole world hangs in the sky, while the day passes.
    "3-world": dict(seconds=8, crabs=[(42, 175, 106, .15, 6, "idle", 0)],
                    eye=[(60, 176, 176), (120, 214, 280), (190, 262, 400), (160, 250, 500)],
                    look=[(24, 146, 90), (10, 110, 60), (0, 66, 30), (0, 44, 40)], fov=(42, 42), sky=(DAY, DUSK), fly=60, haze=.00022),
    # Down the cut into the mine, where the crabs work by lamplight.
    "4-mine": dict(seconds=7, crabs=[(118, 0, 194, .5, 5, "mine", 0), (132, -2, 191, -.6, 4, "mine", 12), (122, -36, 192, .3, 5, "mine", 20), (-116, -44, 195, .6, 3.4, "mine", 6)],
                   lamps=[((112, 6, 216), 60000), ((140, -10, 212), 42000), ((126, -28, 210), 30000)],
                   eye=[(96, 84, 300), (108, 40, 282), (118, 4, 252), (121, -4, 226)],
                   look=[(70, 66, 196), (100, 24, 196), (122, -6, 192), (124, -5, 191)], fov=(46, 44), sky=(DUSK, MOON), dim=(1, .22), haze=.0004),
    # Night, and the sign by moonlight.
    "5-night": dict(seconds=5, crabs=[(42, 175, 106, .15, 6, "idle", 40)],
                    lamps=[((-46, 124, 122), 42000), ((8, 124, 124), 42000), ((58, 118, 122), 42000)],
                    eye=[(-70, 132, 236), (-52, 140, 250), (-34, 148, 262)],
                    look=[(6, 136, 96), (6, 138, 96), (6, 140, 96)], fov=(44, 42), sky=(MOON, MOON), stars=1.6),
}
# Loops for page heads, 2560 by 1280: the camera stands still, the crabs move.
LOOPS = {
    "progress": dict(frames=32, eye=(118, 2, 234), look=(108, -18, 188), fov=44, sky=DAY, dim=.16,
                     lamps=[((112, 6, 216), 60000), ((140, -10, 212), 42000), ((126, -28, 210), 30000)],
                     crabs=[(118, 0, 194, .5, 5, "mine", 0), (132, -2, 191, -.6, 4, "mine", 16), (122, -36, 192, .3, 5, "mine", 8)]),
    "blog": dict(frames=96, eye=(62, 167, 131), look=(33, 159.5, 109), fov=40, sky=GOLD, focus=31, crabs=[(42, 175, 106, .5, 6, "idle", 0)]),
    "download": dict(frames=96, eye=(1, 122.5, 140), look=(-18, 117.5, 112), fov=40, sky=DAY, focus=27,
                     crabs=[(-9, 124, 117, .25, 3.4, "idle", 0), (3, 124, 119, .1, 2.2, "idle", 30), (-20, 124, 111, .5, 2.4, "idle", 60)]),
}


def aim(eye, look, fov, focus=None):
    cam.location = yz(eye)
    cam.rotation_euler = (yz(look) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.angle_y = math.radians(fov)
    cam.data.dof.use_dof = focus is not None
    if focus is not None:
        cam.data.dof.focus_distance = focus
        cam.data.dof.aperture_fstop = .06


def lamp(place, power):
    o = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "POINT"))
    o.data.energy, o.data.color, o.data.shadow_soft_size = power, (1, .62, .28), .8
    o.location = yz(place)
    scene.collection.objects.link(o)
    return o


scene.render.fps = FPS
scene.cycles.samples = 16 if fast else 24
scene.cycles.adaptive_threshold = .03
for name in names:
    name, _, part = name.partition(":")
    shot = SHOTS.get(name) or LOOPS[name]
    loop = name in LOOPS
    total = shot["frames"] if loop else shot["seconds"] * FPS
    first, last = (int(v) for v in part.split("-")) if part else (1, total)
    set_stars(shot.get("stars", 0))
    crabs = [add_crab(*c[:6], 0, start=c[6]) for c in shot["crabs"]]
    lamps = [lamp(*v) for v in shot.get("lamps", [])]
    powers = [v[1] for v in shot.get("lamps", [])]
    folder = ROOT / ".cache/film" / (name + ("-fast" if fast else ""))
    folder.mkdir(parents=True, exist_ok=True)
    w, h = (2560, 1280) if loop else (3840, 2160)
    scene.render.resolution_x, scene.render.resolution_y = (w * 2 // 5, h * 2 // 5) if fast else (w, h)
    for f in range(first, last + 1, still or 1):
        out = folder / f"{f:04}.png"
        if out.exists() and not fast:
            continue
        t = (f - 1) / total
        if loop:
            sky(shot["sky"])
            set_haze(0)
            aim(shot["eye"], shot["look"], shot["fov"], shot.get("focus"))
            dim = shot.get("dim", 1)
            # Two slow waves that both end where they began.
            flicker = 1 + .07 * math.sin(2 * math.pi * t * 3) + .05 * math.sin(2 * math.pi * t * 7)
        else:
            s = ease(t) * .8 + t * .2
            eye, look = path(shot["eye"], s), path(shot["look"], s)
            sky(*shot["sky"], s, shot.get("haze", .00085))
            aim(eye, look, mix(*shot["fov"], s), (eye - look).length if shot.get("focus") else None)
            dim = mix(*shot.get("dim", (1, 1)), s)
            drift.location.x = shot.get("fly", 10) * t
            ripple.default_value = f * .035
            flicker = 1 + .06 * math.sin(f * .9) + .05 * math.sin(f * 2.3)
        sun.data.energy *= dim
        back.inputs[1].default_value *= dim
        for o, power in zip(lamps, powers):
            o.data.energy = power * flicker
        scene.frame_set(f)
        scene.render.filepath = str(out)
        bpy.ops.render.render(write_still=True)
    print("done", name, flush=True)
    for o in lamps + [o for c in crabs for o in c]:
        bpy.data.objects.remove(o)
