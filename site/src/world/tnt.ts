/*
 * TNT for walking around: throw it, watch it blink, and look at the hole.
 *
 * This is a toy of the page, not a feature of the RustMC server.
 */
import * as THREE from "three";
import { blockId, randomFrom } from "./common";
import info from "./world.json";
import { blockAt, isSolid } from "./crabs";
import { type Engine, HALF } from "./engine";
import { figureFragment, figureVertex } from "./shaders";

const BEDROCK = blockId("bedrock"), WATER = blockId("water");
const FUSE = 2.4, REACH = 5.2, BITS = 150;

interface Charge { mesh: THREE.Mesh; speed: THREE.Vector3; left: number; bright: THREE.IUniform }
interface Bit { at: THREE.Vector3; speed: THREE.Vector3; turn: THREE.Vector3; size: number; left: number }

/** Red sides with a pale band, drawn here pixel by pixel. */
function skin() {
  const data = new Uint8Array(32 * 16 * 4);
  const random = randomFrom(5);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 32; x++) {
      const top = x >= 16, band = y > 5 && y < 10, stick = x % 4 === 0, wobble = 0.9 + random() * 0.15;
      const fuse = top && ((x - 16) % 5 === 2 && y % 5 === 2);
      const c = fuse ? [48, 44, 40] : top ? [196, 74, 58] : band ? [232, 226, 210] : stick ? [150, 40, 32] : [205, 62, 46];
      data.set([...c.map((v) => v * wobble), 255], (y * 32 + x) * 4);
    }
  const texture = new THREE.DataTexture(data, 32, 16);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class Tnt {
  onBang: ((strength: number) => void) | null = null;
  /** How hard the picture shakes right now. */
  shake = 0;
  private charges: Charge[] = [];
  private bits: Bit[] = [];
  private cubes: THREE.InstancedMesh;
  private box: THREE.BoxGeometry;
  private map = skin();
  private flash = 0;
  private spot = new THREE.Vector3();

  constructor(private engine: Engine) {
    this.box = new THREE.BoxGeometry(0.98, 0.98, 0.98);
    const uv = this.box.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) / 2 + (i >= 8 && i < 16 ? 0.5 : 0));
    // Debris is speckled with dirt and stone; instances only differ in place.
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: figureVertex.replace("uniform mat4 modelMatrix", "in mat4 instanceMatrix;\nuniform mat4 modelMatrix").replaceAll("modelMatrix * vec4(position", "modelMatrix * instanceMatrix * vec4(position").replace("mat3(modelMatrix) * normal", "mat3(instanceMatrix) * normal"),
      fragmentShader: figureFragment.replace("void main()", "float speck(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nvoid main()").replace("texture(skin, vUv).rgb", "mix(vec3(0.22, 0.13, 0.08), vec3(0.26, 0.26, 0.27), step(0.6, speck(floor(vUv * 4.0)))) * (0.75 + 0.5 * speck(floor(vUv * 8.0) + 9.0))"),
      uniforms: { ...engine.uniforms, skin: { value: this.map }, sky: { value: 1 }, lamp: { value: 0 } },
    });
    this.cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, BITS);
    this.cubes.count = 0;
    this.cubes.frustumCulled = false;
    engine.scene.add(this.cubes);
    engine.onFrame.push((dt) => this.step(dt));
  }

  throw(from: THREE.Vector3, way: THREE.Vector3) {
    if (this.charges.length > 5) return;
    const bright = { value: 0 };
    const mesh = new THREE.Mesh(this.box, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: figureVertex,
      fragmentShader: figureFragment.replace("uniform float sky, lamp;", "uniform float sky, lamp, bright;").replace("vec3 color = texture(skin, vUv).rgb;", "vec3 color = mix(texture(skin, vUv).rgb, vec3(1.6), bright);"),
      uniforms: { ...this.engine.uniforms, skin: { value: this.map }, sky: { value: 1 }, lamp: { value: 0.2 }, bright },
    }));
    mesh.position.copy(from).addScaledVector(way, 1.2);
    this.engine.scene.add(mesh);
    this.charges.push({ mesh, bright, speed: way.clone().multiplyScalar(15).add(new THREE.Vector3(0, 4, 0)), left: FUSE });
  }

  /** True while a bang lights up its surroundings. */
  get flashing() {
    return this.flash > 0;
  }

  /** Forgets everything in the air, when somebody leaves the world. */
  clear() {
    this.charges.forEach((c) => this.drop(c));
    this.charges = [];
    this.bits = [];
    this.cubes.count = 0;
    this.shake = this.flash = 0;
  }

  private drop(charge: Charge) {
    this.engine.scene.remove(charge.mesh);
    (charge.mesh.material as THREE.Material).dispose();
  }

  private wall(at: THREE.Vector3) {
    return isSolid(blockAt(this.engine, at.x, at.y, at.z)) || Math.abs(at.x) > HALF || Math.abs(at.z) > HALF;
  }

  private step(dt: number) {
    this.shake = Math.max(0, this.shake - dt * 1.6);
    for (const charge of [...this.charges]) {
      charge.left -= dt;
      charge.speed.y -= 24 * dt;
      for (const axis of ["x", "z", "y"] as const) {
        const next = charge.mesh.position.clone();
        next[axis] += charge.speed[axis] * dt + Math.sign(charge.speed[axis]) * 0.45;
        if (this.wall(next)) {
          charge.speed[axis] *= -0.3;
          if (axis === "y") charge.speed.multiplyScalar(0.7);
        } else charge.mesh.position[axis] += charge.speed[axis] * dt;
      }
      charge.bright.value = Math.sin(charge.left * charge.left * 9) > 0.35 ? 0.75 : 0;
      charge.mesh.scale.setScalar(charge.left < 0.25 ? 1.3 - charge.left * 1.2 : 1);
      if (charge.left <= 0) this.bang(charge);
    }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 3.2);
      this.engine.uniforms.torch.value.set(this.spot.x, this.spot.y + 1, this.spot.z, this.flash * 7);
    }
    if (!this.bits.length) return;
    const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
    this.bits = this.bits.filter((b) => (b.left -= dt) > 0);
    this.bits.forEach((bit, i) => {
      bit.speed.y -= 26 * dt;
      const next = bit.at.clone().addScaledVector(bit.speed, dt);
      if (this.wall(next)) {
        bit.speed.multiplyScalar(0.35);
        bit.speed.y = Math.abs(bit.speed.y) * 0.6;
      } else bit.at.copy(next);
      turn.setFromEuler(new THREE.Euler(bit.turn.x * bit.left, bit.turn.y * bit.left, bit.turn.z * bit.left));
      this.cubes.setMatrixAt(i, matrix.compose(bit.at, turn, size.setScalar(bit.size * Math.min(1, bit.left * 2))));
    });
    this.cubes.count = this.bits.length;
    this.cubes.instanceMatrix.needsUpdate = true;
  }

  private bang(charge: Charge) {
    const at = charge.mesh.position;
    this.drop(charge);
    this.charges.splice(this.charges.indexOf(charge), 1);
    const cells: [number, number, number][] = [];
    const centre = [at.x + HALF, at.y - info.minY, at.z + HALF];
    for (let y = Math.floor(centre[1] - REACH); y <= centre[1] + REACH; y++)
      for (let z = Math.floor(centre[2] - REACH); z <= centre[2] + REACH; z++)
        for (let x = Math.floor(centre[0] - REACH); x <= centre[0] + REACH; x++) {
          if (x < 0 || y < 1 || z < 0 || x >= info.size || y >= info.height || z >= info.size) continue;
          const far = Math.hypot(x + 0.5 - centre[0], (y + 0.5 - centre[1]) * 1.15, z + 0.5 - centre[2]);
          if (far > REACH - Math.random() * 1.7) continue;
          const i = (y * info.size + z) * info.size + x, block = this.engine.blocks![i];
          if (block === 0 || block === BEDROCK || block === WATER) continue;
          this.engine.blocks![i] = 0;
          cells.push([x, y, z]);
        }
    if (cells.length) this.engine.ask({ kind: "set", cells, block: 0 });
    for (let i = 0; i < 60 && this.bits.length < BITS; i++) {
      const way = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize();
      this.bits.push({
        at: at.clone().addScaledVector(way, 1 + Math.random() * 2), speed: way.multiplyScalar(8 + Math.random() * 14),
        turn: new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(9), size: 0.12 + Math.random() * 0.3, left: 1.4 + Math.random() * 1.4,
      });
    }
    const near = Math.max(0, 1 - this.engine.camera.position.distanceTo(at) / 45);
    this.shake = Math.min(1, this.shake + near);
    this.spot.copy(at);
    this.flash = 1;
    this.onBang?.(0.25 + near * 0.75);
  }
}
