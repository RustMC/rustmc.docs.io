/*
 * Small moving things: petals under the cherry trees, birds by day, fireflies
 * by night.
 *
 * Why in the shader: each one's place follows from its number and the time, so
 * hundreds cost no more of the processor than one.
 */
import * as THREE from "three";
import table from "./blocks.json";
import info from "./world.json";
import { type Engine, HALF } from "./engine";
import { LIGHT } from "./shaders";

const id = (name: string) => table.blocks.findIndex((b) => b.name === name);

const moteVertex = /* glsl */ `
precision highp float;
in vec3 position;
in vec4 home;
uniform mat4 viewMatrix, projectionMatrix;
uniform float time, night, wind, kind;
out vec3 vColor;
out float vShow, vNear;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  float seed = home.w;
  vec3 at = home.xyz;
  vec2 corner = position.xy;
  float size;
  if (kind < 0.5) {
    // A petal sails down, swinging, and starts again.
    float t = fract(time * (0.035 + 0.03 * hash(seed)) + hash(seed + 1.0));
    at.y -= t * 17.0;
    at.x += t * 9.0 * wind + sin(time * 1.3 + seed) * 0.9;
    at.z += cos(time * 1.1 + seed * 2.0) * 0.9;
    size = 0.13 + 0.10 * hash(seed + 2.0);
    float roll = time * (1.0 + hash(seed)) + seed;
    corner = mat2(cos(roll), -sin(roll), sin(roll), cos(roll)) * corner * vec2(1.0, 0.35 + 0.65 * abs(sin(roll * 0.7)));
    vColor = mix(vec3(0.93, 0.50, 0.68), vec3(1.0, 0.76, 0.86), hash(seed + 3.0));
    vShow = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.85, t);
  } else {
    // A firefly circles close to where it lives, and blinks.
    at += vec3(sin(time * 0.5 + seed), 0.7 + 0.7 * sin(time * 0.7 + seed * 3.0), cos(time * 0.43 + seed * 2.0)) * vec3(2.2, 1.0, 2.2);
    size = 0.12;
    float blink = smoothstep(0.1, 0.9, sin(time * (0.9 + hash(seed)) + seed * 5.0));
    vColor = vec3(2.6, 3.0, 0.7) * blink;
    vShow = night * blink;
  }
  vec4 eye = viewMatrix * vec4(at, 1.0);
  vNear = -eye.z;
  // Never thinner than a pixel, or far ones would flicker.
  eye.xy += corner * max(size, vNear * 0.0011);
  gl_Position = vShow <= 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * eye;
}`;
const moteFragment = /* glsl */ `
precision highp float;
uniform float kind;
in vec3 vColor;
in float vShow, vNear;
layout(location = 0) out vec4 outColor;
${LIGHT}
void main() {
  vec3 light = kind < 0.5 ? (sunColor * 0.42 + mix(skyLow, skyTop, 0.4) * 0.6) * daylight + 0.02 : vec3(1.0);
  outColor = vec4(hazy(vColor * light, vNear, vec3(0.0)), vShow * (kind < 0.5 ? 0.95 : 0.9));
}`;

const birdVertex = /* glsl */ `
precision highp float;
in vec3 position;
in float part;
in vec4 home;
uniform mat4 viewMatrix, projectionMatrix;
uniform float time, night;
out vec3 vWorld;
out float vNear, vTip;
vec3 route(float t, vec4 h) {
  // A wide, slightly uneven round over the hill; each bird keeps its place.
  return vec3(cos(t) * 128.0 + sin(t * 2.0) * 22.0, 168.0 + sin(t * 3.0) * 9.0, 40.0 + sin(t) * 112.0) + h.xyz;
}
void main() {
  float t = time * 0.075 + (home.w > 50.0 ? 3.0 : 0.0);
  vec3 at = route(t, home), next = route(t + 0.02, home);
  at.y += sin(time * 0.9 + home.w) * 1.2;
  vec3 ahead = normalize(next - at), side = normalize(cross(ahead, vec3(0.0, 1.0, 0.0))), up = cross(side, ahead);
  float beat = sin(time * 7.0 + home.w * 1.7) * smoothstep(-0.3, 0.5, sin(time * 0.6 + home.w));
  vec3 p = position;
  if (part > 0.5) p.y += abs(p.x) * beat * 0.75;
  vTip = smoothstep(0.7, 1.5, abs(p.x));
  vWorld = at + (side * p.x + up * p.y + ahead * p.z) * 1.7;
  vec4 eye = viewMatrix * vec4(vWorld, 1.0);
  vNear = -eye.z;
  gl_Position = night > 0.6 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * eye;
}`;
const birdFragment = /* glsl */ `
precision highp float;
in vec3 vWorld;
in float vNear, vTip;
layout(location = 0) out vec4 outColor;
${LIGHT}
void main() {
  vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 color = mix(vec3(0.92), vec3(0.12, 0.13, 0.15), step(0.5, vTip));
  vec3 light = sunColor * (0.25 + 0.55 * max(dot(normal, sunDir), 0.0)) + mix(ground, skyLow, 0.5 + 0.5 * normal.y) * 0.8;
  outColor = vec4(hazy(color * light, vNear, vec3(0.0)), 1.0);
}`;

function instanced(shape: THREE.BufferGeometry, homes: number[]) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = shape.index;
  for (const name of Object.keys(shape.attributes)) geometry.setAttribute(name, shape.getAttribute(name));
  geometry.setAttribute("home", new THREE.InstancedBufferAttribute(new Float32Array(homes), 4));
  geometry.instanceCount = homes.length / 4;
  return geometry;
}

/** Adds all of them. Needs the blocks, to know where cherry trees and grass are. */
export function addLife(engine: Engine) {
  const blocks = engine.blocks;
  if (!blocks) return;
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const at = (x: number, y: number, z: number) => blocks[(y * info.size + z) * info.size + x];
  const leaves = id("cherry_leaves"), grass = id("grass_block");
  const petals: number[] = [], flies: number[] = [];
  const many = engine.quality.strong ? 700 : 300;
  for (let tries = 0; tries < 900000 && (petals.length < many * 4 || flies.length < 260 * 4); tries++) {
    const x = Math.floor(random() * info.size), z = Math.floor(random() * info.size), y = Math.floor(125 + random() * 75);
    const block = at(x, y, z);
    const home = [x + 0.5 - HALF, y + info.minY, z + 0.5 - HALF, random() * 100];
    if (block === leaves && at(x, y - 1, z) === 0 && petals.length < many * 4) petals.push(...home);
    if (block === grass && at(x, y + 1, z) === 0 && flies.length < 260 * 4 && z > 60) flies.push(home[0], home[1] + 1.4, home[2], home[3]);
  }
  const make = (vertexShader: string, fragmentShader: string, own: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters) =>
    new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: { ...engine.uniforms, ...own }, ...more });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, order: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    engine.scene.add(mesh);
    return mesh;
  };
  const square = new THREE.PlaneGeometry(1, 1);
  square.deleteAttribute("normal");
  square.deleteAttribute("uv");
  const soft = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
  add(instanced(square, petals), make(moteVertex, moteFragment, { kind: { value: 0 } }, soft), 11);
  add(instanced(square, flies), make(moteVertex, moteFragment, { kind: { value: 1 } }, soft), 11);

  // A bird is a body and two wings that beat.
  const bird = new THREE.BufferGeometry();
  bird.setAttribute("position", new THREE.BufferAttribute(new Float32Array([
    -0.18, 0, -0.8, 0.18, 0, -0.8, 0, 0.12, 0.9,
    0, 0.05, 0.4, 0, 0.05, -0.35, -1.6, 0.05, -0.25, 0, 0.05, 0.4, -1.6, 0.05, -0.25, -1.4, 0.05, 0.15,
    0, 0.05, 0.4, 1.6, 0.05, -0.25, 0, 0.05, -0.35, 0, 0.05, 0.4, 1.4, 0.05, 0.15, 1.6, 0.05, -0.25,
  ]), 3));
  bird.setAttribute("part", new THREE.BufferAttribute(new Float32Array(15).fill(1, 3), 1));
  const birds: number[] = [];
  for (let flock = 0; flock < 2; flock++)
    for (let i = 0; i < 9; i++) {
      const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
      birds.push(row * side * 4 + random() * 1.5, random() * 2 + flock * 14, row * 4 + random() * 1.5, flock * 60 + random() * 30);
    }
  add(instanced(bird, birds), make(birdVertex, birdFragment, {}, { side: THREE.DoubleSide }), 1);
}
