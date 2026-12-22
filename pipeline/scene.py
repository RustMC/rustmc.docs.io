"""The RustMC world as a Blender scene, for render.py and film.py.

Why a file of its own: pictures and film must show exactly the same place.
Importing it builds everything, which takes a few seconds.
Needs .cache/mesh.bin from the `export` program in mesher/, and crab.glb.
"""
import gzip
import json
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
DAY, GOLD, NIGHT = "day", "gold", "night"


def yz(v):
    """Page coordinates to Blender's, which have z up."""
    return Vector((v[0], -v[2], v[1]))


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
info = json.loads((ROOT / "site/src/world/world.json").read_text())
table = json.loads((ROOT / "site/src/world/blocks.json").read_text())
layers = np.frombuffer((ROOT / "site/public/world/textures.bin").read_bytes(), np.uint8).reshape(-1, 16, 16, 4)
COLS, ROWS = 16, 8
sheet = np.zeros((ROWS * 16, COLS * 16, 4), np.float32)
for i, tile in enumerate(layers):
    r, c = divmod(i, COLS)
    sheet[r * 16:r * 16 + 16, c * 16:c * 16 + 16] = tile / 255
image = bpy.data.images.new("tiles", COLS * 16, ROWS * 16, alpha=True)
image.alpha_mode = "CHANNEL_PACKED"
image.pixels.foreach_set(sheet[::-1].reshape(-1))
image.pack()

words = np.fromfile(ROOT / ".cache/mesh.bin", "<u4")
parts = {0: [], 1: [], 2: []}
i = 0
while i < len(words):
    cx, cz, part, n = (int(v) for v in words[i:i + 4])
    if n:
        parts[0 if part == 3 else part].append((cx, cz, words[i + 4:i + 4 + n].reshape(-1, 4, 2)))
    i += 4 + n
tint = np.frombuffer(gzip.decompress((ROOT / "site/public/world/world.bin.gz").read_bytes())[400 * 400 * info["height"]:], np.uint8).reshape(200, 200, 3) / 255
UV = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], np.float32)
rng = np.random.default_rng(1)


def build(name, chunks):
    place, uvs, layer, colour = [], [], [], []
    for cx, cz, quads in chunks:
        a, b = quads[..., 0], quads[..., 1]
        at = np.stack([a & 31, a >> 10 & 255, a >> 5 & 31], -1).astype(np.float32)
        face, corner, kind = (a[:, 0] >> 18 & 7).astype(int), (a >> 23 & 3).astype(int), a >> 25 & 7
        k0 = kind[:, 0]
        c = UV[corner]
        uv = np.empty(c.shape, np.float32)
        side = face < 2
        flat = (face == 2) | (face == 3)
        uv[side] = np.stack([at[side][..., 2], at[side][..., 1]], -1)
        uv[flat] = np.stack([at[flat][..., 0], -at[flat][..., 2]], -1)
        front = (face == 4) | (face == 5)
        uv[front] = np.stack([at[front][..., 0], at[front][..., 1]], -1)
        up = face == 6
        if up.any():
            s, t = c[up][..., 0], c[up][..., 1]
            uv[up] = c[up]
            p, k = at[up], k0[up]
            off = rng.random((len(p), 1, 2)) * .35 - .175
            cross = (k == 1) | (k == 2)
            q = np.where((k == 1)[:, None], .12 + .76 * s, .88 - .76 * s)
            p[cross] += np.stack([.12 + .76 * s, t, q], -1)[cross]
            p[cross][..., [0, 2]] += off[cross]
            ground = k == 3
            p[ground] += np.stack([s, np.full_like(s, .04), t], -1)[ground]
            leaf = (k == 4) | (k == 5)
            turn = rng.random((len(p), 1)) * 1.2 + np.where(k == 5, math.pi / 2, 0)[:, None]
            r = (s - .5) * 1.62
            p[leaf] += np.stack([.5 + r * np.cos(turn), .5 + (t - .5) * 1.45, .5 + r * np.sin(turn)], -1)[leaf]
            at[up] = p
        at[kind == 7, 1] -= .12
        at += [cx * 16 - 200, info["minY"], cz * 16 - 200]
        place.append(at.reshape(-1, 3))
        uvs.append(uv.reshape(-1, 2))
        layer.append((b[:, 0] & 255).astype(np.float32))
        mid = np.clip((at.mean(1)[:, [0, 2]] + 200) / 2, 0, 199).astype(int)
        t3 = tint[mid[:, 1], mid[:, 0]].astype(np.float32)
        grass = (b[:, 0] >> 20 & 1).astype(np.float32)
        colour.append(np.concatenate([t3 ** 2.2, grass[:, None]], 1))
    p = np.concatenate(place)
    n = len(p) // 4
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(n * 4)
    mesh.vertices.foreach_set("co", np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1).reshape(-1))
    mesh.loops.add(n * 4)
    mesh.loops.foreach_set("vertex_index", np.arange(n * 4, dtype=np.int32))
    mesh.polygons.add(n)
    mesh.polygons.foreach_set("loop_start", np.arange(0, n * 4, 4, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.uv_layers.new(name="uv").uv.foreach_set("vector", np.concatenate(uvs).reshape(-1))
    mesh.attributes.new("layer", "FLOAT", "FACE").data.foreach_set("value", np.concatenate(layer))
    mesh.attributes.new("tint", "FLOAT_COLOR", "FACE").data.foreach_set("color", np.concatenate(colour).reshape(-1))
    o = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(o)
    return o


def tiled(name, cutout):
    """Repeats a tile over a quad and picks it from the sheet by layer."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    new, link = t.nodes.new, t.links.new
    bsdf = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 1
    bsdf.inputs["Specular IOR Level"].default_value = 0.1

    def math_(op, a, b=None):
        n = new("ShaderNodeMath")
        n.operation = op
        for k, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[k].default_value = v
            else:
                link(v, n.inputs[k])
        return n.outputs[0]

    uv = new("ShaderNodeUVMap")
    uv.uv_map = "uv"
    split = new("ShaderNodeSeparateXYZ")
    link(uv.outputs[0], split.inputs[0])
    attr = new("ShaderNodeAttribute")
    attr.attribute_name = "layer"
    layer = math_("ROUND", attr.outputs["Fac"])
    col, row = math_("MODULO", layer, COLS), math_("FLOOR", math_("DIVIDE", layer, COLS))
    # Loose leaves and plants use 0 to 1; a hair inside keeps the edge clean.
    keep = (lambda v: math_("MINIMUM", math_("MAXIMUM", v, .001), .999)) if cutout else (lambda v: math_("FRACT", v))
    x = math_("DIVIDE", math_("ADD", col, keep(split.outputs[0])), COLS)
    y = math_("SUBTRACT", 1, math_("DIVIDE", math_("ADD", row, math_("SUBTRACT", 1, keep(split.outputs[1]))), ROWS))
    join = new("ShaderNodeCombineXYZ")
    link(x, join.inputs[0])
    link(y, join.inputs[1])
    tex = new("ShaderNodeTexImage")
    tex.image, tex.interpolation = image, "Closest"
    link(join.outputs[0], tex.inputs[0])
    grass = new("ShaderNodeAttribute")
    grass.attribute_name = "tint"
    mix = new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    link(tex.outputs[0], mix.inputs["A"])
    link(grass.outputs["Color"], mix.inputs["B"])
    link(grass.outputs["Alpha"] if cutout else math_("LESS_THAN", tex.outputs[1], .75), mix.inputs["Factor"])
    link(mix.outputs["Result"], bsdf.inputs["Base Color"])
    if cutout:
        link(math_("GREATER_THAN", tex.outputs[1], .4), bsdf.inputs["Alpha"])
    # Lava, lanterns and magma shine.
    names = table["layerNames"]
    glow = None
    for bright, power in (("lava", 9), ("lantern", 9), ("magma", 1.2), ("glow_berries", 2)):
        on = math_("MULTIPLY", math_("COMPARE", layer, names.index(bright)), power)
        on.node.inputs[0].links[0].from_node.inputs[2].default_value = .1
        glow = on if glow is None else math_("ADD", glow, on)
    link(mix.outputs["Result"], bsdf.inputs["Emission Color"])
    link(glow, bsdf.inputs["Emission Strength"])
    return m


hazes = []


def hazy(material):
    """Lets far things fade into the air; film.py sets how much and which colour."""
    t = material.node_tree
    out = next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")
    before = out.inputs["Surface"].links[0].from_socket
    view, rate, power, fade = t.nodes.new("ShaderNodeCameraData"), t.nodes.new("ShaderNodeMath"), t.nodes.new("ShaderNodeMath"), t.nodes.new("ShaderNodeMath")
    rate.operation, power.operation, fade.operation = "MULTIPLY", "EXPONENT", "SUBTRACT"
    rate.inputs[1].default_value = 0
    fade.inputs[0].default_value = 1
    air, blend = t.nodes.new("ShaderNodeEmission"), t.nodes.new("ShaderNodeMixShader")
    t.links.new(view.outputs["View Distance"], rate.inputs[0])
    t.links.new(rate.outputs[0], power.inputs[0])
    t.links.new(power.outputs[0], fade.inputs[1])
    # Only for the camera: hazy blocks must not light their surroundings.
    path_, only = t.nodes.new("ShaderNodeLightPath"), t.nodes.new("ShaderNodeMath")
    only.operation = "MULTIPLY"
    t.links.new(fade.outputs[0], only.inputs[0])
    t.links.new(path_.outputs["Is Camera Ray"], only.inputs[1])
    t.links.new(only.outputs[0], blend.inputs[0])
    t.links.new(before, blend.inputs[1])
    t.links.new(air.outputs[0], blend.inputs[2])
    t.links.new(blend.outputs[0], out.inputs["Surface"])
    hazes.append((rate.inputs[1], air.inputs["Color"], air.inputs["Strength"]))


def set_haze(amount, colour=(1, 1, 1), strength=1.):
    for rate, c, power in hazes:
        rate.default_value, c.default_value, power.default_value = -amount, (*colour, 1), strength


solid = build("solid", parts[0])
solid.data.materials.append(tiled("solid", False))
plants = build("plants", parts[1])
plants.data.materials.append(tiled("plants", True))
water = build("water", parts[2])
wm = bpy.data.materials.new("water")
wm.use_nodes = True
wt = wm.node_tree
for node in list(wt.nodes):
    wt.nodes.remove(node)
out = wt.nodes.new("ShaderNodeOutputMaterial")
gloss, clear, blend, fresnel = (wt.nodes.new(f"ShaderNode{n}") for n in ("BsdfGlossy", "BsdfTransparent", "MixShader", "Fresnel"))
noise, bump = wt.nodes.new("ShaderNodeTexNoise"), wt.nodes.new("ShaderNodeBump")
coords = wt.nodes.new("ShaderNodeNewGeometry")
wt.links.new(coords.outputs["Position"], noise.inputs["Vector"])
noise.noise_dimensions = "4D"
noise.inputs["Scale"].default_value = .55
ripple = noise.inputs["W"]
bump.inputs["Strength"].default_value = .12
gloss.inputs["Roughness"].default_value = .06
clear.inputs[0].default_value = (.36, .70, .76, 1)
fresnel.inputs[0].default_value = 1.33
wt.links.new(noise.outputs[0], bump.inputs["Height"])
wt.links.new(bump.outputs[0], gloss.inputs["Normal"])
wt.links.new(bump.outputs[0], fresnel.inputs["Normal"])
wt.links.new(fresnel.outputs[0], blend.inputs[0])
wt.links.new(clear.outputs[0], blend.inputs[1])
wt.links.new(gloss.outputs[0], blend.inputs[2])
wt.links.new(blend.outputs[0], out.inputs[0])
water.data.materials.append(wm)
for m in (solid.data.materials[0], plants.data.materials[0], wm):
    hazy(m)

# Blocky clouds under and over the world.
bpy.ops.mesh.primitive_cube_add(size=1)
cube = bpy.context.object.data
bpy.data.objects.remove(bpy.context.object)
cloud = bpy.data.materials.new("cloud")
cloud.use_nodes = True
b = next(n for n in cloud.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
b.inputs["Base Color"].default_value = (.95, .97, 1, 1)
b.inputs["Roughness"].default_value = 1
b.inputs["Alpha"].default_value = .9
cube.materials.append(cloud)
drift = bpy.data.objects.new("drift", None)
scene.collection.objects.link(drift)
for count, y in ((46, 215), (110, -118)):
    for _ in range(count):
        x, z = rng.uniform(-900, 900), rng.uniform(-900, 700)
        if y > 0 and abs(z) < 90 and abs(x) < 260:
            continue
        for k in range(int(rng.integers(2, 5))):
            o = bpy.data.objects.new("cloud", cube)
            o.location = yz((x + k * 26, y + rng.integers(0, 2) * 5, z + rng.uniform(-26, 26)))
            o.scale = (24 + 12 * rng.integers(0, 5), 18 + 12 * rng.integers(0, 4), 6 if y > 0 else 10)
            o.parent = drift
            scene.collection.objects.link(o)

# Stars and a square moon, for the nights of the film.
glow = bpy.data.materials.new("glow")
glow.use_nodes = True
glow_node = glow.node_tree.nodes.new("ShaderNodeEmission")
glow.node_tree.links.new(glow_node.outputs[0], next(n for n in glow.node_tree.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
glow_node.inputs[0].default_value = (.92, .96, 1, 1)
bpy.ops.mesh.primitive_cube_add(size=1)
speck = bpy.context.object.data
bpy.data.objects.remove(bpy.context.object)
speck.materials.append(glow)
heaven = []
for i in range(700):
    way = Vector(rng.normal(size=3)).normalized()
    if way.z < .03:
        continue
    star = bpy.data.objects.new("star", speck)
    star.location = way * 1900
    star.scale = (float(rng.choice([2.2, 2.2, 3, 4.4])),) * 3
    heaven.append(star)
moon = bpy.data.objects.new("moon", speck)
moon.location = yz((-420, 860, -1500))
moon.rotation_euler = moon.location.to_track_quat("Z", "Y").to_euler()
moon.scale = (150, 150, 10)
heaven.append(moon)
for o in heaven:
    o.visible_diffuse = o.visible_glossy = o.visible_shadow = False
    o.hide_render = True
    scene.collection.objects.link(o)


def set_stars(power):
    glow_node.inputs[1].default_value = power
    for o in heaven:
        o.hide_render = power <= 0


# Light.
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.angle = .012
scene.collection.objects.link(sun)
world = scene.world = bpy.data.worlds.new("sky")
world.use_nodes = True
nt = world.node_tree
back = nt.nodes["Background"]
coord, sep, ramp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
nt.links.new(coord.outputs["Generated"], sep.inputs[0])
rescale = nt.nodes.new("ShaderNodeMath")
rescale.operation = "MULTIPLY_ADD"
rescale.inputs[1].default_value = .5
rescale.inputs[2].default_value = .5
nt.links.new(sep.outputs[2], rescale.inputs[0])
nt.links.new(rescale.outputs[0], ramp.inputs[0])
nt.links.new(ramp.outputs[0], back.inputs[0])
SKIES = {
    DAY: dict(sun=(-.62, .95, .55), power=3.7, colour=(1, .93, .81), stops=[(.70, .86, .98), (.60, .81, .98), (.17, .42, .86)], fill=.85),
    GOLD: dict(sun=(-.8, .40, .5), power=4.4, colour=(1, .80, .58), stops=[(1, .86, .70), (.86, .90, 1), (.36, .62, .98)], fill=.85),
    NIGHT: dict(sun=(-.4, .7, .6), power=.35, colour=(.6, .75, 1), stops=[(.05, .08, .17), (.05, .08, .17), (.012, .022, .065)], fill=.5),
}


def paint(stops):
    """Horizon, just above it, and overhead. A lighter step keeps grey out, and
    below the horizon the colour cools again."""
    e = ramp.color_ramp.elements
    while len(e) < 5:
        e.new(.6)
    low, middle, top = stops
    between = tuple(min(1, (a + b) * .62) for a, b in zip(middle, top))
    under = tuple(a * .45 + b * .55 for a, b in zip(low, top))
    for stop, at, c in zip(e, (.22, .47, .55, .70, .88), (under, low, middle, between, top)):
        stop.position, stop.color = at, (*c, 1)


def set_sky(name):
    s = SKIES[name]
    sun.rotation_euler = yz(s["sun"]).to_track_quat("Z", "Y").to_euler()
    sun.data.energy, sun.data.color = s["power"], s["colour"]
    paint(s["stops"])
    back.inputs[1].default_value = s["fill"]


solid_tree = None


def ground(x, y, z):
    """Highest solid block at or below y, by a ray down."""
    global solid_tree
    if solid_tree is None:
        from mathutils.bvhtree import BVHTree
        solid_tree = BVHTree.FromObject(solid, bpy.context.evaluated_depsgraph_get())
    hit = solid_tree.ray_cast(yz((x, y, z)), Vector((0, 0, -1)))[0]
    return hit.z if hit else y


def add_crab(x, y, z, turn, scale, clip, frame, start=0):
    """Puts a crab on the ground; its clip repeats and begins at `start`."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(ROOT / "site/public/world/crab.glb"))
    fresh = [o for o in bpy.data.objects if o not in before]
    for o in fresh:
        if o.animation_data:
            for track in o.animation_data.nla_tracks:
                track.mute = not track.name.startswith(clip)
                for strip in track.strips:
                    length = strip.action_frame_end - strip.action_frame_start
                    strip.extrapolation = "HOLD"
                    strip.repeat = 12
                    strip.frame_start = 1 - start
                    strip.frame_end = 1 - start + length * 12
            o.animation_data.action = None
        if o.name.split(".")[0] in ("pickaxe", "handle", "head") and clip != "mine":
            o.hide_render = True
    holder = bpy.data.objects.new("crab", None)
    scene.collection.objects.link(holder)
    for o in fresh:
        if o.parent is None:
            o.parent = holder
    holder.location = (x, -z, ground(x, y, z))
    holder.rotation_euler[2] = turn
    holder.scale = (scale,) * 3
    return [holder, *fresh]


scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = kind
        prefs.refresh_devices()
        gpu = [d for d in prefs.devices if d.type == kind]
        if gpu:
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            print("rendering on", gpu[0].name, kind)
            break
    except TypeError:
        pass
scene.cycles.use_denoising = True
if scene.cycles.device == "GPU":
    # OptiX's own denoiser does not start inside the Flatpak version of Blender.
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.denoising_use_gpu = True
    scene.cycles.denoising_prefilter = "FAST"
scene.cycles.max_bounces = 8
scene.cycles.transparent_max_bounces = 24
scene.view_settings.view_transform = "Khronos PBR Neutral"
scene.render.use_persistent_data = True
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.clip_end = 6000
cam.data.sensor_fit = "VERTICAL"
scene.collection.objects.link(cam)
scene.camera = cam
