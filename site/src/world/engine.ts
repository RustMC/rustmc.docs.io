/*
 * Draws the block world: chunks from the worker, sky, clouds, water, shadows
 * and glow. It knows nothing about the page; director.ts and explore.ts move
 * the camera and switch chunks on and off.
 *
 * Coordinates: one unit is one block, y is the height in the game, and x and z
 * are centred on the world, so the cut face people scroll down is at z = 200.
 */
import * as THREE from "three";
import { fetchFile, randomFrom } from "./common";
import table from "./blocks.json";
import info from "./world.json";
import { Pack, quadIndex } from "./pack";
import type { ChunkMesh, Reply, Request } from "./worker";
import * as glsl from "./shaders";

export const HALF = info.size / 2;
export const ACROSS = info.size / 16;
const QUAD_WORDS = 8;
const SHADOW_SIZE = 4096;
/** Places within a pixel that are visited in turn (Halton's sequence). */
const halton = (i: number, base: number) => {
  let f = 1, r = 0;
  for (; i > 0; i = Math.floor(i / base)) r += (f /= base) * (i % base);
  return r;
};
const SHIFTS = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

/** Shares of the most pixels drawn and shown, from the finest to the fastest picture. */
const LEVELS = [[1, 1], [0.82, 0.86], [0.68, 0.72], [0.56, 0.6], [0.46, 0.5]] as const;
/** Pictures are judged in groups of this many. */
const GROUP = 40;
/** Milliseconds per picture: more than this is not smooth, less leaves room for more pixels. */
const TOO_LONG = 19.5, SMOOTH = 17.4;
/** The same for a browser that never draws 60 a second, as shares of its own pace. */
const TOO_LONG_SHARE = 1.17, SMOOTH_SHARE = 1.05;
/** So many turns of the browser are timed before anything is drawn. */
const TIMED = 16;
/** Slower than this at the lowest level, and the page is better off without the world. */
const HOPELESS = 70;
/** Groups of smooth pictures before a finer level is tried, and how much longer that takes after each failure. */
const PATIENCE = 8, WARIER = 4;

export interface Quality {
  /** A strong graphics card: water mirrors its surroundings. */
  strong: boolean;
  bushy: boolean;
  shadows: boolean;
  /** Most pixels drawn for one of the page, before the pictures are added up. */
  maxScale: number;
  /** Most pixels shown for one of the page. */
  sharp: number;
  samples: number;
}

/** A sky for a time of day: sun height, colours and how strong lamps are. */
interface Mood {
  sun: THREE.Color;
  top: THREE.Color;
  low: THREE.Color;
  ground: THREE.Color;
  haze: THREE.Color;
}
const colour = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);
const DAY: Mood = {
  sun: colour(1.72, 1.55, 1.26),
  top: colour(0.17, 0.42, 0.86),
  low: colour(0.55, 0.78, 0.98),
  ground: colour(0.27, 0.27, 0.27),
  haze: colour(0.70, 0.86, 0.98),
};
const DUSK: Mood = {
  sun: colour(1.7, 0.86, 0.42),
  top: colour(0.17, 0.25, 0.52),
  low: colour(0.86, 0.55, 0.42),
  ground: colour(0.20, 0.17, 0.19),
  haze: colour(0.86, 0.62, 0.50),
};
const NIGHT: Mood = {
  sun: colour(0.20, 0.27, 0.42),
  top: colour(0.012, 0.022, 0.065),
  low: colour(0.030, 0.052, 0.12),
  ground: colour(0.03, 0.035, 0.055),
  haze: colour(0.036, 0.060, 0.13),
};

/** What is known of a chunk of the big world; its faces are in the packs. */
interface Chunk {
  /** Words in each part: solid blocks, plants and leaves, water, caves. */
  sizes: number[];
  cuts: number[];
  spans: [number, number][];
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2600);
  readonly scene = new THREE.Scene();
  /** Blocks as the page sees them; the worker holds its own copy. */
  blocks: Uint8Array | null = null;
  readonly uniforms: Record<string, THREE.IUniform>;
  /** How far each chunk has loaded, 0 to 1. */
  readonly reveal = new Float32Array(ACROSS * ACROSS);
  /** Seconds since the start, and how far each chunk's arrival is driven. */
  time = 0;
  /** True while race.ts decides which chunks are visible. */
  revealHeld = false;
  /** Chunks rise into place as they arrive. Off where the page shows the world only when it is whole. */
  rising = true;
  onFrame: ((dt: number, time: number) => void)[] = [];
  onChunks: ((loaded: number, total: number) => void) | null = null;
  onComing: ((part: number) => void) | null = null;
  onReady: ((stats: { lightMs: number; meshMs: number }) => void) | null = null;
  onFail: ((reason: string) => void) | null = null;
  loaded = 0;
  readonly worldGroup = new THREE.Group();
  readonly smallGroups = new Map<number, THREE.Group>();
  /** Draw every cave, for when somebody walks around in them. */
  showDeep = false;

  private worker: Worker;
  private chunks: (Chunk | undefined)[] = Array(ACROSS * ACROSS);
  /** Solid blocks, plants and leaves, water, caves. */
  private packs: Pack[];
  /** Chunk numbers, nearest first, and how far away each is. */
  private near = Array.from({ length: ACROSS * ACROSS }, (_, i) => i);
  private away = new Float32Array(ACROSS * ACROSS);
  private smallParts = new Map<string, THREE.Mesh>();
  private materials: { solid: THREE.Material; cutout: THREE.Material; water: THREE.Material; depth: THREE.Material };
  /** The same, for the small worlds: always shown, with their own flat light. */
  private smallMaterials: { solid: THREE.Material; cutout: THREE.Material; water: THREE.Material };
  readonly smallPlain: THREE.IUniform = { value: 1 };
  private revealTexture: THREE.DataTexture;
  private arrived = new Float32Array(ACROSS * ACROSS);
  private shadow: { target: THREE.WebGLRenderTarget; camera: THREE.OrthographicCamera } | null = null;
  private shadowStale = true;
  private shadowAt = 0;
  private overlay = new THREE.Scene();
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private sky: THREE.Mesh;
  private screen!: { scene: THREE.WebGLRenderTarget; glow: THREE.WebGLRenderTarget[] };
  private passes: Record<"shrink" | "grow" | "rays" | "gather" | "finish", THREE.RawShaderMaterial>;
  /** What all pictures so far add up to, and the same one picture ago. */
  private sums: THREE.WebGLRenderTarget[] = [];
  private turn = 0;
  private view = new THREE.Matrix4();
  private frustum = new THREE.Frustum();
  private box = new THREE.Box3();
  private fresh = true;
  private lastView = new THREE.Matrix4();
  private raysTarget: THREE.WebGLRenderTarget | null = null;
  private quad: THREE.Mesh;
  private scale = 1;
  private width = 0;
  private height = 0;
  /** Place in LEVELS. */
  private level = 0;
  private patience = PATIENCE;
  /** Milliseconds between two turns of the browser while it has nothing to draw. */
  private turns: number[] = [];
  private own = 0;
  private group = { pictures: 0, ms: 0, smooth: 0, bad: 0 };
  onLevel: ((level: number) => void) | null = null;
  private last = 0;
  private running = false;
  private lightMs = 0;
  private hour = 0.36;
  private hourGoal = 0.36;

  /** `level` is where the picture's detail starts, for devices that were here before. */
  constructor(canvas: HTMLCanvasElement, base: string, readonly quality: Quality, level = 0) {
    this.level = THREE.MathUtils.clamp(Math.round(level) || 0, 0, LEVELS.length - 1);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.revealTexture = new THREE.DataTexture(this.reveal, ACROSS, ACROSS, THREE.RedFormat, THREE.FloatType);
    this.revealTexture.needsUpdate = true;
    const u = (value: unknown): THREE.IUniform => ({ value });
    this.uniforms = {
      time: u(0), wind: u(1), reveal: u(this.revealTexture), revealOn: u(1),
      tiles: u(null), tint: u(null), pick: u(new THREE.Vector3(1e6, 0, 0)), plain: u(0),
      sunDir: u(new THREE.Vector3(0, 1, 0)), moonDir: u(new THREE.Vector3(0, 1, 0)),
      sunColor: u(new THREE.Color()), skyTop: u(new THREE.Color()), skyLow: u(new THREE.Color()),
      ground: u(new THREE.Color()), haze: u(new THREE.Color()), hazeAmount: u(0.00042),
      night: u(0), lampPower: u(2.2), daylight: u(1), torch: u(new THREE.Vector4()),
      shadowMap: u(null), shadowMatrix: u(new THREE.Matrix4()), shadowOn: u(0),
      unproject: u(new THREE.Matrix4()), dusk: u(0),
      mirrors: u(0), before: u(null), beforeDepth: u(null), finer: u(-0.6),
    };
    const block = (name: string, vertexShader: string, fragmentShader: string, more: THREE.ShaderMaterialParameters = {}, own: Record<string, THREE.IUniform> = {}) =>
      new THREE.RawShaderMaterial({ name, glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: { ...this.uniforms, ...own }, ...more });
    this.materials = {
      solid: block("solid", glsl.blockVertex(false), glsl.blockFragment(false)),
      cutout: block("cutout", glsl.blockVertex(true), glsl.blockFragment(true), { side: THREE.DoubleSide }),
      water: block("water", glsl.waterVertex, glsl.waterFragment, { transparent: true, depthWrite: false }),
      depth: block("depth", glsl.depthVertex, glsl.depthFragment, { colorWrite: false }),
    };
    const apart = { revealOn: u(0), plain: this.smallPlain, shadowOn: u(0), mirrors: u(0) };
    this.smallMaterials = {
      solid: block("small", glsl.blockVertex(false), glsl.blockFragment(false), {}, apart),
      cutout: block("small-cutout", glsl.blockVertex(true), glsl.blockFragment(true), { side: THREE.DoubleSide }, apart),
      water: block("small-water", glsl.waterVertex, glsl.waterFragment, { transparent: true, side: THREE.DoubleSide, depthWrite: false }, apart),
    };
    const { solid, cutout, water } = this.materials;
    this.packs = [solid, cutout, water, solid].map((m, part) => new Pack(this.renderer, m, [0, 1, 10, 0][part], ACROSS * ACROSS));
    this.worldGroup.position.set(-HALF, info.minY, -HALF);
    this.worldGroup.add(...this.packs.map((p) => p.mesh));
    this.passes = {
      shrink: block("shrink", glsl.screenVertex, glsl.shrinkFragment, { depthTest: false, depthWrite: false }, { source: u(null), texel: u(new THREE.Vector2()), first: u(0) }),
      grow: block("grow", glsl.screenVertex, glsl.growFragment, { depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true }, { source: u(null), texel: u(new THREE.Vector2()) }),
      rays: block("rays", glsl.screenVertex, glsl.raysFragment, { depthTest: false, depthWrite: false }, { source: u(null), sunAt: u(new THREE.Vector2()) }),
      gather: block("gather", glsl.screenVertex, glsl.gatherFragment, { depthTest: false, depthWrite: false }, {
        source: u(null), before: u(null), depth: u(null), texel: u(new THREE.Vector2()), beforeTexel: u(new THREE.Vector2()), shift: u(new THREE.Vector2()), reproject: u(new THREE.Matrix4()), fresh: u(1),
      }),
      finish: block("finish", glsl.screenVertex, glsl.finishFragment, { depthTest: false, depthWrite: false }, {
        source: u(null), glow: u(null), rays: u(null), texel: u(new THREE.Vector2()), glowAmount: u(0.07), exposure: u(1), under: u(0), raysOn: u(0), sharpen: u(0.22), shade: u(0.22),
      }),
    };
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(triangle, this.passes.finish);
    this.quad.frustumCulled = false;
    this.overlay.add(this.quad);
    this.sky = new THREE.Mesh(triangle, block("sky", glsl.skyVertex, glsl.skyFragment, { depthWrite: false, depthFunc: THREE.LessEqualDepth }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 5;
    this.scene.add(this.sky, this.worldGroup, this.clouds(block));
    if (quality.shadows) this.addShadow();
    this.setHour(this.hour, true);
    this.resize();

    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (event: MessageEvent<Reply>) => this.receive(event.data);
    this.worker.onerror = (event) => this.onFail?.(event.message);
    this.loadTiles(base).catch((e) => this.onFail?.(String(e)));
    // The front of the world first: that is what the first view shows.
    const order = Array.from({ length: ACROSS * ACROSS }, (_, i) => i).sort((a, b) => {
      const far = (i: number) => Math.hypot((i % ACROSS) - 12, (Math.floor(i / ACROSS) - 21) * 0.9);
      return far(a) - far(b);
    });
    this.ask({ kind: "start", base, bushy: quality.bushy, order });
  }

  ask(request: Request, move: Transferable[] = []) {
    this.worker.postMessage(request, move);
  }

  private async loadTiles(base: string) {
    const response = await fetchFile(base + "world/textures.bin");
    const tiles = new THREE.DataArrayTexture(new Uint8Array(await response.arrayBuffer()), 16, 16, table.layers);
    tiles.colorSpace = THREE.SRGBColorSpace;
    tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
    tiles.magFilter = THREE.NearestFilter;
    tiles.minFilter = THREE.NearestMipmapLinearFilter;
    tiles.generateMipmaps = true;
    tiles.anisotropy = 1;
    tiles.needsUpdate = true;
    this.uniforms.tiles.value = tiles;
  }

  private receive(reply: Reply) {
    if (reply.kind === "chunk") this.place(reply);
    else if (reply.kind === "coming") this.onComing?.(reply.part);
    else if (reply.kind === "world") {
      this.blocks = reply.blocks;
      this.lightMs = reply.lightMs;
      // One colour of grass and leaves for every two by two blocks.
      const side = info.size / 2, rgba = new Uint8Array(side * side * 4);
      for (let i = 0; i < side * side; i++) rgba.set([...reply.tint.subarray(i * 3, i * 3 + 3), 255], i * 4);
      const tint = new THREE.DataTexture(rgba, side, side);
      tint.colorSpace = THREE.SRGBColorSpace;
      tint.magFilter = tint.minFilter = THREE.LinearFilter;
      tint.needsUpdate = true;
      this.uniforms.tint.value = tint;
    } else if (reply.kind === "meshed") {
      this.shadowStale = true;
      this.onReady?.({ lightMs: this.lightMs, meshMs: reply.ms });
    } else this.onFail?.(reply.reason);
  }

  private place(mesh: ChunkMesh) {
    if (mesh.slot) return this.placeSmall(mesh);
    const number = mesh.cz * ACROSS + mesh.cx;
    if (!this.chunks[number]) {
      this.loaded++;
      this.arrived[number] = this.time || 0.001;
      this.onChunks?.(this.loaded, ACROSS * ACROSS);
    }
    this.chunks[number] = { sizes: mesh.parts.map((p) => p.length), cuts: mesh.cuts, spans: mesh.spans };
    mesh.parts.forEach((words, part) => this.packs[part].put(number, words));
    this.shadowStale = true;
  }

  private placeSmall({ slot, cx, cz, parts, spans }: ChunkMesh) {
    parts.forEach((words, part) => {
      const key = `${slot}/${cx}/${cz}/${part}`, old = this.smallParts.get(key);
      if (old) {
        old.removeFromParent();
        // Keep the index that all chunks share out of the clean-up.
        old.geometry.setIndex(null);
        old.geometry.dispose();
        this.smallParts.delete(key);
      }
      if (!words.length) return;
      const quads = words.length / QUAD_WORDS;
      const geometry = new THREE.BufferGeometry();
      const data = new THREE.BufferAttribute(words, 2);
      data.gpuType = THREE.IntType;
      geometry.setAttribute("data", data);
      geometry.setIndex(quadIndex(quads));
      geometry.setDrawRange(0, quads * 6);
      const [low, high] = spans[part];
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx * 16 + 8, (low + high) / 2, cz * 16 + 8), Math.hypot(12.5, (high - low) / 2 + 1));
      const { solid, cutout, water } = this.smallMaterials;
      const item = new THREE.Mesh(geometry, [solid, cutout, water, solid][part]);
      item.renderOrder = [0, 1, 10, 0][part];
      this.small(slot).add(item);
      this.smallParts.set(key, item);
    });
  }

  /** The group that holds a small world, such as the chunk of the stages. */
  small(slot: number) {
    let group = this.smallGroups.get(slot);
    if (!group) {
      group = new THREE.Group();
      this.smallGroups.set(slot, group);
      this.scene.add(group);
    }
    return group;
  }

  private addShadow() {
    const target = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, { format: THREE.RedFormat, depthBuffer: true });
    const depth = new THREE.DepthTexture(SHADOW_SIZE, SHADOW_SIZE, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.magFilter = depth.minFilter = THREE.LinearFilter;
    target.depthTexture = depth;
    const camera = new THREE.OrthographicCamera(-290, 290, 290, -290, 10, 1100);
    this.shadow = { target, camera };
    this.uniforms.shadowMap.value = depth;
    this.uniforms.shadowOn.value = 1;
  }

  private drawShadow() {
    if (!this.shadow) return;
    const { target, camera } = this.shadow;
    const sun = this.uniforms.sunDir.value as THREE.Vector3;
    camera.position.copy(sun).multiplyScalar(520).add(new THREE.Vector3(0, 40, 0));
    camera.lookAt(0, 40, 0);
    camera.updateMatrixWorld();
    const hidden = this.scene.children.filter((child) => child !== this.worldGroup && child.visible);
    hidden.push(this.packs[1].mesh, this.packs[2].mesh);
    hidden.forEach((o) => (o.visible = false));
    const blocks = [this.packs[0].mesh, this.packs[3].mesh];
    blocks.forEach((mesh) => (mesh.material = this.materials.depth));
    this.trim(new THREE.Vector3().copy(sun).multiplyScalar(5000), camera);
    this.uniforms.shadowOn.value = 0;
    const map = this.uniforms.shadowMap.value;
    this.uniforms.shadowMap.value = null;
    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    this.renderer.render(this.scene, camera);
    this.uniforms.shadowMap.value = map;
    this.uniforms.shadowOn.value = 1;
    blocks.forEach((mesh) => (mesh.material = this.materials.solid));
    hidden.forEach((o) => (o.visible = true));
    (this.uniforms.shadowMatrix.value as THREE.Matrix4).multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.shadowStale = false;
    this.shadowAt = this.time;
  }

  private clouds(block: (n: string, v: string, f: string, m?: THREE.ShaderMaterialParameters, o?: Record<string, THREE.IUniform>) => THREE.Material) {
    const random = randomFrom(7);
    const place: number[] = [], size: number[] = [];
    for (const [count, y, spread] of [[34, 212, 900], [90, -118, 900]] as const) {
      for (let c = 0; c < count; c++) {
        const x = (random() * 2 - 1) * spread, z = (random() * 2 - 1) * 820 - 60;
        if (y > 0 && Math.abs(z) < 60) continue;
        const parts = 2 + Math.floor(random() * 4);
        for (let p = 0; p < parts; p++) {
          const w = 24 + Math.floor(random() * 5) * 12, d = 18 + Math.floor(random() * 4) * 12;
          place.push(x + (p - parts / 2) * 26, y + Math.floor(random() * 2) * 5, z + (random() * 2 - 1) * 26, 0);
          size.push(w, y > 0 ? 6 : 10, d);
        }
      }
    }
    const box = new THREE.BoxGeometry(1, 1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(box.index);
    geometry.setAttribute("position", box.getAttribute("position"));
    geometry.setAttribute("normal", box.getAttribute("normal"));
    geometry.setAttribute("place", new THREE.InstancedBufferAttribute(new Float32Array(place), 4));
    geometry.setAttribute("size", new THREE.InstancedBufferAttribute(new Float32Array(size), 3));
    geometry.instanceCount = size.length / 3;
    const mesh = new THREE.Mesh(geometry, block("clouds", glsl.cloudVertex, glsl.cloudFragment, { transparent: true, depthWrite: true }, { opacity: { value: 0.86 } }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    return mesh;
  }

  /** Time of day: 0 is sunrise, 0.36 a bright afternoon, 1 deep night. */
  setHour(hour: number, now = false) {
    this.hourGoal = hour;
    if (now) {
      this.hour = hour;
      this.paintSky();
    }
  }
  get isNight() {
    return this.hourGoal > 0.75;
  }

  private paintSky() {
    const h = this.hour;
    // Day until 0.55, dusk around 0.7, night from 0.85.
    const dusk = THREE.MathUtils.smoothstep(h, 0.48, 0.68), dark = THREE.MathUtils.smoothstep(h, 0.7, 0.9);
    const mix = (key: keyof Mood, into: THREE.Color) => into.copy(DAY[key]).lerp(DUSK[key], dusk).lerp(NIGHT[key], dark);
    mix("sun", this.uniforms.sunColor.value);
    mix("top", this.uniforms.skyTop.value);
    mix("low", this.uniforms.skyLow.value);
    mix("ground", this.uniforms.ground.value);
    mix("haze", this.uniforms.haze.value);
    const angle = THREE.MathUtils.lerp(0.25, 1.0, THREE.MathUtils.clamp(h / 0.36, 0, 1)) - dusk * 0.62;
    // The sun stands in front of the cut face, so the layers are lit.
    // Towards evening it moves over the west and sets behind the hill.
    const round = THREE.MathUtils.lerp(2.416, 4.38, THREE.MathUtils.smoothstep(h, 0.5, 0.72));
    const low = THREE.MathUtils.lerp(Math.max(0.13, Math.sin(angle * 1.25)), 0.075, THREE.MathUtils.smoothstep(h, 0.55, 0.72));
    const sun = new THREE.Vector3(Math.cos(round) * 0.83, low, Math.sin(round) * 0.83).normalize();
    this.uniforms.dusk.value = dusk;
    const moon = new THREE.Vector3(0.45, 0.62, 0.5).normalize();
    (this.uniforms.moonDir.value as THREE.Vector3).set(-0.42, 0.34, -0.84).normalize();
    (this.uniforms.sunDir.value as THREE.Vector3).copy(dark > 0.5 ? moon : sun);
    this.uniforms.night.value = dark;
    this.uniforms.lampPower.value = 2.0 + dark * 0.6;
    this.shadowStale = true;
  }

  resize() {
    const w = this.renderer.domElement.clientWidth || innerWidth, h = this.renderer.domElement.clientHeight || innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const [drawnShare, shownShare] = LEVELS[this.level];
    const shown = Math.min(devicePixelRatio, this.quality.sharp) * shownShare;
    this.scale = Math.min(shown, Math.min(devicePixelRatio, this.quality.maxScale) * drawnShare);
    if (this.renderer.getPixelRatio() !== shown || this.width !== w || this.height !== h || !this.sums.length) {
      this.renderer.setPixelRatio(shown);
      this.renderer.setSize(w, h, false);
      [this.width, this.height] = [w, h];
      this.sums.forEach((t) => t.dispose());
      const { width, height } = this.renderer.domElement;
      // Ten bits a colour: half the memory traffic of sixteen, which is what a small graphics chip is short of.
      const ten = { internalFormat: "RGB10_A2", type: "UNSIGNED_INT_2_10_10_10_REV" as unknown as THREE.TextureDataType } as const;
      this.sums = [0, 1].map(() => new THREE.WebGLRenderTarget(width, height, { ...ten, depthBuffer: false }));
      this.fresh = true;
    }
    const W = Math.max(2, Math.floor(w * this.scale)), H = Math.max(2, Math.floor(h * this.scale));
    // Phones report a new window size whenever the address bar slides away.
    if (this.screen?.scene.width === W && this.screen.scene.height === H) return;
    if (this.screen) [this.screen.scene, this.raysTarget!, ...this.screen.glow].forEach((t) => t.dispose());
    // Half the memory of the usual 16 bits per channel, and still brighter than white.
    const small = { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type };
    const scene = new THREE.WebGLRenderTarget(W, H, { ...small, samples: this.quality.samples });
    scene.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    // Fine texture detail for the size it is shown at, not the size it is drawn at.
    this.uniforms.finer.value = -0.6 - Math.max(0, Math.log2(shown / this.scale));
    if (this.quality.strong) {
      this.uniforms.before.value = scene.texture;
      this.uniforms.beforeDepth.value = scene.depthTexture;
      this.uniforms.mirrors.value = 1;
    }
    const glow: THREE.WebGLRenderTarget[] = [];
    for (let i = 1; i <= 5; i++)
      glow.push(new THREE.WebGLRenderTarget(Math.max(1, W >> i), Math.max(1, H >> i), { ...small, depthBuffer: false }));
    this.raysTarget = new THREE.WebGLRenderTarget(Math.max(1, W >> 2), Math.max(1, H >> 2), { ...small, depthBuffer: false });
    this.screen = { scene, glow };
  }

  private pass(material: THREE.RawShaderMaterial, source: THREE.Texture, target: THREE.WebGLRenderTarget | null) {
    material.uniforms.source.value = source;
    const image = source.image as { width: number; height: number };
    material.uniforms.texel?.value.set(1 / image.width, 1 / image.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.overlay, this.flat);
  }

  /**
   * Lists what this picture needs: no chunks out of view, no caves the camera
   * cannot look into and no faces turned away from it.
   */
  private trim(eye: THREE.Vector3, camera: THREE.Camera) {
    const { near, away, reveal } = this;
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.view);
    this.packs.forEach((pack) => pack.clear());
    for (let i = 0; i < away.length; i++)
      away[i] = Math.hypot((i % ACROSS) * 16 - HALF + 8 - eye.x, Math.floor(i / ACROSS) * 16 - HALF + 8 - eye.z);
    // Nearest first, so that what is behind it need not be coloured.
    near.sort((a, b) => away[a] - away[b]);
    for (const number of near) {
      const chunk = this.chunks[number];
      if (!chunk || reveal[number] <= 0) continue;
      const cx = number % ACROSS, cz = Math.floor(number / ACROSS);
      const x = cx * 16 - HALF, z = cz * 16 - HALF;
      // A chunk that is still rising into place stands up to 46 blocks lower.
      const sunk = (1 - reveal[number]) ** 2 * 46;
      for (const part of [0, 1, 3]) {
        const words = chunk.sizes[part];
        if (!words || !this.inView(x, z, chunk.spans[part], sunk)) continue;
        if (part === 1) {
          // From far away a tree is its crown; the loose leaves cannot be told apart.
          this.packs[1].show(number, 0, !this.quality.strong && away[number] > 230 ? chunk.cuts[6] : words);
          continue;
        }
        if (part === 3) {
          const edge = cx === 0 || cz === 0 || cx === ACROSS - 1 || cz >= ACROSS - 3;
          if (!this.showDeep && !edge && !(eye.y < 80 && away[number] < 380)) continue;
        }
        const behind = eye.z < z + 16 || eye.y < info.minY + chunk.spans[part][1];
        const from = behind || eye.x < x + 16 ? 0 : chunk.cuts[part];
        const to = behind ? words : chunk.cuts[part + (eye.x > x ? 2 : 1)];
        this.packs[part].show(number, from, to);
      }
    }
    // Water can be seen through, so the farthest comes first.
    for (let i = near.length - 1; i >= 0; i--) {
      const number = near[i], chunk = this.chunks[number];
      if (!chunk?.sizes[2] || reveal[number] <= 0) continue;
      const sunk = (1 - reveal[number]) ** 2 * 46;
      if (this.inView((number % ACROSS) * 16 - HALF, Math.floor(number / ACROSS) * 16 - HALF, chunk.spans[2], sunk))
        this.packs[2].show(number, 0, chunk.sizes[2]);
    }
  }

  private inView(x: number, z: number, [low, high]: [number, number], sunk: number) {
    // Plants lean a little over the border of their chunk.
    this.box.min.set(x - 1, info.minY + low - 1 - sunk, z - 1);
    this.box.max.set(x + 17, info.minY + high + 2, z + 17);
    return this.frustum.intersectsBox(this.box);
  }

  render() {
    const u = this.uniforms;
    this.camera.updateMatrixWorld();
    this.trim(this.camera.position, this.camera);
    (u.unproject.value as THREE.Matrix4).multiplyMatrices(
      new THREE.Matrix4().extractRotation(this.camera.matrixWorld), this.camera.projectionMatrixInverse);
    if (!u.tiles.value || !u.tint.value) this.worldGroup.visible = false;
    else this.worldGroup.visible = true;
    const { scene, glow } = this.screen;
    // Draw a fraction of a pixel to the side; the gather pass knows by how much.
    const { projectionMatrix: lens, projectionMatrixInverse: unlens, matrixWorldInverse } = this.camera;
    const view = new THREE.Matrix4().multiplyMatrices(lens, matrixWorldInverse);
    const [sx, sy] = SHIFTS[this.turn++ % SHIFTS.length];
    const [ex, ey] = [lens.elements[8], lens.elements[9]];
    lens.elements[8] -= (2 * sx) / scene.width;
    lens.elements[9] -= (2 * sy) / scene.height;
    this.renderer.setRenderTarget(scene);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    [lens.elements[8], lens.elements[9]] = [ex, ey];
    const [sum, last] = this.turn % 2 ? this.sums : [this.sums[1], this.sums[0]];
    const g = this.passes.gather.uniforms;
    g.before.value = last.texture;
    g.beforeTexel.value.set(1 / last.width, 1 / last.height);
    g.depth.value = scene.depthTexture;
    g.shift.value.set(sx, sy);
    g.fresh.value = this.fresh ? 1 : 0;
    g.reproject.value.multiplyMatrices(this.lastView, new THREE.Matrix4().multiplyMatrices(this.camera.matrixWorld, unlens));
    this.pass(this.passes.gather, scene.texture, sum);
    this.lastView.copy(view);
    this.fresh = false;
    let from = scene.texture;
    glow.forEach((target, i) => {
      this.passes.shrink.uniforms.first.value = i === 0 ? 1 : 0;
      this.pass(this.passes.shrink, from, target);
      from = target.texture;
    });
    for (let i = glow.length - 1; i > 0; i--) this.pass(this.passes.grow, glow[i].texture, glow[i - 1]);
    this.passes.finish.uniforms.glow.value = glow[0].texture;
    this.passes.finish.uniforms.raysOn.value = this.drawRays();
    this.pass(this.passes.finish, sum.texture, null);
  }

  /** Sun rays, while the sun is in or near the picture. Returns their strength. */
  private drawRays() {
    const sun = (u: THREE.IUniform) => u.value as THREE.Vector3;
    const dir = this.uniforms.night.value > 0.5 ? sun(this.uniforms.moonDir) : sun(this.uniforms.sunDir);
    const at = this.camera.position.clone().addScaledVector(dir, 1000).project(this.camera);
    const ahead = this.camera.getWorldDirection(new THREE.Vector3()).dot(dir);
    const off = Math.max(Math.abs(at.x), Math.abs(at.y));
    const power = ahead <= 0 ? 0 : THREE.MathUtils.smoothstep(ahead, 0.1, 0.6) * (1 - THREE.MathUtils.smoothstep(off, 1.0, 1.7));
    if (power <= 0.01) return 0;
    this.passes.rays.uniforms.sunAt.value.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5);
    this.pass(this.passes.rays, this.screen.glow[1].texture, this.raysTarget);
    this.passes.finish.uniforms.rays.value = this.raysTarget!.texture;
    return power * 0.2;
  }
  get finish() {
    return this.passes.finish.uniforms;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }
  stop() {
    this.running = false;
  }
  /** Tints the picture and shows the water's surface from below. */
  setUnderwater(under: boolean) {
    this.finish.under.value = under ? 1 : 0;
    this.materials.water.side = under ? THREE.DoubleSide : THREE.FrontSide;
  }
  invalidateShadow() {
    this.shadowStale = true;
  }

  private frame = (now: number) => {
    if (!this.running) return;
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.own) return this.timeBrowser(dt * 1000);
    this.advance(dt);
    this.pace(dt);
  };

  /**
   * Learns how often this browser draws at all.
   *
   * Why: a phone that saves power stops at 30 pictures a second and some screens
   * at 50. No smaller picture changes that, so it must not count as too slow.
   */
  private timeBrowser(ms: number) {
    // No screen is faster than this; the very first turn can be cut short.
    if (ms > 3) this.turns.push(ms);
    if (this.turns.length < TIMED) return;
    // Other work of the page makes some turns longer, so the shorter ones tell.
    this.own = this.turns.sort((a, b) => a - b)[TIMED / 4];
  }

  /** One step of time and one picture. */
  advance(dt: number) {
    this.time += dt;
    this.uniforms.time.value = this.time;
    if (Math.abs(this.hourGoal - this.hour) > 0.0005) {
      this.hour += (this.hourGoal - this.hour) * Math.min(1, dt * 1.6);
      this.paintSky();
    }
    if (!this.revealHeld) {
      for (let i = 0; i < this.reveal.length; i++) {
        const since = !this.arrived[i] ? 0 : this.rising ? Math.min(1, (this.time - this.arrived[i]) / 0.7) : 1;
        this.reveal[i] = since === 0 ? 0 : 1 - (1 - since) ** 3;
      }
    }
    this.revealTexture.needsUpdate = true;
    this.onFrame.forEach((f) => f(dt, this.time));
    // The world hardly moves, so its shadows are redrawn only after a change.
    if (this.shadowStale && (this.time - this.shadowAt > 0.25 || this.shadowAt === 0) && this.loaded) this.drawShadow();
    this.render();
  }

  /**
   * Finds the finest picture this device can draw 60 times a second.
   *
   * After a level turned out too slow, it takes ever longer until it is tried
   * again: a picture that keeps changing its sharpness is worse than a soft one.
   */
  private pace(dt: number) {
    if (this.loaded < ACROSS * ACROSS || document.hidden) return;
    const g = this.group;
    g.pictures++;
    // One long pause, such as opening a menu, says nothing about the drawing.
    g.ms += Math.min(dt * 1000, 100);
    if (g.pictures < GROUP) return;
    const ms = g.ms / g.pictures, last = LEVELS.length - 1;
    g.pictures = g.ms = 0;
    const tooLong = Math.max(TOO_LONG, this.own * TOO_LONG_SHARE);
    g.smooth = ms < Math.max(SMOOTH, this.own * SMOOTH_SHARE) ? g.smooth + 1 : 0;
    g.bad = ms > tooLong ? g.bad + 1 : 0;
    if (g.bad && this.level === last) {
      if (ms > HOPELESS && g.bad > 2) this.onFail?.("too slow on this device");
    } else if (g.bad > 1 || ms > tooLong * 1.5) {
      this.patience *= WARIER;
      this.change(Math.min(last, this.level + (ms > tooLong * 2 ? 2 : 1)));
    } else if (g.smooth >= this.patience && this.level > 0) this.change(this.level - 1);
  }

  private change(level: number) {
    this.level = level;
    this.group.smooth = this.group.bad = 0;
    this.resize();
    this.onLevel?.(level);
  }
}
