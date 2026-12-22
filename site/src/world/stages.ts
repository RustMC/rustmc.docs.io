/*
 * The chunks that are lifted out of the world to show how one is made.
 *
 * Why: RustMC builds a chunk in four steps. The same nine chunks are shown
 * bare and finished, so every step is real terrain and not a drawing. Each
 * chunk is its own small world, so it has walls when it stands alone; one
 * more holds all nine together for the last steps.
 */
import * as THREE from "three";
import table from "./blocks.json";
import info from "./world.json";
import { type Engine, HALF } from "./engine";

/** Low corner and size of the lifted blocks, in rows of world.bin. */
const FROM = { x: 160, z: 240, y: 148 };
const ACROSS = 3, TALL = 64;
const LIFT = 300;
export const LIFTED = new THREE.Vector3(FROM.x + 24 - HALF, LIFT + 30, FROM.z + 24 - HALF);
/** Slots of the mesher: nine bare chunks, nine finished ones, all together. */
const BARE = 1, FINISHED = 10, TOGETHER = 19;
const SLOTS = Array.from({ length: 19 }, (_, i) => i + 1);

export class Stages {
  private ready = false;
  private gap = 0;
  private height = info.minY + FROM.y;
  constructor(private engine: Engine) {}

  private cut(x0: number, z0: number, side: number, change?: number[]) {
    const from = this.engine.blocks!;
    const out = new Uint8Array(side * side * TALL);
    for (let y = 0, at = 0; y < TALL; y++)
      for (let z = 0; z < side; z++, at += side) {
        const row = ((FROM.y + y) * info.size + FROM.z + z0 + z) * info.size + FROM.x + x0;
        out.set(from.subarray(row, row + side), at);
      }
    return change ? out.map((b) => change[b]) : out;
  }

  prepare() {
    if (!this.engine.blocks) return;
    const id = (name: string) => table.blocks.findIndex((b) => b.name === name);
    const stone = id("stone"), deepslate = id("deepslate");
    // What decoration adds: ores, trees and plants.
    const before = table.blocks.map((b, i) =>
      b.name.startsWith("deepslate_") ? deepslate : b.name.endsWith("_ore") ? stone
        : b.shape === 2 || b.shape === 3 || b.shape === 4 || b.name.endsWith("_log") || b.name === "bee_nest" ? 0 : i);
    const make = (slot: number, side: number, blocks: Uint8Array) => {
      this.engine.ask({ kind: "small", slot, sx: side, sz: side, sy: TALL, blocks }, [blocks.buffer]);
      this.engine.small(slot).visible = false;
    };
    for (let i = 0; i < ACROSS * ACROSS; i++) {
      const x = (i % ACROSS) * 16, z = Math.floor(i / ACROSS) * 16;
      make(BARE + i, 16, this.cut(x, z, 16, before));
      make(FINISHED + i, 16, this.cut(x, z, 16));
    }
    make(TOGETHER, ACROSS * 16, this.cut(0, 0, ACROSS * 16));
    this.ready = true;
  }

  /** `presence` 0 to 1 lifts the chunks out; `step` 0 to 4 runs the stages. */
  show(presence: number, step: number, dt: number) {
    if (!this.ready) return;
    const own = info.minY + FROM.y;
    const ease = presence * presence * (3 - 2 * presence);
    this.height += (own + (LIFT - own) * ease - this.height) * Math.min(1, dt * 6);
    this.gap += ((step >= 1 && step < 2 ? 5 : 0) - this.gap) * Math.min(1, dt * 5);
    this.engine.smallPlain.value = 1 - THREE.MathUtils.smoothstep(step, 2.95, 3.3);
    const joined = step >= 2 && this.gap < 0.2;
    for (const slot of SLOTS) {
      const group = this.engine.small(slot);
      const chunk = slot === TOGETHER ? 0 : (slot - 1) % 9;
      const cx = chunk % ACROSS, cz = Math.floor(chunk / ACROSS), centre = chunk === 4;
      const done = step >= 2 || (step >= 1.35 && centre);
      group.visible = presence > 0.01 && (slot === TOGETHER
        ? joined
        : !joined && slot >= FINISHED === done && (centre || step >= 1));
      const apart = slot === TOGETHER ? 0 : 1;
      group.position.set(
        FROM.x - HALF + apart * (cx * 16 + (cx - 1) * this.gap),
        this.height,
        FROM.z - HALF + apart * (cz * 16 + (cz - 1) * this.gap),
      );
    }
  }
}
