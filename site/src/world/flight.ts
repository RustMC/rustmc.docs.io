/*
 * "Fly through the caves": a ride along a path that pipeline/flight.py found
 * between the walls of caves nobody dug by hand.
 */
import * as THREE from "three";
import route from "./flight.json";
import info from "./world.json";
import { type Engine, HALF } from "./engine";

const CRUISE = 23;
const WORLD = new THREE.Vector3(40, 60, 100);

export class Flight {
  active = false;
  /** Called with the share flown and the height, and once more at the end. */
  onChange: ((active: boolean) => void) | null = null;
  onPlace: ((part: number, y: number) => void) | null = null;
  private curve = new THREE.CatmullRomCurve3(route.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "centripetal");
  private far = 0;
  private speed = 0;
  private asked = -1;
  private look = new THREE.Vector3();
  private roll = 0;
  private night = 0;

  constructor(private engine: Engine) {
    this.curve.arcLengthDivisions = 1200;
    engine.onFrame.push((dt, time) => this.active && this.step(dt, time));
    document.addEventListener("keydown", (e) => {
      if (this.active && e.key === "Escape") this.leave();
    });
  }

  enter() {
    this.active = true;
    this.far = 0;
    this.speed = 0;
    this.asked = -1;
    this.engine.showDeep = true;
    this.night = this.engine.uniforms.daylight.value;
    const camera = this.engine.camera;
    camera.clearViewOffset();
    camera.fov = 68;
    this.curve.getPointAt(0.03, this.look);
    camera.updateProjectionMatrix();
    this.onChange?.(true);
  }

  leave() {
    if (!this.active) return;
    this.active = false;
    this.engine.showDeep = false;
    this.engine.uniforms.torch.value.w = 0;
    this.engine.uniforms.daylight.value = this.night;
    this.engine.setUnderwater(false);
    this.onChange?.(false);
  }

  private step(dt: number, time: number) {
    const { camera, uniforms } = this.engine;
    const part = THREE.MathUtils.clamp(this.far / route.length, 0, 1);
    // Gather speed, slow down in the last bend.
    const goal = CRUISE * (part > 0.95 ? 0.55 : 1);
    this.speed += (goal - this.speed) * Math.min(1, dt * 0.9);
    this.far = Math.min(route.length, this.far + this.speed * dt);
    if (part >= 0.999) return this.leave();
    const at = this.curve.getPointAt(part), ahead = this.curve.getPointAt(Math.min(1, part + 13 / route.length));
    // Once outside again, turn around and look back at the world.
    if (part > 0.8) ahead.lerp(WORLD, THREE.MathUtils.smoothstep(at.z, 201, 226));
    this.look.lerp(ahead, 1 - Math.exp(-dt * 6));
    camera.position.copy(at);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.look);
    // Lean into the bends like a bird.
    const near = this.curve.getTangentAt(part), later = this.curve.getTangentAt(Math.min(1, part + 9 / route.length));
    const bend = near.x * later.z - near.z * later.x;
    this.roll += (THREE.MathUtils.clamp(bend * 0.9, -0.45, 0.45) - this.roll) * Math.min(1, dt * 2.5);
    camera.rotateZ(-this.roll);
    const inside = THREE.MathUtils.smoothstep(212 - at.z, 0, 24);
    uniforms.daylight.value = 1 - inside * 0.6;
    // A lamp goes ahead of the camera.
    uniforms.torch.value.set(this.look.x, this.look.y + 1, this.look.z, inside * (1.25 + 0.07 * Math.sin(time * 9) + 0.05 * Math.sin(time * 23)));
    this.ask(this.far + 70);
    this.onPlace?.(part, Math.round(at.y));
  }

  /** Has the worker draw the caves further along before they come into view. */
  private ask(far: number) {
    const spot = Math.floor(far / 14);
    while (this.asked < spot && this.asked * 14 < route.length) {
      this.asked++;
      const at = this.curve.getPointAt(Math.min(1, (this.asked * 14) / route.length));
      if (Math.abs(at.x) < HALF && Math.abs(at.z) < HALF)
        this.engine.ask({ kind: "look", x: Math.floor(at.x + HALF), y: Math.floor(at.y - info.minY), z: Math.floor(at.z + HALF) });
    }
  }
}
