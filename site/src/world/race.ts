/*
 * Loads the world twice at once, at the speeds measured in docs/BENCHMARKS.md:
 * the left half like RustMC, the right half like the official server.
 */
import { ACROSS, type Engine } from "./engine";

const MIDDLE = Math.floor(ACROSS / 2);
const PAUSE = 0.7;

export class Race {
  seconds: [number, number] = [0.53, 7.95];
  /** Reports both clocks while the race runs. */
  onTick: ((times: [number, number], done: [boolean, boolean]) => void) | null = null;
  private clock = -1;
  /** Place of every chunk in its half's loading order, 0 to 1; -1 in the gap. */
  private order = new Float32Array(ACROSS * ACROSS).fill(-1);

  constructor(private engine: Engine) {
    for (const side of [0, 1]) {
      const list: [number, number][] = [];
      for (let z = 0; z < ACROSS; z++)
        for (let x = 0; x < ACROSS; x++) {
          if (side ? x <= MIDDLE : x >= MIDDLE) continue;
          list.push([z * ACROSS + x, Math.hypot(x - (side ? 18.5 : 5.5), z - 12)]);
        }
      list.sort((a, b) => a[1] - b[1]).forEach(([chunk], i) => (this.order[chunk] = i / list.length));
    }
    engine.onFrame.push((dt) => this.step(dt));
  }

  get running() {
    return this.clock >= 0;
  }
  start() {
    this.engine.revealHeld = true;
    this.clock = 0;
  }
  /** Shows the whole world again. */
  stop() {
    if (!this.running) return;
    this.clock = -1;
    this.engine.revealHeld = false;
    this.engine.invalidateShadow();
  }

  private step(dt: number) {
    if (!this.running) return;
    this.clock += dt;
    const t = this.clock - PAUSE;
    this.order.forEach((place, chunk) => {
      const total = this.seconds[chunk % ACROSS > MIDDLE ? 1 : 0];
      const since = place < 0 ? -1 : t - place * total;
      this.engine.reveal[chunk] = since < 0 ? 0 : Math.min(1, 0.35 + since * 3);
    });
    if (t < Math.max(...this.seconds) + 0.6) this.engine.invalidateShadow();
    const clocks = this.seconds.map((s) => Math.max(0, Math.min(t, s))) as [number, number];
    this.onTick?.(clocks, [t >= this.seconds[0], t >= this.seconds[1]]);
  }
}
