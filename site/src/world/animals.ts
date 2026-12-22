/*
 * Cows, sheep, pigs and chickens on the hill: the animals RustMC has today.
 *
 * Why one mesh each: every box knows the joint it hangs on, and the shader
 * swings the joints, so an animal is a single drawing call. The shapes and
 * skins are our own, made here from boxes and speckled colours.
 */
import * as THREE from "three";
import table from "./blocks.json";
import { blockAt, floorBelow } from "./crabs";
import { ACROSS, type Engine, HALF } from "./engine";
import { figureFragment, figureVertex } from "./shaders";

type Box = [swatch: string, low: [number, number, number], size: [number, number, number], joint?: number];
/** Joints: 0 body, 1 head, 2 and 5 swing against 3 and 4, 6 and 7 wings. */
interface Species { boxes: Box[]; pivots: [number, number, number][]; speed: number }

const legs = (swatch: string, x: number, z: number, wide: number, tall: number): Box[] =>
  [[-x, z, 2], [x, z, 3], [-x, -z, 4], [x, -z, 5]].map(([a, b, j]) => [swatch, [a - wide / 2, 0, b - wide / 2], [wide, tall, wide], j]);
const hips = (x: number, z: number, y: number): [number, number, number][] => [[-x, y, z], [x, y, z], [-x, y, -z], [x, y, -z]];

const KINDS: Record<string, Species> = {
  cow: {
    boxes: [["cow", [-6, 11, -9], [12, 10, 18]], ["patch", [-6.2, 14, -4], [12.4, 7.2, 7]], ["pink", [-2, 10, -6], [4, 1.2, 5]],
      ["cow", [-4, 14, 9], [8, 8, 6], 1], ["patch", [-2, 17, 14.8], [4, 5.2, 0.5], 1], ["pink", [-3, 14, 15], [6, 3, 1.4], 1], ["horn", [-5.4, 21, 11], [1.6, 3, 1.6], 1], ["horn", [3.8, 21, 11], [1.6, 3, 1.6], 1],
      ["black", [-3.6, 18, 15], [1.2, 1.4, 0.3], 1], ["black", [2.4, 18, 15], [1.2, 1.4, 0.3], 1], ...legs("cow", 3.8, 6.4, 4, 11)],
    pivots: [[0, 0, 0], [0, 18, 9], ...hips(3.8, 6.4, 11), [0, 0, 0], [0, 0, 0]], speed: 1.1,
  },
  sheep: {
    boxes: [["wool", [-6.5, 9, -9], [13, 12, 17]], ["wool", [-3.5, 17, 7], [7, 6, 5], 1], ["face", [-3, 15.5, 9], [6, 6, 6], 1],
      ["black", [-2.8, 18.6, 15], [1.2, 1.4, 0.3], 1], ["black", [1.6, 18.6, 15], [1.2, 1.4, 0.3], 1], ...legs("face", 3.4, 5.6, 3.2, 9)],
    pivots: [[0, 0, 0], [0, 18, 7], ...hips(3.4, 5.6, 9), [0, 0, 0], [0, 0, 0]], speed: 1,
  },
  pig: {
    boxes: [["pig", [-5, 6, -8], [10, 8, 15]], ["pig", [-4, 8, 7], [8, 8, 7], 1], ["snout", [-2.2, 9, 14], [4.4, 3.2, 1.4], 1], ["snout", [-0.8, 11, -9], [1.6, 1.6, 1]],
      ["black", [-3.4, 12.4, 14], [1.2, 1.4, 0.3], 1], ["black", [2.2, 12.4, 14], [1.2, 1.4, 0.3], 1], ["snout", [-4.4, 15, 9], [2, 2, 1], 1], ["snout", [2.4, 15, 9], [2, 2, 1], 1], ...legs("pig", 3, 5, 3.6, 6)],
    pivots: [[0, 0, 0], [0, 11, 7], ...hips(3, 5, 6), [0, 0, 0], [0, 0, 0]], speed: 1.2,
  },
  chicken: {
    boxes: [["hen", [-3, 4.5, -4], [6, 6, 8]], ["hen", [-1.5, 9, -5.6], [3, 4, 2.4]], ["hen", [-2, 9, 3], [4, 6, 3], 1], ["beak", [-1.2, 11.6, 6], [2.4, 1.4, 1.8], 1], ["comb", [-0.6, 10, 6], [1.2, 1.6, 1], 1], ["comb", [-0.5, 15, 3.4], [1, 1.4, 2.4], 1],
      ["black", [-2.2, 12.6, 4.4], [0.3, 1, 1], 1], ["black", [1.9, 12.6, 4.4], [0.3, 1, 1], 1], ["hen", [-4, 5.5, -3], [1, 4, 6], 6], ["hen", [3, 5.5, -3], [1, 4, 6], 7],
      ["beak", [-2.2, 0, 0], [1, 4.5, 1], 2], ["beak", [1.2, 0, 0], [1, 4.5, 1], 3]],
    pivots: [[0, 0, 0], [0, 10, 3], [-1.7, 4.5, 0.5], [1.7, 4.5, 0.5], [0, 0, 0], [0, 0, 0], [-3, 9, 0], [3, 9, 0]], speed: 1.5,
  },
};
const SWATCHES: Record<string, string[]> = {
  cow: ["#5b3a26", "#664330", "#4f3120"], patch: ["#e9e4d8", "#f3efe5", "#ddd6c8"], pink: ["#d99a90", "#e2aaa0"], horn: ["#cfc7b4", "#bdb49f"],
  wool: ["#ece9e0", "#f6f4ed", "#dedace", "#fbfaf5"], face: ["#c3a184", "#b8957a", "#cdac90"], pig: ["#e3a09b", "#ebaeaa", "#d98f8c"], snout: ["#c97a78", "#d28684"],
  hen: ["#f3f1ea", "#ffffff", "#e5e2d8"], beak: ["#dda23c", "#e8b04c"], comb: ["#b8352c", "#c74438"], black: ["#1b1c1f"],
};

const names = Object.keys(SWATCHES);
function skin() {
  // One strip of 16x16 swatches.
  const width = names.length * 16, data = new Uint8Array(width * 16 * 4);
  let seed = 9;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  names.forEach((name, n) => {
    const tones = SWATCHES[name].map((t) => [1, 3, 5].map((i) => parseInt(t.slice(i, i + 2), 16)));
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) data.set([...tones[Math.floor(random() * tones.length)], 255], (y * width + n * 16 + x) * 4);
  });
  const texture = new THREE.DataTexture(data, width, 16);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function shape(kind: Species) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], joint: number[] = [], pivot: number[] = [];
  for (const [swatch, low, size, j = 0] of kind.boxes) {
    const box = new THREE.BoxGeometry(...size).toNonIndexed();
    box.translate(low[0] + size[0] / 2, low[1] + size[1] / 2, low[2] + size[2] / 2);
    const p = box.getAttribute("position"), n = box.getAttribute("normal"), at = names.indexOf(swatch) * 16;
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i) / 16, p.getY(i) / 16, p.getZ(i) / 16);
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      // One pixel of the skin for each pixel of the model.
      const [a, b] = Math.abs(n.getX(i)) > 0.5 ? [p.getZ(i) - low[2], p.getY(i) - low[1]] : Math.abs(n.getY(i)) > 0.5 ? [p.getX(i) - low[0], p.getZ(i) - low[2]] : [p.getX(i) - low[0], p.getY(i) - low[1]];
      uv.push((at + 0.02 + Math.min(15.9, a)) / (names.length * 16), Math.min(15.9, b + 0.02) / 16);
      joint.push(j);
      pivot.push(...kind.pivots[j].map((v) => v / 16));
    }
  }
  const geometry = new THREE.BufferGeometry();
  const add = (name: string, list: number[], n: number) => geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(list), n));
  add("position", position, 3); add("normal", normal, 3); add("uv", uv, 2); add("joint", joint, 1); add("pivot", pivot, 3);
  return geometry;
}

const vertex = figureVertex
  .replace("in vec2 uv;", "in vec2 uv;\nin float joint;\nin vec3 pivot;\nuniform float swing, nod, flap;")
  .replace("vec4 world = modelMatrix * vec4(position, 1.0);", /* glsl */ `
  float a = joint < 0.5 ? 0.0 : joint < 1.5 ? nod : (joint < 2.5 || (joint > 4.5 && joint < 5.5)) ? swing : joint < 4.5 ? -swing : 0.0;
  float c = cos(a), s = sin(a);
  mat3 turn = mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c);
  if (joint > 5.5) { float w = joint < 6.5 ? -flap : flap; turn = mat3(cos(w), sin(w), 0.0, -sin(w), cos(w), 0.0, 0.0, 0.0, 1.0); }
  vec4 world = modelMatrix * vec4(turn * (position - pivot) + pivot, 1.0);`)
  .replace("mat3(modelMatrix) * normal", "mat3(modelMatrix) * (turn * normal)");

/** Animals stay on the ground and do not climb into trees. */
const inTree = (engine: Engine, x: number, y: number, z: number) => /leaves|log/.test(table.blocks[blockAt(engine, x, y - 0.5, z)].name);

/** Puts a herd on the hill and lets it graze. */
export function addAnimals(engine: Engine) {
  const map = skin();
  const shapes = Object.fromEntries(Object.entries(KINDS).map(([name, kind]) => [name, shape(kind)]));
  const herd: [string, number, number][] = [
    ["cow", -34, 122], ["cow", -22, 130], ["cow", -40, 136], ["cow", 34, 126], ["sheep", -54, 124], ["sheep", -48, 116], ["sheep", -58, 134], ["sheep", -44, 129],
    ["pig", -6, 134], ["pig", 2, 128], ["pig", -14, 140], ["chicken", -30, 142], ["chicken", -26, 146], ["chicken", -34, 147], ["chicken", 12, 134], ["chicken", 16, 130],
  ];
  for (const [name, x, z] of herd) {
    // Below the trees, not on them.
    let ground = floorBelow(engine, x, 128, z);
    while (ground !== null && inTree(engine, x, ground, z)) ground = floorBelow(engine, x, ground - 1, z);
    if (ground === null) continue;
    const own = { skin: { value: map }, sky: { value: 1 }, lamp: { value: 0 }, swing: { value: 0 }, nod: { value: 0 }, flap: { value: 0 } };
    const mesh = new THREE.Mesh(shapes[name], new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vertex, fragmentShader: figureFragment, uniforms: { ...engine.uniforms, ...own } }));
    mesh.scale.setScalar(1.5);
    const at = new THREE.Vector3(x, ground, z);
    let height: number = ground, heading = Math.random() * 6.3, facing = heading, rest = Math.random() * 5, pace = 0, stride = 0;
    engine.scene.add(mesh);
    engine.onFrame.push((dt) => {
      mesh.visible = engine.reveal[Math.floor((at.z + HALF) / 16) * ACROSS + Math.floor((at.x + HALF) / 16)] > 0.5;
      rest -= dt;
      const walking = rest < 0;
      if (rest < -4 - Math.random() * 4) {
        rest = 3 + Math.random() * 7;
        heading += (Math.random() - 0.5) * 2.4;
      }
      pace += ((walking ? KINDS[name].speed : 0) - pace) * Math.min(1, dt * 4);
      if (walking) {
        const nx = at.x + Math.sin(heading) * dt * pace, nz = at.z + Math.cos(heading) * dt * pace;
        const next = floorBelow(engine, nx, at.y + 1.4, nz);
        if (next === null || inTree(engine, nx, next, nz) || Math.abs(next - at.y) > 1.2 || Math.hypot(nx - x, nz - z) > 14) heading += 1.9;
        else at.set(nx, next, nz);
      }
      facing += Math.atan2(Math.sin(heading - facing), Math.cos(heading - facing)) * Math.min(1, dt * 3);
      height += (at.y - height) * Math.min(1, dt * 8);
      stride += dt * pace * (name === "chicken" ? 11 : 6);
      own.swing.value = Math.sin(stride) * 0.55 * Math.min(1, pace);
      own.nod.value += ((walking || Math.sin(engine.time * 0.4 + x) < 0 ? 0.06 * Math.sin(stride * 2) : name === "chicken" ? 0.5 + 0.35 * Math.sin(engine.time * 9 + x) : 0.75) - own.nod.value) * Math.min(1, dt * 5);
      own.flap.value = Math.max(0, Math.sin(engine.time * 0.7 + z) - 0.92) * 8 * Math.abs(Math.sin(engine.time * 22));
      mesh.position.set(at.x, height, at.z);
      mesh.rotation.y = facing;
    });
  }
}
