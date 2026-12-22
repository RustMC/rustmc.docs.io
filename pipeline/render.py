"""Ray-trace pictures of the RustMC world with Blender's Cycles.

Why: every page has its own view of the same world. These are the pictures,
lit properly, for the page heads and for link previews.

  blender -b -P pipeline/render.py -- [--fast | --depth] [NAME ...]

With --depth it writes NAME-depth.png instead: white is near, black is far.
The page heads use it to shift near things more than far ones.

Writes .cache/views/NAME.png; pipeline/views.sh turns them into WebP.
"""
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scene import DAY, GOLD, NIGHT, ROOT, add_crab, back, cam, plants, scene, set_sky, sun, yz  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
fast = "--fast" in args
wanted = [a for a in args if not a.startswith("--")]

# Camera and target in the page's coordinates (y up), lens, sun, extras.
DAY, GOLD, NIGHT = "day", "gold", "night"
VIEWS = {
    "hero": dict(at=(-42, 172, 412), to=(4, 88, 60), fov=40, sky=DAY, size=(2400, 1350)),
    "docs": dict(at=(-150, 92, 196), to=(-16, 102, 60), fov=46, sky=GOLD),
    "progress": dict(at=(118, 2, 234), to=(108, -18, 188), fov=44, sky=DAY, dim=.16,
                     lamps=[((112, 6, 216), 60000), ((140, -10, 212), 42000), ((126, -28, 210), 30000)],
                     crabs=[(118, 0, 194, .5, 5, "mine", 10), (132, -2, 191, -.6, 4, "mine", 22), (122, -36, 192, .3, 5, "mine", 14)]),
    "blog": dict(at=(62, 167, 131), to=(33, 159.5, 109), fov=40, sky=GOLD, focus=31, crabs=[(42, 175, 106, .5, 6, "idle", 30)]),
    "updates": dict(at=(-30, 330, 150), to=(6, 60, -10), fov=48, sky=DAY),
    "download": dict(at=(1, 122.5, 140), to=(-18, 117.5, 112), fov=40, sky=DAY, focus=27,
                     crabs=[(-9, 124, 117, .25, 3.4, "idle", 36), (3, 124, 119, .1, 2.2, "walk", 6), (-20, 124, 111, .5, 2.4, "walk", 14)]),
    "tester": dict(at=(-60, 60, 262), to=(-20, 47, 180), fov=46, sky=DAY),
    "sponsor": dict(at=(98, 122, 236), to=(0, 134, 92), fov=42, sky=GOLD),
}


scene.cycles.samples = 24 if fast else 160
depth = "--depth" in args
if depth:
    m = bpy.data.materials.new("depth")
    m.use_nodes = True
    t = m.node_tree
    view, glow = t.nodes.new("ShaderNodeCameraData"), t.nodes.new("ShaderNodeEmission")
    far, near = t.nodes.new("ShaderNodeMath"), t.nodes.new("ShaderNodeMath")
    far.operation, near.operation = "MULTIPLY_ADD", "DIVIDE"
    far.inputs[1].default_value, far.inputs[2].default_value, near.inputs[0].default_value = 1 / 120, 1, 1
    t.links.new(view.outputs["View Distance"], far.inputs[0])
    t.links.new(far.outputs[0], near.inputs[1])
    t.links.new(near.outputs[0], glow.inputs["Color"])
    t.links.new(glow.outputs[0], next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
    scene.view_layers[0].material_override = m
    scene.view_settings.view_transform = "Raw"
    scene.world = None
    plants.hide_render = True
    scene.cycles.samples, scene.cycles.use_denoising, scene.cycles.device = 8, False, "CPU"
(ROOT / ".cache/views").mkdir(exist_ok=True)
for name in wanted or VIEWS:
    v = VIEWS[name]
    if not depth:
        set_sky(v["sky"])
    sun.data.energy *= v.get("dim", 1)
    back.inputs[1].default_value *= v.get("dim", 1)
    cam.location = yz(v["at"])
    cam.rotation_euler = (yz(v["to"]) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.angle_y = math.radians(v["fov"])
    cam.data.dof.use_dof = "focus" in v and not depth
    if "focus" in v:
        cam.data.dof.focus_distance = v["focus"]
        cam.data.dof.aperture_fstop = .06
    extra = []
    for place, power in v.get("lamps", []):
        lamp = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "POINT"))
        lamp.data.energy, lamp.data.color, lamp.data.shadow_soft_size = power, (1, .62, .28), .8
        lamp.location = yz(place)
        scene.collection.objects.link(lamp)
        extra.append(lamp)
    frame = 0
    for crab in v.get("crabs", []):
        extra += add_crab(*crab)
        frame = crab[-1]
    scene.frame_set(frame)
    w, h = v.get("size", (2000, 1000))
    scene.render.resolution_x, scene.render.resolution_y = (w // 3, h // 3) if fast else (1000, 500) if depth else (w, h)
    scene.render.filepath = str(ROOT / f".cache/views/{name}{'-depth' if depth else ''}.png")
    bpy.ops.render.render(write_still=True)
    print("done", name)
    for o in extra:
        bpy.data.objects.remove(o)
