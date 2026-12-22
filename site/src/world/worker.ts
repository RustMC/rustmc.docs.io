/*
 * Runs the Rust mesher (mesher/) away from the page's own thread.
 *
 * Why: lighting and meshing 38 million blocks would freeze scrolling. The
 * worker owns the WebAssembly memory and posts finished vertex buffers.
 */
import table from "./blocks.json";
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

/** Reads a file and tells how much of it is here, 0 to 1. Why: on a slow line the world takes a minute. */
async function download(url: string) {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) throw new Error(`${url}: ${answer.status}`);
  const size = Number(answer.headers.get("content-length"));
  let got = 0, told = 0;
  const counted = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(piece, out) {
      got += piece.length;
      // A server that packs the file again names the packed size, so this may pass the end.
      const part = size ? Math.min(1, got / size) : 0;
      if (part - told >= 0.01) send({ kind: "coming", part: (told = part) });
      out.enqueue(piece);
    },
  });
  return new Response(answer.body.pipeThrough(counted)).arrayBuffer();
}

async function start(base: string, order: number[]) {
  const [code, packed] = await Promise.all([
    fetch(base + "world/mesher.wasm").then((r) => r.arrayBuffer()),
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
