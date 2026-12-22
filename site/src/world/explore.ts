/*
 * Walking around in the world: first person, with breaking and placing blocks.
 *
 * Why: people should be able to feel that this is a real world and not a film.
 * Done: walking, jumping, swimming, flying, breaking, placing, throwing TNT, sounds.
 * TODO: controls for phones; the page hides the button on touch screens.
 */
import * as THREE from "three";
import table from "./blocks.json";
import info from "./world.json";
import { type Engine, HALF } from "./engine";
import { blockAt, isSolid } from "./crabs";
import { HOTBAR } from "./hotbar";

const SIZE = { half: 0.3, tall: 1.8, eyes: 1.62 };
const REACH = 6;
const id = (name: string) => table.blocks.findIndex((b) => b.name === name);
const WATER = id("water"), BEDROCK = id("bedrock");
export { HOTBAR };

export class Explorer {
  active = false;
  slot = 0;
  onChange: ((active: boolean) => void) | null = null;
  onSlot: ((slot: number) => void) | null = null;
  onThrow: (() => void) | null = null;
  onPlace: ((x: number, y: number, z: number, facing: string) => void) | null = null;
  private at = new THREE.Vector3(-22, 100, 172);
  private speed = new THREE.Vector3();
  private yaw = 0;
  private pitch = -0.1;
  private keys = new Set<string>();
  private grounded = false;
  private flying = false;
  private lastJump = 0;
  private walked = 0;
  private looked = new THREE.Vector3(1e9, 0, 0);
  private target: { cell: THREE.Vector3; before: THREE.Vector3 } | null = null;
  private sound: AudioContext | null = null;

  constructor(private engine: Engine, private canvas: HTMLCanvasElement) {
    engine.onFrame.push((dt) => this.active && this.step(dt));
    document.addEventListener("pointerlockchange", () => {
      if (document.pointerLockElement !== canvas && this.active) this.leave();
    });
    document.addEventListener("mousemove", (e) => {
      if (!this.active) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.55, 1.55);
    });
    document.addEventListener("keydown", (e) => {
      if (!this.active) return;
      if (/^(Key[WASDT]|Space|Shift.*|Arrow.*|Digit\d)$/.test(e.code)) e.preventDefault();
      if (e.code === "Space" && !e.repeat) {
        if (performance.now() - this.lastJump < 300) this.flying = !this.flying;
        this.lastJump = performance.now();
      }
      if (e.code === "KeyT" && !e.repeat) this.onThrow?.();
      if (/^Digit[1-9]$/.test(e.code)) this.choose(+e.code[5] - 1);
      this.keys.add(e.code);
    });
    document.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
    document.addEventListener("wheel", (e) => {
      if (this.active) this.choose((this.slot + (e.deltaY > 0 ? 1 : 8)) % 9);
    }, { passive: true });
    canvas.addEventListener("mousedown", (e) => {
      if (!this.active) return;
      e.preventDefault();
      if (e.button === 0) this.dig();
      else if (e.button === 2) this.build();
      else if (e.button === 1 && this.target) {
        const { x, y, z } = this.target.cell;
        const found = HOTBAR.indexOf(table.blocks[blockAt(this.engine, x + 0.5, y + 0.5, z + 0.5)].name);
        if (found >= 0) this.choose(found);
      }
    });
    canvas.addEventListener("contextmenu", (e) => this.active && e.preventDefault());
  }

  async enter() {
    try {
      await this.canvas.requestPointerLock();
    } catch {
      return false;
    }
    this.sound ??= new AudioContext();
    // Start on the river bank, looking up at the hill.
    this.at.set(-22, 100, 172);
    while (this.at.y < 170 && this.blocked(this.at)) this.at.y += 1;
    this.speed.set(0, 0, 0);
    this.yaw = -0.25;
    this.pitch = 0.12;
    this.active = true;
    this.engine.showDeep = true;
    this.engine.uniforms.torch.value.w = 0;
    const camera = this.engine.camera;
    camera.clearViewOffset();
    camera.fov = 72;
    camera.updateProjectionMatrix();
    this.onChange?.(true);
    return true;
  }

  leave() {
    this.active = false;
    this.keys.clear();
    this.engine.showDeep = false;
    this.engine.setUnderwater(false);
    this.engine.uniforms.pick.value.set(1e6, 0, 0);
    if (document.pointerLockElement) document.exitPointerLock();
    this.onChange?.(false);
  }

  private choose(slot: number) {
    this.slot = slot;
    this.onSlot?.(slot);
  }

  private blocked(at: THREE.Vector3) {
    for (let y = 0; y <= 2; y++)
      for (const dx of [-SIZE.half, SIZE.half])
        for (const dz of [-SIZE.half, SIZE.half])
          if (isSolid(blockAt(this.engine, at.x + dx, at.y + Math.min(SIZE.tall, y), at.z + dz))) return true;
    return Math.abs(at.x) > HALF - 0.4 || Math.abs(at.z) > HALF - 0.4;
  }

  private step(dt: number) {
    const key = (...codes: string[]) => codes.some((c) => this.keys.has(c));
    const ahead = +key("KeyW", "ArrowUp") - +key("KeyS", "ArrowDown"), aside = +key("KeyD", "ArrowRight") - +key("KeyA", "ArrowLeft");
    const wish = new THREE.Vector3(aside, 0, -ahead).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    if (wish.lengthSq()) wish.normalize();
    const wet = blockAt(this.engine, this.at.x, this.at.y + 0.6, this.at.z) === WATER;
    wish.multiplyScalar(this.flying ? 16 : wet ? 2.8 : 5.2);
    const grip = 1 - Math.exp(-dt * (this.grounded || this.flying ? 12 : 4));
    this.speed.x += (wish.x - this.speed.x) * grip;
    this.speed.z += (wish.z - this.speed.z) * grip;
    if (this.flying) {
      const up = (+key("Space") - +key("ShiftLeft", "ShiftRight")) * 12;
      this.speed.y += (up - this.speed.y) * grip;
    } else if (wet) {
      this.speed.y += ((key("Space") ? 3.4 : -2) - this.speed.y) * Math.min(1, dt * 4);
    } else {
      this.speed.y = Math.max(-58, this.speed.y - 27 * dt);
      if (key("Space") && this.grounded) this.speed.y = 8.4;
    }
    // Move in small steps, one axis at a time, so walls cannot be passed.
    this.grounded = false;
    const steps = Math.max(1, Math.ceil((this.speed.length() * dt) / 0.35));
    for (let i = 0; i < steps; i++)
      for (const axis of ["x", "z", "y"] as const) {
        const old = this.at[axis];
        this.at[axis] += (this.speed[axis] * dt) / steps;
        if (!this.blocked(this.at)) continue;
        this.at[axis] = old;
        if (axis === "y") {
          if (this.speed.y < 0) {
            this.grounded = true;
            this.flying = false;
            this.at.y = Math.round(old * 1000) / 1000;
          }
        }
        this.speed[axis] = 0;
      }
    if (this.at.y < info.minY - 30) this.at.set(-22, 130, 172);
    if (this.grounded) {
      this.walked += Math.hypot(this.speed.x, this.speed.z) * dt;
      if (this.walked > 2.1) {
        this.walked = 0;
        this.noise(320, 0.05, 0.05);
      }
    }
    const camera = this.engine.camera;
    camera.position.set(this.at.x, this.at.y + SIZE.eyes, this.at.z);
    camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
    this.engine.setUnderwater(blockAt(this.engine, camera.position.x, camera.position.y, camera.position.z) === WATER);
    this.point();
    if (this.at.distanceTo(this.looked) > 8) {
      // Draw the caves around here that nobody could see from outside.
      this.looked.copy(this.at);
      this.engine.ask({ kind: "look", ...this.cell(camera.position) });
    }
    const facing = ["north", "west", "south", "east"][((Math.round(this.yaw / (Math.PI / 2)) % 4) + 4) % 4];
    this.onPlace?.(Math.floor(this.at.x + HALF + info.originX), Math.floor(this.at.y), Math.floor(this.at.z + HALF + info.originZ), facing);
  }

  private cell(at: THREE.Vector3) {
    return { x: Math.floor(at.x + HALF), y: Math.floor(at.y - info.minY), z: Math.floor(at.z + HALF) };
  }

  /** Finds the block in the middle of the view, walking from cell to cell. */
  private point() {
    const from = this.engine.camera.position, ray = this.engine.camera.getWorldDirection(new THREE.Vector3());
    const cell = from.clone().floor(), before = cell.clone();
    const sign = new THREE.Vector3(Math.sign(ray.x), Math.sign(ray.y), Math.sign(ray.z));
    const next = new THREE.Vector3(), step = new THREE.Vector3();
    for (const a of ["x", "y", "z"] as const) {
      step[a] = ray[a] ? Math.abs(1 / ray[a]) : Infinity;
      next[a] = ray[a] ? (sign[a] > 0 ? cell[a] + 1 - from[a] : from[a] - cell[a]) * step[a] : Infinity;
    }
    this.target = null;
    for (;;) {
      const a = next.x < next.y ? (next.x < next.z ? "x" : "z") : next.y < next.z ? "y" : "z";
      if (next[a] > REACH) break;
      before.copy(cell);
      cell[a] += sign[a];
      next[a] += step[a];
      const block = blockAt(this.engine, cell.x + 0.5, cell.y + 0.5, cell.z + 0.5);
      if (block !== 0 && block !== WATER) {
        this.target = { cell: cell.clone(), before: before.clone() };
        break;
      }
    }
    this.engine.uniforms.pick.value.copy(this.target?.cell ?? new THREE.Vector3(1e6, 0, 0));
  }

  private put(at: THREE.Vector3, block: number) {
    const { x, y, z } = this.cell(at);
    if (!this.engine.blocks || x < 0 || z < 0 || y < 0 || x >= info.size || z >= info.size || y >= info.height) return;
    this.engine.blocks[(y * info.size + z) * info.size + x] = block;
    this.engine.ask({ kind: "set", x, y, z, block });
  }

  private dig() {
    if (!this.target) return;
    const { cell } = this.target;
    const block = blockAt(this.engine, cell.x + 0.5, cell.y + 0.5, cell.z + 0.5);
    if (block === BEDROCK) return this.noise(140, 0.08, 0.12);
    this.put(cell, 0);
    // What stood on the block falls with it, as RustMC does it.
    const above = cell.clone().setY(cell.y + 1);
    const shape = table.blocks[blockAt(this.engine, above.x + 0.5, above.y + 0.5, above.z + 0.5)].shape;
    if (shape === 3 || shape === 4) this.put(above, 0);
    this.noise(240, 0.13, 0.22);
  }

  private build() {
    if (!this.target) return;
    const block = id(HOTBAR[this.slot]), at = this.target.before;
    this.put(at, block);
    if (this.blocked(this.at)) return this.put(at, 0);
    this.noise(420, 0.08, 0.2);
  }

  /** A short burst of filtered noise: steps, digging, placing. */
  private noise(pitch: number, length: number, volume: number) {
    const audio = this.sound;
    if (!audio) return;
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = pitch * (0.9 + Math.random() * 0.25);
    filter.Q.value = 0.8;
    gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start();
  }
}
