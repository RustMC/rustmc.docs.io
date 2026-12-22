/*
 * GLSL for the block world: unpacking the mesher's vertices, light, water, sky
 * and the final picture. The vertex layout is documented in mesher/src/mesh.rs.
 */

const UNPACK = /* glsl */ `
in uvec2 data;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
uniform float time, wind;
uniform highp sampler2D reveal;
uniform float revealOn;

const vec3 NORMALS[7] = vec3[7](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1), vec3(0,1,0));

const vec3 FACE_U[6] = vec3[6](vec3(0,1,0), vec3(0,0,1), vec3(0,0,1), vec3(1,0,0), vec3(1,0,0), vec3(0,1,0));
const vec3 FACE_V[6] = vec3[6](vec3(0,0,1), vec3(0,1,0), vec3(1,0,0), vec3(0,0,1), vec3(0,1,0), vec3(1,0,0));

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

struct Vertex { vec3 at; vec3 world; vec3 normal; vec2 corner; ivec2 chunk; int face; int kind; float occlusion; };

Vertex unpack() {
  Vertex v;
  uint a = data.x;
  v.chunk = ivec2((data.y >> 26) & 31u, (a >> 28) | ((data.y >> 31) << 4));
  v.at = vec3(float(a & 31u) + float(v.chunk.x) * 16.0, float((a >> 10) & 255u), float((a >> 5) & 31u) + float(v.chunk.y) * 16.0);
  v.face = int((a >> 18) & 7u);
  v.normal = NORMALS[v.face];
  v.occlusion = float((a >> 21) & 3u);
  uint c = (a >> 23) & 3u;
  v.corner = vec2((c == 1u || c == 2u) ? 1.0 : 0.0, c >= 2u ? 1.0 : 0.0);
  v.kind = int((a >> 25) & 7u);
  vec3 cell = (modelMatrix * vec4(v.at, 1.0)).xyz;
  float s = v.corner.x, t = v.corner.y;
  if (PLANTS && (v.kind == 1 || v.kind == 2)) {
    vec2 off = (vec2(hash(cell.xz), hash(cell.zx + 7.0)) - 0.5) * 0.35;
    v.at += vec3(0.12 + 0.76 * s, t, v.kind == 1 ? 0.12 + 0.76 * s : 0.88 - 0.76 * s);
    v.at.xz += off + t * wind * 0.13 * vec2(sin(time * 1.7 + cell.x * 0.35 + cell.z * 0.2), cos(time * 1.3 + cell.z * 0.3));
  } else if (PLANTS && v.kind == 3) {
    v.at += vec3(s, 0.04, t);
  } else if (PLANTS && (v.kind == 4 || v.kind == 5)) {
    float turn = hash(cell.xz + cell.y) * 1.2 + (v.kind == 5 ? 1.5708 : 0.0);
    float r = (s - 0.5) * 1.62;
    v.at += vec3(0.5 + r * cos(turn), 0.5 + (t - 0.5) * 1.45, 0.5 + r * sin(turn));
    v.at += wind * 0.07 * vec3(sin(time * 1.4 + cell.x * 0.5 + cell.y * 0.4), sin(time * 1.1 + cell.z * 0.5), cos(time * 1.2 + cell.z * 0.4));
  } else if (v.kind == 7) {
    v.at.y -= 0.12;
  }
  // Quads of different sizes meet here; a hair of overlap hides the seams.
  if (v.face < 6 && OVERLAP) {
    float far = -(viewMatrix * vec4(cell, 1.0)).z;
    vec2 side = v.corner * 2.0 - 1.0;
    v.at += (FACE_U[v.face] * side.x + FACE_V[v.face] * side.y) * clamp(far, 0.0, 600.0) * 0.00016;
  }
  v.world = (modelMatrix * vec4(v.at, 1.0)).xyz;
  return v;
}

/* Chunks that are not loaded are thrown out of view; new ones rise into place. */
float shown(ivec2 chunk) {
  if (revealOn < 0.5) return 1.0;
  return texelFetch(reveal, chunk, 0).r;
}
`;

/*
 * What the fragments of a block need, in as few numbers as possible: handing
 * them over for a million corners is what small graphics chips spend their time
 * on. `plants` says whether this is for plants and loose leaves, or for blocks.
 */
const HANDED = (way: "in" | "out", plants: boolean) => /* glsl */ `
${way} vec3 vAt;
${way} vec4 vLight; // occlusion, sky, lamp, distance
flat ${way} int vLook; // layer 8, face 3, kind 3, tint 1
flat ${way} float vDrop;
${plants ? `${way} vec2 vCorner;` : ""}
`;

export const blockVertex = (plants: boolean) => /* glsl */ `
#define OVERLAP true
#define PLANTS ${plants}
precision highp float; precision highp int;
${UNPACK}
${HANDED("out", plants)}
void main() {
  Vertex v = unpack();
  float up = shown(v.chunk), drop = 1.0 - up;
  vDrop = drop * drop * 46.0;
  vAt = v.at;
  vLook = int(data.y & 255u) | v.face << 8 | v.kind << 11 | int((data.y >> 20) & 1u) << 14;
  ${plants ? "vCorner = v.corner;" : ""}
  vec4 eye = viewMatrix * vec4(v.world - vec3(0.0, vDrop, 0.0), 1.0);
  vLight = vec4(v.occlusion / 3.0, float((data.y >> 8) & 63u) / 60.0, float((data.y >> 14) & 63u) / 60.0, -eye.z);
  gl_Position = up <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * eye;
}`;

export const depthVertex = /* glsl */ `
#define OVERLAP true
#define PLANTS false
precision highp float; precision highp int;
${UNPACK}
void main() {
  Vertex v = unpack();
  gl_Position = shown(v.chunk) <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(v.world, 1.0);
}`;
export const depthFragment = /* glsl */ `precision mediump float; void main() {}`;

/** Sky colour, sun and haze; shared by everything that is lit. */
export const LIGHT = /* glsl */ `
uniform vec3 sunDir, sunColor, skyTop, skyLow, ground, haze;
uniform float hazeAmount, night, lampPower, plain, daylight;
uniform vec4 torch;
uniform highp sampler2DShadow shadowMap;
uniform mat4 shadowMatrix;
uniform float shadowOn;

float sunlight(vec3 world, vec3 normal) {
  if (shadowOn < 0.5) return 1.0;
  vec4 p = shadowMatrix * vec4(world + normal * 0.18, 1.0);
  vec3 s = p.xyz * 0.5 + 0.5;
  if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) return 1.0;
  vec2 px = 1.0 / vec2(textureSize(shadowMap, 0));
  float sum = 0.0;
  for (int i = 0; i < 4; i++)
    sum += texture(shadowMap, vec3(s.xy + (vec2(i & 1, i >> 1) - 0.5) * px * 1.5, s.z - 0.0006));
  return sum / 4.0;
}

vec3 lit(vec3 color, vec3 world, vec3 normal, float sky, float lamp, float occlusion, float leafy) {
  // Values between vertices can end up a hair outside their range.
  sky = clamp(sky, 0.0, 1.0); lamp = clamp(lamp, 0.0, 1.0); occlusion = clamp(occlusion, 0.0, 1.0);
  float open = pow(sky, 1.7);
  float facing = mix(max(dot(normal, sunDir), 0.0), 0.62, leafy);
  float sun = facing * smoothstep(0.55, 0.95, sky) * sunlight(world, normal);
  vec3 around = mix(ground, mix(skyLow, skyTop, 0.55), normal.y * 0.5 + 0.5);
  around *= 0.86 + 0.14 * abs(normal.x);
  float shade = mix(0.42, 1.0, occlusion);
  vec3 light = sunColor * sun * mix(0.75, 1.0, occlusion) + around * open * shade;
  light = light * daylight + vec3(0.024, 0.027, 0.036) * shade;
  light += vec3(1.0, 0.62, 0.27) * pow(lamp, 2.1) * lampPower * shade;
  // Three lamps in the grass light the sign from below at night.
  if (night > 0.02 && world.y > 100.0) {
    for (int i = 0; i < 3; i++) {
      vec3 to = vec3(float(i) * 52.0 - 46.0, 121.0, 124.0) - world;
      float d2 = dot(to, to);
      if (d2 < 6400.0) light += vec3(1.0, 0.60, 0.26) * night * 2.1 / (1.0 + d2 * 0.0045) * smoothstep(6400.0, 1600.0, d2) * max(dot(normal, to * inversesqrt(d2)), 0.12) * shade;
    }
  }
  // The torch in the visitor's hand: xyz is where it is, w how bright.
  if (torch.w > 0.0) {
    vec3 to = torch.xyz - world;
    float d = length(to);
    float reach = torch.w / (1.0 + d * d * 0.0042) * smoothstep(120.0, 20.0, d);
    light += vec3(1.0, 0.66, 0.34) * reach * (0.35 + 0.65 * max(dot(normal, to / max(d, 0.01)), 0.0)) * shade;
  }
  return color * mix(light, vec3(0.72 + 0.16 * normal.y + 0.08 * abs(normal.x)), plain);
}

vec3 hazy(vec3 color, float near, vec3 dir) {
  float f = 1.0 - exp(-pow(max(near, 0.0) * hazeAmount, 1.8));
  return mix(color, haze, f);
}
`;

export const blockFragment = (plants: boolean) => /* glsl */ `
#define PLANTS ${plants}
precision highp float; precision highp int; precision highp sampler2DArray;
uniform sampler2DArray tiles;
uniform sampler2D tint;
uniform float time, finer;
uniform vec3 pick;
uniform mat4 modelMatrix;
${HANDED("in", plants)}
layout(location = 0) out vec4 outColor;
${LIGHT}
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

void main() {
  int layer = vLook & 255, face = (vLook >> 8) & 7, kind = (vLook >> 11) & 7;
  // Even faces look along their axis, odd ones against it; plants stand upright.
  float way = (face & 1) == 0 ? 1.0 : -1.0;
  vec3 normal = face < 2 ? vec3(way, 0.0, 0.0) : face < 4 || face == 6 ? vec3(0.0, way, 0.0) : vec3(0.0, 0.0, way);
  // Worlds are moved but never turned.
  vec3 world = vAt + modelMatrix[3].xyz - vec3(0.0, vDrop, 0.0);
  float near = vLight.w;
  vec4 texel;
  ${plants ? `
    vec2 uv = kind == 3 ? vCorner : vec2(vCorner.x, 1.0 - vCorner.y);
    texel = texture(tiles, vec3(uv, float(layer)), finer);
    if (texel.a < 0.42) discard;
    if ((vLook >> 14) == 1) texel.rgb *= texture(tint, (world.xz + 200.0) / 400.0).rgb;
  ` : `
  if (layer == 255) {
    outColor = vec4(hazy(vec3(0.004, 0.005, 0.008), near, vec3(0.0)), 1.0);
    return;
  } else {
    vec2 uv = face < 2 ? vec2(vAt.z, -vAt.y) : face < 4 ? vAt.xz : vec2(vAt.x, -vAt.y);
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    // Turn every block's tile a different way so no pattern shows.
    vec3 cell = floor(world - normal * 0.5);
    float turn = hash3(cell);
    if (kind == 6) uv += vec2(time * 0.03, time * 0.05);
    else {
      if (turn > 0.5) uv.x = -uv.x;
      if ((face == 2 || face == 3) && fract(turn * 7.0) > 0.5) uv = uv.yx;
    }
    texel = textureGrad(tiles, vec3(uv, float(layer)), dx * exp2(finer), dy * exp2(finer));
    float grass = clamp((1.0 - texel.a) * 2.0, 0.0, 1.0);
    if (grass > 0.0) texel.rgb *= mix(vec3(1.0), texture(tint, (world.xz + 200.0) / 400.0).rgb, grass);
    texel.rgb *= 0.95 + 0.1 * fract(turn * 13.0);
  }
  `}
  vec3 color = lit(texel.rgb, world, normal, vLight.y, vLight.z, vLight.x, PLANTS ? 1.0 : 0.0);
  if (kind == 6) color = texel.rgb * (1.5 + 0.35 * sin(time * 0.9 + world.x * 0.4 + world.z * 0.3));
  // The block the player points at.
  vec3 q = world - normal * 0.02;
  if (!PLANTS && all(equal(floor(q), pick))) {
    vec3 e = abs(fract(q) - 0.5);
    float edge = face < 2 ? max(e.y, e.z) : face < 4 ? max(e.x, e.z) : max(e.x, e.y);
    color = mix(color, vec3(0.02), step(0.46, edge) * 0.8);
  }
  outColor = vec4(hazy(color, near, vec3(0.0)), 1.0);
}`;

export const waterVertex = /* glsl */ `
#define OVERLAP false
#define PLANTS false
precision highp float; precision highp int;
${UNPACK}
out vec3 vWorld;
flat out vec3 vNormal;
out float vDepth, vSky, vNear;
void main() {
  Vertex v = unpack();
  float up = shown(v.chunk);
  vWorld = v.world; vNormal = v.normal;
  vDepth = float((data.y >> 21) & 31u);
  vSky = float((data.y >> 8) & 63u) / 60.0;
  float drop = 1.0 - up;
  vWorld.y -= drop * drop * 46.0;
  vec4 eye = viewMatrix * vec4(vWorld, 1.0);
  vNear = -eye.z;
  gl_Position = up <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * eye;
}`;

export const waterFragment = /* glsl */ `
precision highp float;
uniform float time, mirrors;
uniform vec3 cameraPosition;
uniform mat4 viewMatrix, projectionMatrix;
uniform sampler2D before;
uniform highp sampler2D beforeDepth;
in vec3 vWorld;
flat in vec3 vNormal;
in float vDepth, vSky, vNear;
layout(location = 0) out vec4 outColor;
${LIGHT}
/* Looks for what the water mirrors in the picture before this one. The last
   value is how sure the answer is: 0 where the picture does not show it. */
vec4 mirrored(vec3 at, vec3 dir) {
  vec3 eye = (viewMatrix * vec4(at, 1.0)).xyz, step_ = mat3(viewMatrix) * dir;
  float far = 0.0, stride = 0.8;
  for (int i = 0; i < 26; i++) {
    far += stride;
    stride *= 1.22;
    vec3 p = eye + step_ * far;
    vec4 clip = projectionMatrix * vec4(p, 1.0);
    vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
    if (clip.w <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec4(0.0);
    float d = texture(beforeDepth, uv).r * 2.0 - 1.0;
    float seen = projectionMatrix[3][2] / (d + projectionMatrix[2][2]);
    float past = -p.z - seen;
    if (past > 0.0 && past < stride * 1.6 + 1.0) {
      vec2 edge = smoothstep(vec2(0.0), vec2(0.12), uv) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - uv);
      return vec4(min(texture(before, uv).rgb, vec3(3.0)), edge.x * edge.y);
    }
  }
  return vec4(0.0);
}
float wave(vec2 p) {
  return sin(p.x * 0.9 + time * 0.9) * 0.5 + sin(p.y * 1.3 - time * 0.7 + p.x * 0.4) * 0.35 + sin((p.x + p.y) * 2.3 + time * 1.3) * 0.18;
}
void main() {
  // Ripples move in steps of an eighth of a block, like everything else here.
  vec2 p = floor(vWorld.xz * 8.0) / 8.0;
  float calm = exp(-vNear * 0.007);
  vec3 eye = normalize(cameraPosition - vWorld);
  vec3 shallow = vec3(0.10, 0.40, 0.46), deep = vec3(0.018, 0.085, 0.20);
  float day = mix(1.0, 0.10, night);
  if (vNormal.y > 0.5) {
    vec3 n = normalize(vec3((wave(p) - wave(p + vec2(0.35, 0.0))) * calm, 5.2, (wave(p) - wave(p + vec2(0.0, 0.35))) * calm));
    if (eye.y < 0.0) n = -n;
    float rim = 0.03 + 0.97 * pow(1.0 - max(dot(n, eye), 0.0), 5.0);
    float thick = 1.0 - exp(-max(vDepth, 0.0) * 0.22);
    vec3 body = mix(shallow, deep, thick) * day * (0.35 + 0.65 * clamp(vSky, 0.0, 1.0));
    vec3 r = reflect(-eye, n);
    vec3 mirror = mix(skyLow, skyTop, clamp(r.y * 1.6, 0.0, 1.0));
    if (mirrors > 0.5 && eye.y > 0.0) {
      vec4 found = mirrored(vWorld, normalize(r * vec3(1.0, 1.0, 1.0)));
      mirror = mix(mirror, found.rgb, found.a);
      rim = max(rim, 0.22 * found.a);
    }
    float sun = sunlight(vWorld, vec3(0.0, 1.0, 0.0));
    vec3 color = mix(body * (0.7 + 0.3 * sun), mirror, rim * 0.85);
    color += sunColor * pow(max(dot(r, sunDir), 0.0), 420.0) * 3.0 * sun * vSky;
    float foam = (1.0 - smoothstep(0.7, 1.7, vDepth)) * step(0.35, fract(wave(p * 1.7) * 0.8 + 0.5));
    color += foam * 0.10 * day * calm;
    outColor = vec4(hazy(color, vNear, vec3(0.0)), mix(0.58, 0.95, thick));
  } else {
    // The cut through the water: glass that darkens with depth.
    float below = clamp((63.0 - vWorld.y) / 34.0, 0.0, 1.0);
    vec3 color = mix(shallow * 1.15, deep * 1.3, below) * mix(1.0, 0.16, night) * (0.8 + 0.2 * vSky);
    float line = smoothstep(62.55, 62.75, vWorld.y);
    outColor = vec4(hazy(color + line * 0.25 * day, vNear, vec3(0.0)), mix(0.62, 0.86, below));
  }
}`;

export const skyVertex = /* glsl */ `
precision highp float;
in vec3 position;
uniform mat4 unproject;
out vec3 vRay;
void main() {
  vec4 far = unproject * vec4(position.xy, 1.0, 1.0);
  vRay = far.xyz / far.w;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;
export const skyFragment = /* glsl */ `
precision highp float;
uniform vec3 sunDir, sunColor, skyTop, skyLow, haze, moonDir;
uniform float night, time, dusk;
in vec3 vRay;
layout(location = 0) out vec4 outColor;
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
/* Distance from the middle of a square in the sky. */
float square(vec3 ray, vec3 at) {
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), at)), up = cross(at, side);
  vec3 p = ray / max(dot(ray, at), 0.001);
  return dot(ray, at) <= 0.0 ? 9.0 : max(abs(dot(p, side)), abs(dot(p, up)));
}
/* Curtains of light, drawn in squares like the rest of the sky. */
vec3 aurora(vec3 ray) {
  if (ray.y < 0.03 || ray.z > 0.35) return vec3(0.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float up = float(i) / 9.0;
    vec2 p = ray.xz * (0.62 + up * 0.5) / (ray.y + 0.13);
    p = floor(p * 30.0) / 30.0;
    float bend = sin(p.x * 1.7 + time * 0.05) * 0.55 + sin(p.x * 4.3 - time * 0.08) * 0.16;
    float line = abs(p.y + 1.75 + bend);
    float folds = 0.45 + 0.55 * sin(p.x * 11.0 + sin(p.x * 3.0 + time * 0.12) * 2.5);
    sum += mix(vec3(0.08, 0.95, 0.52), vec3(0.52, 0.22, 0.95), up) * exp(-line * 9.0) * folds * (1.0 - up * 0.75);
  }
  return sum * 0.24 * smoothstep(0.03, 0.16, ray.y) * smoothstep(0.35, -0.1, ray.z);
}
void main() {
  vec3 ray = normalize(vRay);
  float h = ray.y;
  vec3 color = mix(skyLow, skyTop, pow(clamp(h, 0.0, 1.0), 0.55));
  color = mix(color, haze, exp(-abs(h) * 9.0) * 0.8);
  if (h < 0.0) color = mix(color, haze, 0.6) * mix(1.0, 0.86, clamp(-h * 1.5, 0.0, 1.0));
  float toward = max(dot(ray, sunDir), 0.0);
  color += sunColor * (pow(toward, 6.0) * 0.05 + pow(toward, 60.0) * 0.12);
  // At sunset the sky glows around the sun, in a wide low band.
  float flat_ = max(dot(normalize(ray * vec3(1.0, 2.6, 1.0)), normalize(sunDir * vec3(1.0, 2.6, 1.0))), 0.0);
  color += vec3(1.0, 0.42, 0.13) * (pow(flat_, 5.0) * 0.42 + pow(flat_, 40.0) * 0.75) * dusk * (1.0 - night);
  color += mix(vec3(6.0, 5.2, 3.4), vec3(9.0, 4.6, 1.7), dusk) * step(square(ray, sunDir), 0.045) * (1.0 - night);
  if (night > 0.05) color += aurora(ray) * night;
  float moon = square(ray, moonDir);
  color = mix(color, vec3(0.95, 1.0, 1.12) * (0.8 + 0.2 * step(0.5, fract(ray.x * 60.0) )), step(moon, 0.036) * night);
  vec3 cell = floor(ray * 170.0);
  color += step(0.9985, hash(cell)) * night * smoothstep(0.02, 0.3, h) * (0.5 + 0.5 * sin(time * 1.5 + hash(cell + 3.0) * 40.0)) * 0.9;
  outColor = vec4(color, 1.0);
}`;

export const cloudVertex = /* glsl */ `
precision highp float;
in vec3 position, normal;
in vec4 place;
in vec3 size;
uniform mat4 viewMatrix, projectionMatrix;
uniform float time;
out vec3 vNormal;
out float vNear, vFade;
void main() {
  vec3 at = place.xyz;
  at.x = mod(at.x + time * 0.9 + 900.0, 1800.0) - 900.0;
  // Clouds slide in and out at the ends instead of popping.
  vFade = smoothstep(900.0, 700.0, abs(at.x));
  vec3 world = at + position * size * vFade;
  vNormal = normal;
  vec4 eye = viewMatrix * vec4(world, 1.0);
  vNear = -eye.z;
  gl_Position = projectionMatrix * eye;
}`;
export const cloudFragment = /* glsl */ `
precision highp float;
uniform vec3 sunDir, sunColor, skyTop, skyLow, haze;
uniform float night, opacity;
in vec3 vNormal;
in float vNear, vFade;
layout(location = 0) out vec4 outColor;
void main() {
  float sun = max(dot(vNormal, sunDir), 0.0);
  vec3 color = mix(vec3(0.80, 0.86, 0.95), vec3(1.05), 0.5 + 0.5 * vNormal.y) * mix(1.0, 0.13, night);
  color += sunColor * sun * 0.12;
  color = mix(color, haze, 1.0 - exp(-pow(vNear * 0.0011, 2.0)));
  outColor = vec4(color, opacity * vFade);
}`;

export const screenVertex = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Halves the picture; the first step also keeps only what is bright. */
export const shrinkFragment = /* glsl */ `
precision highp float;
uniform sampler2D source;
uniform vec2 texel;
uniform float first;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
vec3 take(vec2 o) {
  vec3 c = min(texture(source, vUv + o * texel).rgb, vec3(12.0));
  if (first > 0.5) c *= smoothstep(0.95, 1.9, max(c.r, max(c.g, c.b)));
  return c;
}
void main() {
  vec3 c = take(vec2(0.0)) * 4.0 + take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0));
  outColor = vec4(c / 8.0, 1.0);
}`;
/** Smears what is bright away from the sun: shafts between trees and letters. */
export const raysFragment = /* glsl */ `
precision highp float;
uniform sampler2D source;
uniform vec2 sunAt;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
void main() {
  vec2 way = (sunAt - vUv) / 40.0;
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 at = vUv + way * jitter;
  vec3 sum = vec3(0.0);
  float left = 1.0;
  for (int i = 0; i < 40; i++) {
    sum += texture(source, at).rgb * left;
    left *= 0.965;
    at += way;
  }
  outColor = vec4(sum / 40.0, 1.0);
}`;
export const growFragment = /* glsl */ `
precision highp float;
uniform sampler2D source;
uniform vec2 texel;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
void main() {
  vec3 c = vec3(0.0);
  c += texture(source, vUv + texel * vec2(-2.0, 0.0)).rgb + texture(source, vUv + texel * vec2(2.0, 0.0)).rgb;
  c += texture(source, vUv + texel * vec2(0.0, -2.0)).rgb + texture(source, vUv + texel * vec2(0.0, 2.0)).rgb;
  c += 2.0 * (texture(source, vUv + texel * vec2(-1.0, 1.0)).rgb + texture(source, vUv + texel).rgb);
  c += 2.0 * (texture(source, vUv + texel * vec2(1.0, -1.0)).rgb + texture(source, vUv - texel).rgb);
  outColor = vec4(c / 12.0, 1.0);
}`;
/**
 * Adds the newest picture to the ones before it.
 *
 * Why: every picture is drawn a fraction of a pixel to the side of the last.
 * Together they hold several samples for each pixel of the screen, which is
 * sharper than any single picture this graphics card could draw in time, and
 * without stair steps. Old colours follow the camera through the depth, and are
 * kept within the range of their new neighbours so that nothing leaves a trail.
 */
export const gatherFragment = /* glsl */ `
precision highp float;
uniform sampler2D source, before;
uniform highp sampler2D depth;
uniform vec2 texel, beforeTexel, shift;
uniform mat4 reproject;
uniform float fresh;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
// Kept as the root of c / (1 + c): it holds glaring light in ten bits, and one
// glaring sample cannot outweigh the others.
vec3 calm(vec3 c) { return sqrt(c / (1.0 + max(c.r, max(c.g, c.b)))); }
/* A smooth look-up that stays sharp (Catmull-Rom) where the plain one blurs. */
vec3 old(vec2 uv) {
  vec2 at = uv / beforeTexel, mid = floor(at - 0.5) + 0.5, f = at - mid;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
  vec2 p0 = (mid - 1.0) * beforeTexel, p3 = (mid + 2.0) * beforeTexel, p12 = (mid + w2 / w12) * beforeTexel;
  vec4 sum = vec4(texture(before, vec2(p12.x, p0.y)).rgb, 1.0) * w12.x * w0.y
    + vec4(texture(before, vec2(p0.x, p12.y)).rgb, 1.0) * w0.x * w12.y
    + vec4(texture(before, p12).rgb, 1.0) * w12.x * w12.y
    + vec4(texture(before, vec2(p3.x, p12.y)).rgb, 1.0) * w3.x * w12.y
    + vec4(texture(before, vec2(p12.x, p3.y)).rgb, 1.0) * w12.x * w3.y;
  return max(sum.rgb / sum.a, 0.0);
}
void main() {
  vec2 size = 1.0 / texel, at = vUv * size + shift;
  ivec2 cell = ivec2(floor(at)), last = ivec2(size) - 1;
  vec3 sum = vec3(0.0), mean = vec3(0.0), square = vec3(0.0);
  float weight = 0.0, best = 0.0, nearest = 1.0;
  // This sample and the four beside it.
  for (int i = 0; i < 5; i++) {
    ivec2 p = cell + ivec2(i == 1 ? 1 : i == 2 ? -1 : 0, i == 3 ? 1 : i == 4 ? -1 : 0);
    vec2 off = vec2(p) + 0.5 - at;
    p = clamp(p, ivec2(0), last);
    vec3 c = calm(texelFetch(source, p, 0).rgb);
    nearest = min(nearest, texelFetch(depth, p, 0).r);
    float w = exp(-2.6 * dot(off, off));
    sum += c * w;
    weight += w;
    best = max(best, w);
    mean += c;
    square += c * c;
  }
  vec3 now = sum / weight;
  mean /= 5.0;
  vec3 spread = sqrt(max(square / 5.0 - mean * mean, 0.0)) * 1.5 + 0.002;
  // The nearest thing around decides how the pixel moved, so edges stay whole.
  vec4 back = reproject * vec4(vec3(vUv, nearest) * 2.0 - 1.0, 1.0);
  vec2 was = back.xy / back.w * 0.5 + 0.5;
  bool gone = back.w <= 0.0 || any(lessThan(was, vec2(0.0))) || any(greaterThan(was, vec2(1.0)));
  float moved = length((was - vUv) / beforeTexel);
  // A sample right on this pixel counts more than one beside it.
  float take = mix(0.06, 0.14, smoothstep(0.0, 6.0, moved)) * mix(0.35, 1.0, best);
  if (gone) take = 1.0;
  vec3 past = clamp(old(was), mean - spread, mean + spread);
  float grain = fract(sin(dot(gl_FragCoord.xy + shift * 97.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  outColor = vec4(mix(past, now, max(take, fresh)) + grain / 1023.0, 1.0);
}`;
export const finishFragment = /* glsl */ `
precision highp float;
uniform sampler2D source, glow, rays;
uniform float glowAmount, exposure, under, raysOn, sharpen, shade;
uniform vec2 texel;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
/* Rolls off highlights but leaves the middle tones, so grass stays grass. */
vec3 tone(vec3 c) {
  c *= exposure;
  // Khronos-style shoulder: straight up to 0.72, then easing towards white.
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.72) return c;
  float d = 0.28, eased = 1.0 - d * d / (peak + d - 0.72);
  c *= eased / peak;
  return mix(c, vec3(eased), 1.0 - 1.0 / (0.12 * (peak - eased) + 1.0));
}
/* Brings out fine detail, but never past the brightest and darkest neighbour. */
vec3 crisp() {
  vec3 m = texture(source, vUv).rgb;
  vec3 a = texture(source, vUv - vec2(texel.x, 0.0)).rgb, b = texture(source, vUv + vec2(texel.x, 0.0)).rgb;
  vec3 c = texture(source, vUv - vec2(0.0, texel.y)).rgb, d = texture(source, vUv + vec2(0.0, texel.y)).rgb;
  vec3 low = min(m, min(min(a, b), min(c, d))), high = max(m, max(max(a, b), max(c, d)));
  m = clamp(m + (m * 4.0 - a - b - c - d) * sharpen, low, high);
  // Back from the form in which gatherFragment keeps colours.
  m *= m;
  return m / max(1.0 - max(m.r, max(m.g, m.b)), 0.001);
}
void main() {
  vec3 c = crisp();
  c += texture(glow, vUv).rgb * glowAmount;
  if (raysOn > 0.0) c += texture(rays, vUv).rgb * raysOn;
  // A little darker towards the corners, as through a lens.
  vec2 off = vUv - 0.5;
  c *= 1.0 - shade * smoothstep(0.25, 0.85, length(off));
  if (under > 0.5) c = c * vec3(0.35, 0.72, 0.95) + vec3(0.0, 0.03, 0.07);
  c = clamp(tone(c), 0.0, 1.0);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  outColor = vec4(c + (grain - 0.5) / 255.0, 1.0);
}`;

/** The crabs: plain coloured parts, lit like the blocks around them. */
export const figureVertex = /* glsl */ `
precision highp float;
in vec3 position, normal;
in vec2 uv;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
out vec3 vWorld, vNormal;
out vec2 vUv;
out float vNear;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  vec4 eye = viewMatrix * world;
  vNear = -eye.z;
  gl_Position = projectionMatrix * eye;
}`;
export const figureFragment = /* glsl */ `
precision highp float;
uniform sampler2D skin;
uniform float sky, lamp;
in vec3 vWorld, vNormal;
in vec2 vUv;
in float vNear;
layout(location = 0) out vec4 outColor;
${LIGHT}
void main() {
  vec3 color = texture(skin, vUv).rgb;
  outColor = vec4(hazy(lit(color, vWorld, normalize(vNormal), sky, lamp, 1.0, 0.0), vNear, vec3(0.0)), 1.0);
}`;
