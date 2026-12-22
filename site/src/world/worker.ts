/*
 * Runs the Rust mesher (mesher/) away from the page's own thread.
 *
 * Why: lighting and meshing 38 million blocks would freeze scrolling. The
 * worker owns the WebAssembly memory and posts finished vertex buffers.
 */
import table from "./blocks.json";
import { fetchFile } from "./common";
import info from "./world.json";

interface Mesher {
  memory: WebAssembly.Memory;
  input(size: number): number;
  take_table(): void;
  take_world(slot: number, sx: number, sz: number, sy: number): number;
  mesh(slot: number, cx: number, cz: number, bushy: number): void;
  mesh_at(part: number): number;
  mesh_len(part: number): number;
  mesh_cut(index: number): number;
  set_block(slot: number, x: number, y: number, z: number, block: number): number;
  look_from(slot: number, x: number, y: number, z: number, steps: number): number;
  chunks_at(): number;
}

export type Request =
  | { kind: "start"; base: string; bushy: boolean; order: number[] }
  | { kind: "set"; x: number; y: number; z: number; block: number }
  | { kind: "blast"; cells: [number, number, number][]; block: number }
  | { kind: "look"; x: number; y: number; z: number }
  | { kind: "small"; slot: number; sx: number; sz: number; sy: number; blocks: Uint8Array };

export interface ChunkMesh {
  kind: "chunk";
  slot: number;
  cx: number;
  cz: number;
  /** Solid blocks, plants and loose leaves, water, blocks deep underground. */
  parts: Uint32Array[];
  /** Words up to the end of the west, up and south, and east faces; solid, then deep; then where loose leaves begin. */
  cuts: number[];
}
export type Reply =
  | ChunkMesh
  | { kind: "coming"; part: number }
  | { kind: "world"; blocks: Uint8Array; tint: Uint8Array; lightMs: number }
  | { kind: "meshed"; slot: number; ms: number }
  | { kind: "failed"; reason: string };

let rust: Mesher;
let bushy = true;
const across = info.size / 16;

const send = (reply: Reply, move: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(reply, move);

function give(bytes: Uint8Array) {
  const at = rust.input(bytes.length);
  new Uint8Array(rust.memory.buffer, at, bytes.length).set(bytes);
}

function mesh(slot: number, cx: number, cz: number) {
  rust.mesh(slot, cx, cz, bushy ? 1 : 0);
  const parts = [0, 1, 2, 3].map((part) =>
    new Uint32Array(rust.memory.buffer, rust.mesh_at(part), rust.mesh_len(part)).slice(),
  );
  const cuts = [0, 1, 2, 3, 4, 5, 6].map((i) => rust.mesh_cut(i));
  send({ kind: "chunk", slot, cx, cz, parts, cuts }, parts.map((p) => p.buffer));
}

/** Meshes the chunks the last call to the mesher listed. */
function remesh(count: number) {
  const chunks = new Uint32Array(rust.memory.buffer, rust.chunks_at(), count).slice();
  for (const chunk of chunks) mesh(0, chunk % across, Math.floor(chunk / across));
}

/** After this many ms a download is judged, and later the second one against it. */
const PATIENCE = 4000;
/** A download that needs longer than this many ms from then on gets a rival. */
const LONG = 6000;

/** One download of a file, with what is needed to judge its speed. */
class Download {
  private got = 0;
  private size = 0;
  private since = performance.now();
  private stop = new AbortController();
  readonly whole: Promise<ArrayBuffer>;

  constructor(url: string, options: RequestInit, private tell: (part: number) => void) {
    this.whole = this.read(url, options);
    this.whole.catch(() => {}); // Whoever waits for the file hears of it too.
  }

  private async read(url: string, options: RequestInit) {
    const answer = await fetchFile(url, { ...options, signal: this.stop.signal });
    if (!answer.body) throw new Error(`${url}: empty`);
    this.size = Number(answer.headers.get("content-length"));
    const counted = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform: (piece, out) => {
        this.got += piece.length;
        // A server that packs the file again names the packed size, so this may pass the end.
        if (this.size) this.tell(Math.min(1, this.got / this.size));
        out.enqueue(piece);
      },
    });
    return new Response(answer.body.pipeThrough(counted)).arrayBuffer();
  }

  /** How many ms it still needs at its speed so far. */
  left() {
    return this.got && this.size ? ((this.size - this.got) / this.got) * (performance.now() - this.since) : Infinity;
  }

  cancel() {
    this.stop.abort();
  }
}

/**
 * Fetches a large file, telling the page how much of it is here.
 *
 * Why sometimes twice: about one connection in sixteen to the host of this site
 * was measured at 45 KB a second and stayed there, while others at the same
 * moment ran at 1,000. A request without credentials gets a connection of its
 * own in Chrome, so a crawling download gets a rival, and the slower of the two
 * is dropped. Firefox shares one connection; there the first simply goes on.
 */
async function download(url: string) {
  let told = 0;
  const tell = (part: number) => {
    if (part - told >= 0.01) send({ kind: "coming", part: (told = part) });
  };
  const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
  const first = new Download(url, {}, tell);
  const state = await Promise.race([first.whole.then(() => "here", () => "failed"), wait(PATIENCE).then(() => "coming")]);
  if (state === "here" || (state === "coming" && first.left() < LONG)) return first.whole;
  const second = new Download(url, { credentials: "omit", cache: "no-store" }, tell);
  const judge = setTimeout(() => {
    // Only a clear lead counts: the first already has more of the file.
    if (second.left() < first.left() * 0.7) first.cancel();
    else if (first.left() < Infinity) second.cancel();
  }, PATIENCE);
  try {
    return await Promise.any([first.whole, second.whole]);
  } finally {
    clearTimeout(judge);
    first.cancel();
    second.cancel();
  }
}

async function start(base: string, order: number[]) {
  const [code, packed] = await Promise.all([
    fetchFile(base + "world/mesher.wasm").then((r) => r.arrayBuffer()),
    download(base + "world/world.bin.gz"),
  ]);
  // Some servers already unpack .gz files; look at the bytes to tell.
  const head = new Uint8Array(packed, 0, 2);
  const zipped = head[0] === 0x1f && head[1] === 0x8b;
  const raw = zipped
    ? await new Response(
        new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer()
    : packed;
  const { instance } = await WebAssembly.instantiate(code);
  rust = instance.exports as unknown as Mesher;
  give(Uint8Array.from(table.blocks.flatMap((b) => [b.shape, ...b.faces, b.light, b.tint])));
  rust.take_table();
  const cells = info.size * info.size * info.height;
  const blocks = new Uint8Array(raw, 0, cells);
  const before = performance.now();
  give(blocks);
  if (!rust.take_world(0, info.size, info.size, info.height)) throw new Error("world size");
  const lightMs = performance.now() - before;
  const copy = blocks.slice();
  const tint = new Uint8Array(raw, cells).slice();
  send({ kind: "world", blocks: copy, tint, lightMs }, [copy.buffer, tint.buffer]);
  const from = performance.now();
  for (const chunk of order) mesh(0, chunk % across, Math.floor(chunk / across));
  send({ kind: "meshed", slot: 0, ms: performance.now() - from });
}

self.onmessage = (event: MessageEvent<Request>) => {
  const ask = event.data;
  if (ask.kind === "start") {
    bushy = ask.bushy;
    start(ask.base, ask.order).catch((e) => send({ kind: "failed", reason: String(e) }));
  } else if (ask.kind === "set") {
    remesh(rust.set_block(0, ask.x, ask.y, ask.z, ask.block));
  } else if (ask.kind === "blast") {
    // Many blocks at once: mesh every chunk they touch a single time.
    const chunks = new Set<number>();
    for (const [x, y, z] of ask.cells) {
      const count = rust.set_block(0, x, y, z, ask.block);
      new Uint32Array(rust.memory.buffer, rust.chunks_at(), count).forEach((c) => chunks.add(c));
    }
    for (const chunk of chunks) mesh(0, chunk % across, Math.floor(chunk / across));
  } else if (ask.kind === "look") {
    remesh(rust.look_from(0, ask.x, ask.y, ask.z, 40));
  } else {
    give(ask.blocks);
    rust.take_world(ask.slot, ask.sx, ask.sz, ask.sy);
    for (let z = 0; z < ask.sz / 16; z++) for (let x = 0; x < ask.sx / 16; x++) mesh(ask.slot, x, z);
  }
};
