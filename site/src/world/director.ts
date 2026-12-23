/*
 * Moves the camera with the scroll position.
 *
 * Every section of the home page names a scene in `data-scene`. A scene is a
 * camera pose, or a function of how far the section has been scrolled. Around
 * the border of two sections the camera travels from one pose to the next.
 */
import * as THREE from "three";
import type { Engine } from "./engine";
import { LIFTED } from "./stages";

export interface Pose {
  from: [number, number, number];
  to: [number, number, number];
  fov: number;
  /** Share of the window the picture moves left and up, to keep clear of the text. */
  shift?: [number, number];
  /** What tall windows (phones, upright tablets) see instead: the card is below the picture there. */
  tall?: Partial<Pick<Pose, "from" | "to">>;
  /** Blocks from left to right that a tall window has to show. */
  across?: number;
  /** How far up the picture moves in tall windows, as a share of the window. */
  up?: number;
}
/** The usual place of the picture above a card. */
const UP = 0.17;
type Scene = (progress: number, time: number) => Pose;

const lerp = THREE.MathUtils.lerp;
const smooth = (t: number) => t * t * (3 - 2 * t);

export const SCENES: Record<string, Scene> = {
  hero: (_, t) => ({ from: [-42 + Math.sin(t * 0.06) * 9, 172, 412], to: [4, 88, 60], fov: 40, shift: [-0.03, 0.02], across: 165, up: 0.1 }),
  world: (p, t) => ({ from: [lerp(-128, -96, p), lerp(118, 134, p), lerp(222, 192, p) + Math.sin(t * 0.1) * 2], to: [12, 122, 80], fov: 52, shift: [-0.17, 0], across: 175, up: 0.14 }),
  race: () => ({ from: [0, 372, 318], to: [0, 36, 34], fov: 46, shift: [0, 0.05], across: 430, up: 0.03 }),
  stages: (p, t) => {
    const turn = -0.75 + p * 1.5 + Math.sin(t * 0.12) * 0.05;
    return { from: [LIFTED.x + Math.sin(turn) * 112, LIFTED.y + 62, LIFTED.z + Math.cos(turn) * 112], to: [LIFTED.x, LIFTED.y - 6, LIFTED.z], fov: 42, shift: [0.19, 0], across: 84 };
  },
  works: (p) => ({ from: [lerp(-80, -92, p), lerp(56, 30, p), 294], to: [lerp(-84, -96, p), lerp(46, 24, p), 200], fov: 46, shift: [-0.17, 0] }),
  plan: (p) => ({ from: [lerp(112, 122, p), lerp(2, -26, p), 270], to: [lerp(124, 128, p), lerp(-7, -36, p), 190], fov: 46, shift: [0.2, 0] }),
  start: (p) => ({ from: [lerp(-92, -100, p), lerp(-30, -38, p), 258], to: [lerp(-104, -110, p), lerp(-33, -37, p), 196], fov: 46, shift: [-0.2, 0], tall: { from: [122, -38, 226], to: [123, -44, 190] } }),
  end: (_, t) => ({ from: [-130 + Math.sin(t * 0.08) * 8, -112, 392], to: [0, -6, 110], fov: 44, shift: [0, 0.12], tall: { from: [-60 + Math.sin(t * 0.08) * 8, 30, 420], to: [0, 6, 110] }, across: 330 }),
};

export class Director {
  /** Name of the scene in the middle of the window, and the progress in it. */
  scene = "";
  progress = 0;
  /** How strongly each scene shapes the picture right now, 0 to 1. */
  weight: Record<string, number> = {};
  onScene: ((name: string) => void) | null = null;
  enabled = true;
  private sections: { name: string; top: number; height: number }[] = [];
  private at = new THREE.Vector3();
  private look = new THREE.Vector3();
  private lens = { fov: 40, x: 0, y: 0 };
  private started = false;

  constructor(private engine: Engine, private elements: HTMLElement[], private still: boolean) {
    this.measure();
    engine.onFrame.push((dt, time) => this.enabled && this.step(dt, time));
  }

  measure() {
    // Phones leave some sections out; the camera goes straight on to the next.
    this.sections = this.elements.filter((e) => e.offsetHeight > 0).map((e) => ({ name: e.dataset.scene!, top: e.getBoundingClientRect().top + scrollY, height: e.offsetHeight }));
  }

  private pose(index: number, focus: number, time: number) {
    const s = this.sections[index];
    const room = Math.max(1, s.height - innerHeight);
    const p = THREE.MathUtils.clamp((focus - innerHeight / 2 - s.top) / room, 0, 1);
    return { p, pose: SCENES[s.name](p, this.still ? 0 : time) };
  }

  step(dt: number, time: number) {
    const focus = scrollY + innerHeight / 2;
    let i = this.sections.findIndex((s) => focus < s.top + s.height);
    if (i < 0) i = this.sections.length - 1;
    const s = this.sections[i], travel = innerHeight * 0.42;
    let other = i, mix = 0;
    if (focus > s.top + s.height - travel && i + 1 < this.sections.length) {
      other = i + 1;
      mix = smooth((focus - (s.top + s.height - travel)) / (2 * travel));
    } else if (focus < s.top + travel && i > 0) {
      other = i - 1;
      mix = smooth((s.top + travel - focus) / (2 * travel));
    }
    const wide = innerWidth / innerHeight, tall = wide < 1;
    const a = this.pose(i, focus, time), b = this.pose(other, focus, time);
    this.progress = a.p;
    this.weight = { [s.name]: 1 - (other === i ? 0 : mix) };
    if (other !== i) this.weight[this.sections[other].name] = mix;
    if (this.scene !== s.name) {
      this.scene = s.name;
      this.onScene?.(s.name);
    }
    const seen = ({ pose }: { pose: Pose }) => {
      const own = tall ? { ...pose, ...pose.tall } : pose;
      const from = new THREE.Vector3(...own.from), to = new THREE.Vector3(...own.to);
      if (wide >= 1.35) return { from, to };
      // Narrow windows: step back, as far as it takes to show what matters.
      let back = Math.min(1.7, (1.35 / wide) ** 0.72);
      if (tall && pose.across) {
        const need = pose.across / (2 * Math.tan(THREE.MathUtils.degToRad(pose.fov / 2)) * wide);
        back = need / from.distanceTo(to);
      }
      return { from: from.sub(to).multiplyScalar(back).add(to), to };
    };
    const first = seen(a), second = seen(b);
    const from = first.from.lerp(second.from, mix), to = first.to.lerp(second.to, mix);
    // Tall windows centre the picture above the text.
    const side = tall ? 0 : 1;
    const [ax, ay] = a.pose.shift ?? [0, 0], [bx, by] = b.pose.shift ?? [0, 0];
    const goal = { fov: lerp(a.pose.fov, b.pose.fov, mix), x: lerp(ax, bx, mix) * side, y: tall ? lerp(a.pose.up ?? UP, b.pose.up ?? UP, mix) : lerp(ay, by, mix) };
    const k = this.started && !this.still ? 1 - Math.exp(-dt * 5) : 1;
    this.started = true;
    this.at.lerp(from, k);
    this.look.lerp(to, k);
    this.lens.fov = lerp(this.lens.fov, goal.fov, k);
    this.lens.x = lerp(this.lens.x, goal.x, k);
    this.lens.y = lerp(this.lens.y, goal.y, k);
    const camera = this.engine.camera;
    camera.position.copy(this.at);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.look);
    camera.fov = this.lens.fov;
    camera.setViewOffset(1000, 1000, this.lens.x * 1000, this.lens.y * 1000, 1000, 1000);
  }

  /** Height in the game that the middle of the picture shows. */
  get height() {
    return this.look.y;
  }
}
