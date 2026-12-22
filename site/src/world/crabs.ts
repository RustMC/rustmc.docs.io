/*
 * The crabs that live in the world. The model comes from pipeline/crab.py.
 *
 * Done: walking over the ground, waving, mining.
 * TODO: let them climb out of water; today they just turn around at the shore.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { blockId, fetchFile } from "./common";
import table from "./blocks.json";
import info from "./world.json";
import { ACROSS, type Engine, HALF } from "./engine";
import { figureFragment, figureVertex } from "./shaders";

const WATER = blockId("water");

/** Block at a place in the page's coordinates; 0 outside the world. */
export function blockAt(engine: Engine, x: number, y: number, z: number) {
  const bx = Math.floor(x + HALF), by = Math.floor(y - info.minY), bz = Math.floor(z + HALF);
  if (!engine.blocks || bx < 0 || bz < 0 || by < 0 || bx >= info.size || bz >= info.size || by >= info.height) return 0;
  return engine.blocks[(by * info.size + bz) * info.size + bx];
}
export const isSolid = (block: number) => {
  const shape = table.blocks[block].shape;
  return shape === 1 || shape === 2;
};
/** Height of the ground at or below `from`; null over the edge. */
export function floorBelow(engine: Engine, x: number, from: number, z: number) {
  for (let y = Math.floor(from); y > info.minY; y--) {
    const block = blockAt(engine, x, y - 0.5, z);
    if (block === WATER) return null;
    if (isSolid(block)) return y;
  }
  return null;
}

export interface Crab {
  root: THREE.Group;
  play(clip: "walk" | "idle" | "mine"): void;
  light(sky: number, lamp: number): void;
}

export class Crabs {
  private model: THREE.Group | null = null;
  private clips: THREE.AnimationClip[] = [];
  private mixers: THREE.AnimationMixer[] = [];
  private skin: THREE.Texture | null = null;
  private roots: THREE.Group[] = [];
  private models: THREE.Group[] = [];
  private party = 0;

  constructor(private engine: Engine) {
    engine.onFrame.push((dt) => {
      this.mixers.forEach((m) => m.update(dt));
      if (this.party > 0) {
        this.party = Math.max(0, this.party - dt);
        this.models.forEach((model, i) => {
          model.position.y = this.party ? Math.abs(Math.sin(engine.time * 7 + i)) * 0.55 : 0;
          model.rotation.y = this.party ? Math.sin(engine.time * 3.5) * 1.4 : 0;
        });
      }
      // A crab is only there while its chunk is.
      for (const root of this.roots) {
        const cx = Math.floor((root.position.x + HALF) / 16), cz = Math.floor((root.position.z + HALF) / 16);
        root.visible = engine.reveal[cz * ACROSS + cx] > 0.5;
      }
    });
  }

  async load(base: string) {
    const file = await fetchFile(base + "world/crab.glb");
    const gltf = await new GLTFLoader().parseAsync(await file.arrayBuffer(), base + "world/");
    this.model = gltf.scene;
    this.clips = gltf.animations;
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) this.skin ??= (o.material as THREE.MeshStandardMaterial).map;
    });
    if (this.skin) {
      this.skin.magFilter = THREE.NearestFilter;
      this.skin.needsUpdate = true;
    }
  }

  /** Everybody dances for a while. */
  dance(seconds = 14) {
    this.party = seconds;
  }

  add(scale: number): Crab {
    if (!this.model) throw new Error("load the crab first");
    const root = new THREE.Group(), model = this.model.clone(true);
    root.add(model);
    this.models.push(model);
    const own = { skin: { value: this.skin }, sky: { value: 1 }, lamp: { value: 0 } };
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: figureVertex, fragmentShader: figureFragment,
      uniforms: { ...this.engine.uniforms, ...own },
    });
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = material;
    });
    root.scale.setScalar(scale);
    const mixer = new THREE.AnimationMixer(root);
    this.mixers.push(mixer);
    this.engine.scene.add(root);
    this.roots.push(root);
    const pickaxe = root.getObjectByName("pickaxe");
    let current: THREE.AnimationAction | null = null;
    return {
      root,
      play: (name) => {
        const clip = this.clips.find((c) => c.name === name);
        if (!clip) return;
        const next = mixer.clipAction(clip);
        if (next === current) return;
        if (pickaxe) pickaxe.visible = name === "mine";
        next.reset().fadeIn(0.25).play();
        current?.fadeOut(0.25);
        current = next;
      },
      light: (sky, lamp) => {
        own.sky.value = sky;
        own.lamp.value = lamp;
      },
    };
  }

  /** A crab that wanders sideways, as crabs do, and stays off the water. */
  wander(x: number, z: number, scale: number) {
    const crab = this.add(scale);
    const at = new THREE.Vector3(x, floorBelow(this.engine, x, 170, z) ?? 80, z);
    let heading = Math.random() * Math.PI * 2, rest = Math.random() * 3, height = at.y;
    crab.play("idle");
    this.engine.onFrame.push((dt) => {
      rest -= dt;
      if (rest < 0 && rest > -6) {
        crab.play("walk");
        const nx = at.x + Math.cos(heading) * dt * 1.5, nz = at.z + Math.sin(heading) * dt * 1.5;
        const ground = floorBelow(this.engine, nx, at.y + 2.4, nz);
        if (ground === null || Math.abs(ground - at.y) > 2) heading += 1.7;
        else at.set(nx, ground, nz);
      } else if (rest <= -6) {
        crab.play("idle");
        rest = 2 + Math.random() * 4;
        heading += (Math.random() - 0.5) * 2;
      }
      height += (at.y - height) * Math.min(1, dt * 9);
      crab.root.position.set(at.x, height, at.z);
      crab.root.rotation.y = -heading;
    });
    return crab;
  }
}
