"""Model and animate the site's crab in Blender, and export it for the browser.

Why: Rust's unofficial mascot is a crab, so crabs live in the RustMC world.
The model is our own: boxes on the 16-pixel grid the blocks use, with a skin
drawn here. Run: blender -b -P pipeline/crab.py

Writes site/public/world/crab.glb with the clips walk, idle and mine.
"""
import math
import random
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parent.parent
PX = 1 / 16
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24

# A 64x64 skin of 16x16 swatches: shell, belly, legs, claws, eye, wood, iron.
SWATCHES = {
    "shell": ["#c4552b", "#d4632f", "#e07338", "#ea8648"], "belly": ["#d98a55", "#e49b66", "#ecaa77"],
    "leg": ["#9c3f1f", "#ae4a25", "#bd562c"], "claw": ["#cf5d2c", "#de6c34", "#ec8145"],
    "eye": ["#17181b"], "white": ["#f4f3ec"], "wood": ["#6d5434", "#7c603d", "#8b6d47"], "iron": ["#c9cdd0", "#dadddf", "#b4b9bd"],
}
image = bpy.data.images.new("crab", 64, 64)
pixels = [0.0] * (64 * 64 * 4)
random.seed(4)
spot = {}
for k, (name, tones) in enumerate(SWATCHES.items()):
    ox, oy = k % 4 * 16, k // 4 * 16
    spot[name] = (ox, oy)
    for y in range(16):
        for x in range(16):
            tone = tones[int(random.random() ** 1.3 * len(tones))]
            rgb = [int(tone[i:i + 2], 16) / 255 for i in (1, 3, 5)]
            at = ((oy + y) * 64 + ox + x) * 4
            pixels[at:at + 4] = [*rgb, 1.0]
image.pixels = pixels
image.pack()
material = bpy.data.materials.new("crab")
material.use_nodes = True
nodes = material.node_tree.nodes
texture = nodes.new("ShaderNodeTexImage")
texture.image = image
texture.interpolation = "Closest"
principled = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
principled.inputs["Roughness"].default_value = 1.0
material.node_tree.links.new(texture.outputs["Color"], principled.inputs["Base Color"])


def joint(name, at, parent=None):
    """An empty that a part turns around; `at` is in pixels from its parent."""
    o = bpy.data.objects.new(name, None)
    scene.collection.objects.link(o)
    o.location = [v * PX for v in at]
    o.parent = parent
    o.rotation_mode = "XYZ"
    return o


def box(name, swatch, low, size, parent):
    """A box with its low corner at `low`; one skin pixel per model pixel."""
    x0, y0, z0 = (v * PX for v in low)
    x1, y1, z1 = x0 + size[0] * PX, y0 + size[1] * PX, z0 + size[2] * PX
    corners = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    faces = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    spans = [(size[0], size[1])] * 2 + [(size[0], size[2]), (size[1], size[2])] * 2
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(corners, [], faces)
    uv = mesh.uv_layers.new(name="uv")
    ox, oy = spot[swatch]
    for polygon, (w, h) in zip(mesh.polygons, spans):
        shift = (polygon.index * 3) % max(1, 16 - int(max(w, h)) + 1)
        for loop, (u, v) in zip(polygon.loop_indices, ((0, 0), (1, 0), (1, 1), (0, 1))):
            uv.data[loop].uv = ((ox + shift + u * min(w, 16)) / 64, (oy + v * min(h, 16)) / 64)
    mesh.materials.append(material)
    o = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(o)
    o.parent = parent
    return o


# Blender's -y becomes +z in the browser: the crab faces the visitor.
root = joint("crab", (0, 0, 0))
body = joint("body", (0, 0, 6), root)
box("shell", "shell", (-8, -5, 0), (16, 10, 6), body)
box("shell_top", "shell", (-6, -4, 6), (12, 8, 2), body)
box("belly", "belly", (-6, -4, -2), (12, 8, 2), body)
box("mouth", "leg", (-2, -5.4, 1), (4, 1, 1), body)
eyes = []
for side in (-1, 1):
    stalk = joint(f"eye{side}", (side * 3.5, -4, 7), body)
    box(f"stalk{side}", "leg", (-0.5, -0.5, 0), (1, 1, 3), stalk)
    box(f"ball{side}", "white", (-1.5, -1.5, 3), (3, 3, 3), stalk)
    box(f"pupil{side}", "eye", (-0.5, -2, 3.6), (1.6, 1, 1.8), stalk)
    eyes.append(stalk)
legs = []
for side in (-1, 1):
    for k in range(3):
        hip = joint(f"leg{side}{k}", (side * 7, -3 + k * 3.2, 1), body)
        box(f"thigh{side}{k}", "leg", (0 if side > 0 else -5, -1, -1), (5, 2, 2), hip)
        knee = joint(f"knee{side}{k}", (side * 5, 0, 0), hip)
        box(f"shin{side}{k}", "leg", (-1, -1, -7), (2, 2, 7), knee)
        legs.append((side, k, hip, knee))
arms = []
for side in (-1, 1):
    shoulder = joint(f"arm{side}", (side * 7.5, -5, 3), body)
    box(f"upper{side}", "leg", (-1, -5, -1), (2, 5, 2), shoulder)
    wrist = joint(f"wrist{side}", (0, -5, 0), shoulder)
    box(f"claw{side}", "claw", (-2.5, -5, -2), (5, 5, 5), wrist)
    box(f"finger{side}", "claw", (-2, -9, -2), (4, 4, 2), wrist)
    thumb = joint(f"thumb{side}", (0, -5, 1), wrist)
    box(f"thumb_tip{side}", "claw", (-2, -4, 0), (4, 4, 2), thumb)
    arms.append((side, shoulder, wrist, thumb))
# The right claw carries a pickaxe, shown only while mining.
pick = joint("pickaxe", (0, -8, 0), arms[1][2])
box("handle", "wood", (-0.5, -0.5, -4), (1, 1, 14), pick)
box("head", "iron", (-0.5, -6, 9), (1, 12, 2), pick)

EVERYTHING = [root, body, *eyes, *[j for _, _, a, b in legs for j in (a, b)], *[j for _, *js in arms for j in js], pick]


def clip(name, frames, pose):
    """Bakes pose(t), t from 0 to 1, into one looping action per joint."""
    for o in EVERYTHING:
        o.animation_data_clear() if name == "walk" else None
        o.animation_data_create()
        o.animation_data.action = None
    rest = {o: (o.location.copy(), o.rotation_euler.copy()) for o in EVERYTHING}
    for f in range(0, frames + 1, 2):
        for o in EVERYTHING:
            o.location, o.rotation_euler = rest[o][0].copy(), rest[o][1].copy()
            o.scale = (1, 1, 1)
        pose(f / frames)
        for o in EVERYTHING:
            o.keyframe_insert("location", frame=f)
            o.keyframe_insert("rotation_euler", frame=f)
            o.keyframe_insert("scale", frame=f)
    for o in EVERYTHING:
        action = o.animation_data.action
        action.name = f"{name}_{o.name}"
        track = o.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, action)
        o.animation_data.action = None
        o.location, o.rotation_euler = rest[o]
        o.scale = (1, 1, 1)


TURN = 2 * math.pi


def stand(lift=0.0):
    for side, k, hip, knee in legs:
        hip.rotation_euler[2] = side * (k - 1) * 0.35
        hip.rotation_euler[1] = -side * 0.25
        knee.rotation_euler[1] = side * 0.2
    for side, shoulder, wrist, thumb in arms:
        shoulder.rotation_euler = (0.35, 0, side * -0.25)
        wrist.rotation_euler = (0.1, 0, side * 0.55)
        thumb.rotation_euler = (-0.25, 0, 0)


def hide_pick():
    pick.scale = (0.001, 0.001, 0.001)


def walk(t):
    stand()
    hide_pick()
    body.location[2] += abs(math.sin(t * TURN * 2)) * 0.6 * PX
    body.rotation_euler[1] = math.sin(t * TURN) * 0.05
    for side, k, hip, knee in legs:
        phase = t * TURN * 2 + k * 2.1 + (math.pi if side > 0 else 0)
        hip.rotation_euler[1] += side * max(0, math.sin(phase)) * -0.45
        knee.rotation_euler[1] += math.cos(phase) * 0.35
    for side, shoulder, wrist, thumb in arms:
        shoulder.rotation_euler[0] += math.sin(t * TURN * 2 + side) * 0.08
    for k, eye in enumerate(eyes):
        eye.rotation_euler[1] = math.sin(t * TURN * 2 + k) * 0.08


def idle(t):
    stand()
    hide_pick()
    body.location[2] += math.sin(t * TURN) * 0.4 * PX
    wave = max(0.0, math.sin(t * TURN * 1 - 0.6))
    side, shoulder, wrist, thumb = arms[0]
    shoulder.rotation_euler[0] += wave * 1.0
    wrist.rotation_euler[2] += math.sin(t * TURN * 4) * 0.35 * wave
    for _, _, _, th in arms:
        th.rotation_euler[0] = -0.2 - 0.45 * max(0, math.sin(t * TURN * 4))
    for k, eye in enumerate(eyes):
        eye.rotation_euler[2] = math.sin(t * TURN) * 0.5


def mine(t):
    stand()
    side, shoulder, wrist, thumb = arms[1]
    swing = t * 2 % 1
    lift = swing / 0.65 if swing < 0.65 else 1 - (swing - 0.65) / 0.35
    shoulder.rotation_euler[0] = 0.1 + lift * 1.15
    wrist.rotation_euler = (0.2 + lift * 0.35, 0, 0)
    pick.rotation_euler[0] = 0.5
    body.rotation_euler[0] = 0.06 - lift * 0.14
    for k, eye in enumerate(eyes):
        eye.rotation_euler[0] = lift * 0.2


clip("walk", 24, walk)
clip("idle", 96, idle)
clip("mine", 32, mine)
out = ROOT / "site/public/world/crab.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_animations=True, export_animation_mode="NLA_TRACKS",
                          export_yup=True, export_optimize_animation_size=True)

# A portrait to check the model by eye.
if "portrait" in __import__("sys").argv:
    stand()
    hide_pick()
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.location = (1.3, -2.6, 1.5)
    from mathutils import Vector
    cam.rotation_euler = (Vector((0, -0.2, 0.45)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (0.7, 0.3, 0.5)
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new("w")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.7, 0.95, 1)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.render.resolution_x, scene.render.resolution_y = 700, 520
    scene.view_settings.view_transform = "Standard"
    scene.render.filepath = str(ROOT / ".cache/crab.png")
    bpy.ops.render.render(write_still=True)
