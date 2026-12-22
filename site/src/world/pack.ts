/*
 * All chunks of the big world for one material, in one buffer on the graphics
 * card.
 *
 * Why: with a mesh for every chunk a picture took up to 2,700 drawing commands,
 * and the processors of phones and small laptops could not send them in time.
 * Here a picture is one command with a list of the pieces to draw. The vertices
 * name their own chunk (see mesher/src/mesh.rs), so nothing changes in between.
 */
import * as THREE from "three";

const QUAD_WORDS = 8, QUAD_BYTES = QUAD_WORDS * 4;
const INDEX_BYTES = 6 * 4;
/** Room for this many quads to begin with; it doubles when that is too little. */
const FIRST = 1 << 16;

interface Place { at: number; room: number }

/** three.js draws a mesh with these fields as one command with many pieces. */
interface Pieces {
  isBatchedMesh: true;
  _multiDrawStarts: Int32Array;
  _multiDrawCounts: Int32Array;
  _multiDrawCount: number;
  _matricesTexture: null;
  _indirectTexture: null;
  _colorsTexture: null;
}

/** The index that all quads share: two triangles for every four vertices. */
let index = new THREE.BufferAttribute(new Uint32Array(0), 1);
export function quadIndex(quads: number) {
  if (index.count < quads * 6) {
    const list = new Uint32Array(quads * 6);
    for (let q = 0, i = 0, v = 0; q < quads; q++, v += 4) {
      list[i++] = v;
      list[i++] = v + 1;
      list[i++] = v + 2;
      list[i++] = v + 2;
      list[i++] = v + 3;
      list[i++] = v;
    }
    index = new THREE.BufferAttribute(list, 1);
  }
  return index;
}

export class Pack {
  readonly mesh: THREE.Mesh & Pieces;
  private gl: WebGL2RenderingContext;
  private buffer: WebGLBuffer;
  private room = FIRST;
  private used = 0;
  private places = new Map<number, Place>();

  constructor(renderer: THREE.WebGLRenderer, material: THREE.Material, order: number, most: number) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.buffer = this.make(this.room);
    this.mesh = Object.assign(new THREE.Mesh(new THREE.BufferGeometry(), material), {
      isBatchedMesh: true as const,
      _multiDrawStarts: new Int32Array(most),
      _multiDrawCounts: new Int32Array(most),
      _multiDrawCount: 0,
      _matricesTexture: null, _indirectTexture: null, _colorsTexture: null,
    });
    this.mesh.renderOrder = order;
    // engine.ts lists only the chunks that are in view.
    this.mesh.frustumCulled = false;
    this.attach();
  }

  private make(quads: number) {
    const { gl } = this, buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer);
    gl.bufferData(gl.COPY_WRITE_BUFFER, quads * QUAD_BYTES, gl.STATIC_DRAW);
    return buffer;
  }

  private attach() {
    const { gl, mesh: { geometry } } = this;
    geometry.setAttribute("data", new THREE.GLBufferAttribute(this.buffer, gl.UNSIGNED_INT, 2, 4, this.room * 4) as unknown as THREE.BufferAttribute);
    geometry.setIndex(quadIndex(this.room));
  }

  private grow(need: number) {
    const { gl } = this, old = this.buffer;
    while (this.room < need) this.room *= 2;
    this.buffer = this.make(this.room);
    gl.bindBuffer(gl.COPY_READ_BUFFER, old);
    gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, this.used * QUAD_BYTES);
    gl.deleteBuffer(old);
    this.attach();
  }

  /** Stores a chunk, over its older self if it still fits there. */
  put(chunk: number, words: Uint32Array) {
    const quads = words.length / QUAD_WORDS;
    let place = this.places.get(chunk);
    if (!place || place.room < quads) {
      // The old room stays empty. Only digging and explosions get here, a few chunks at a time.
      if (this.used + quads > this.room) this.grow(this.used + quads);
      place = { at: this.used, room: quads };
      this.used += quads;
      this.places.set(chunk, place);
    }
    if (!quads) return;
    this.gl.bindBuffer(this.gl.COPY_WRITE_BUFFER, this.buffer);
    this.gl.bufferSubData(this.gl.COPY_WRITE_BUFFER, place.at * QUAD_BYTES, words);
  }

  /** Forgets what the last picture showed. */
  clear() {
    this.mesh._multiDrawCount = 0;
  }

  /** Lists a run of words of a chunk to be drawn. */
  show(chunk: number, from: number, to: number) {
    const place = this.places.get(chunk);
    if (!place || to <= from) return;
    const { _multiDrawStarts: starts, _multiDrawCounts: counts } = this.mesh;
    const start = (place.at + from / QUAD_WORDS) * INDEX_BYTES, count = ((to - from) / QUAD_WORDS) * 6;
    const last = this.mesh._multiDrawCount - 1;
    if (last >= 0 && starts[last] + counts[last] * 4 === start) {
      counts[last] += count;
      return;
    }
    starts[last + 1] = start;
    counts[last + 1] = count;
    this.mesh._multiDrawCount++;
  }
}
