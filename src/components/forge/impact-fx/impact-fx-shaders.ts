// ░▒▓ IMPACT FX SHADERS — GLSL ports of SquigglyFish's "Godot 4 Hit & Impact VFX + SFX" sampler (CC0 1.0) ▓▒░
// and of the same author's "Godot 4 Earth, Water & Wind Spells VFX + SFX" sampler (CC0 1.0): the earth*, ripple,
// pool, water*, blob, foam and wind* shaders below.
// Each layer is an InstancedMesh; per instance: aAge (0..1 of its life) and aSeed (a random number: Godot's
// INSTANCE_CUSTOM.z, the anim offset). Shaders that list them in `uses` also get aAngle (the particle's angle in
// radians, INSTANCE_CUSTOM.x, with its angular velocity), aTime (seconds since the particle started: Godot's TIME,
// which only drives motion that has no start of its own) and aData (four numbers per instance from the layer).
// The billboarding the Godot shaders did in vertex() is done on the CPU (ImpactFx.tsx sets each instance's
// matrix), so these vertex shaders only shrink or stretch the quad. The depth fade (FX_SOFT) is left out.
// The Earth, Water & Wind shaders are written as in Godot: `UV` there is (vUv.x, 1 - vUv.y) here (Godot's UV.y runs
// down a quad; on a ground plane both put UV (0,0) at -x,-z), FRONT_FACING is gl_FrontFacing, Godot's bools are floats.

import * as THREE from 'three'

const COMMON = /* glsl */ `
varying vec2 vUv;
varying float vAge;
varying float vSeed;
float fx_hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float fx_noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fx_hash(i), fx_hash(i + vec2(1.0, 0.0)), f.x), mix(fx_hash(i + vec2(0.0, 1.0)), fx_hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fx_fbm(vec2 p) { return fx_noise(p) * 0.5 + fx_noise(p * 2.03 + 17.0) * 0.3 + fx_noise(p * 4.1 + 43.0) * 0.2; }
`

/** Per-instance values a shader reads besides aAge and aSeed (ImpactFx.tsx fills only the ones listed). */
export type InstanceInput = 'angle' | 'time' | 'data'

function instanceVaryings(uses: InstanceInput[]): string {
  return [uses.includes('angle') ? 'varying float vAngle;' : '', uses.includes('time') ? 'varying float vTime;' : ''].join('\n')
}

function vertex(def: ShaderDef): string {
  const uses = def.uses ?? []
  return /* glsl */ `
attribute float aAge;
attribute float aSeed;
${uses.includes('angle') ? 'attribute float aAngle;' : ''}
${uses.includes('time') ? 'attribute float aTime;' : ''}
${uses.includes('data') ? 'attribute vec4 aData;' : ''}
${instanceVaryings(uses)}
varying vec2 vUv;
varying float vAge;
varying float vSeed;
varying vec3 vViewPos;
${def.shared ?? ''}
void main() {
  vUv = uv;
  vAge = aAge;
  vSeed = aSeed;
  ${uses.includes('angle') ? 'vAngle = aAngle;' : ''}
  ${uses.includes('time') ? 'vTime = aTime;' : ''}
  float age = aAge;
  vec3 pos = position;
  ${def.vertexMod}
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`
}

function fragment(def: ShaderDef): string {
  return /* glsl */ `
${COMMON}
varying vec3 vViewPos;
${instanceVaryings(def.uses ?? [])}
${def.shared ?? ''}
${def.uniforms}
void main() {
  float age = vAge;
  vec3 ALBEDO = vec3(1.0);
  float ALPHA = 1.0;
  ${def.body}
  if (ALPHA <= 0.002) discard;
  gl_FragColor = vec4(ALBEDO, ALPHA);
  #include <colorspace_fragment>
}`
}

const TAU = '6.28318530718'
const PI = '3.14159265359'

export type ShaderId = 'flash' | 'lines' | 'ring' | 'star' | 'shard' | 'spark' | 'twinkle' | 'plasma' | 'arcs' | 'groundRing' | 'groundCracks' | 'puff' | 'chunk'
  | 'earthCracks' | 'earthSpike' | 'earthRock' | 'ripple' | 'pool' | 'waterSplash' | 'waterBand' | 'blob' | 'foam'
  | 'windSwirl' | 'windDust' | 'windFunnel' | 'windWisp' | 'windLeaf'
  | 'skyPillar' | 'skyShock' | 'groundGlow' | 'mote' | 'glassPane' | 'prismShard' | 'inkBloom' | 'confetti' | 'streamer' | 'popBurst'

interface ShaderDef {
  vertexMod: string
  uniforms: string
  body: string
  blend: 'add' | 'mix' | 'opaque'
  defaults: Record<string, number | [number, number, number, number] | [number, number, number]>
  /** Per-instance inputs it reads (see InstanceInput). */
  uses?: InstanceInput[]
  /** Declarations both stages see: uniforms the vertex stage reads, varyings, helpers. */
  shared?: string
  /** Uniforms whose three numbers are a vector, not a colour (no sRGB conversion). */
  vectors?: string[]
  /** Godot's default cull_back (the opaque rocks and spikes); everything else is cull_disabled. */
  front?: boolean
}

// Shared by the Earth, Water & Wind shaders: Godot's TAU and PI, and the rock shaders' sin hash and value noise.
const GD = /* glsl */ `
#ifndef TAU
#define TAU ${TAU}
#endif
#ifndef PI
#define PI ${PI}
#endif`

const HASH3 = /* glsl */ `
float hash3(vec3 c) {
  return fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}`

type C4 = [number, number, number, number]
const WATER_COLORS: Record<'core' | 'body' | 'rim' | 'shallow', C4> = { core: [0.92, 0.98, 1, 1], body: [0.16, 0.56, 0.96, 1], rim: [0.03, 0.18, 0.48, 1], shallow: [0.3, 0.84, 0.92, 1] }
const EARTH_COLORS: Record<'light' | 'mid' | 'dark', C4> = { light: [0.74, 0.58, 0.41, 1], mid: [0.47, 0.34, 0.24, 1], dark: [0.24, 0.17, 0.12, 1] }
const WIND_COLORS: Record<'core' | 'body' | 'rim', C4> = { core: [1, 1, 1, 1], body: [0.8, 1, 0.93, 1], rim: [0.1, 0.5, 0.46, 1] }
/** The five paper colours of Confetti Pop (confetti, streamers, the pop's dashes). */
const PAPER_COLORS: Record<'c1' | 'c2' | 'c3' | 'c4' | 'c5', C4> = { c1: [1, 0.3, 0.55, 1], c2: [1, 0.84, 0.15, 1], c3: [0.2, 0.75, 1, 1], c4: [0.35, 0.9, 0.4, 1], c5: [0.66, 0.42, 1, 1] }
const PAPER_PICK = /* glsl */ `
vec3 paper(float pick) {
  return pick < 0.5 ? c1.rgb : (pick < 1.5 ? c2.rgb : (pick < 2.5 ? c3.rgb : (pick < 3.5 ? c4.rgb : c5.rgb)));
}`
// A full-saturation spectrum colour (0 red, 1/3 green, 2/3 blue).
const HUE = /* glsl */ `
vec3 fx_hue(float h) {
  return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
}`

const DEFS: Record<ShaderId, ShaderDef> = {
  flash: {
    vertexMod: '', blend: 'add',
    uniforms: 'uniform vec4 color; uniform float ray_count; uniform float core_size;',
    defaults: { color: [1, 0.8, 0.45, 1], ray_count: 3, core_size: 0.35 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float size = mix(0.6, 1.0, sqrt(age));
  float fade = (1.0 - age) * (1.0 - age);
  float core = exp(-pow(r / (core_size * size), 2.0) * 2.0) * (1.0 - smoothstep(0.7, 1.0, r));
  float rays = pow(abs(cos(a * ray_count)), 40.0) * (1.0 - smoothstep(0.0, size, r)) * step(0.5, ray_count);
  ALBEDO = mix(color.rgb, vec3(1.0), core * 0.6);
  ALPHA = clamp((core + rays) * fade * color.a, 0.0, 1.0);`,
  },
  lines: {
    vertexMod: '', blend: 'add',
    uniforms: 'uniform vec4 color; uniform float count; uniform float width; uniform float start_radius;',
    defaults: { color: [1, 0.85, 0.4, 1], count: 40, width: 0.022, start_radius: 0.3 },
    body: `
  float seed = floor(vSeed * 10.0);
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float n = (atan(p.y, p.x) / ${TAU} + 0.5) * count;
  float id = floor(n);
  float h1 = fx_hash(vec2(id, 1.0 + seed));
  float h2 = fx_hash(vec2(id, 7.0 + seed));
  float lateral = abs(fract(n) - 0.5) * ${TAU} / count * r;
  float grow = 1.0 - pow(1.0 - age, 3.0);
  float head = mix(start_radius, 1.0, grow) * mix(0.6, 1.0, h1);
  float len = mix(0.2, 0.5, h2) * (1.0 - age * 0.7);
  float t = (r - (head - len)) / len;
  float w = width * clamp(t, 0.0, 1.0);
  float line = (1.0 - smoothstep(w * 0.5, w, lateral)) * step(0.0, t) * step(t, 1.0) * step(0.4, h2 + h1 * 0.5);
  ALBEDO = mix(color.rgb, vec3(1.0), 0.3 * clamp(t, 0.0, 1.0));
  ALPHA = clamp(line * (1.0 - age * age) * color.a, 0.0, 1.0);`,
  },
  ring: {
    vertexMod: '', blend: 'add',
    uniforms: 'uniform vec4 color; uniform float thickness; uniform float start_radius;',
    defaults: { color: [1, 0.6, 0.25, 1], thickness: 0.12, start_radius: 0.15 },
    body: `
  float r = length(vUv * 2.0 - 1.0);
  float grow = 1.0 - pow(1.0 - age, 3.0);
  float radius = mix(start_radius, 0.95, grow);
  float w = thickness * (1.0 - age) + 0.01;
  float ring = 1.0 - smoothstep(0.0, w, abs(r - radius));
  ALBEDO = color.rgb;
  ALPHA = clamp(ring * (1.0 - age) * color.a, 0.0, 1.0);`,
  },
  star: {
    vertexMod: '', blend: 'mix',
    uniforms: 'uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform float points; uniform float short_points;',
    defaults: { core: [1, 1, 0.93, 1], body: [1, 0.82, 0.2, 1], rim: [1, 0.45, 0.05, 1], points: 5, short_points: 0.62 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float pop = 1.0 - pow(1.0 - clamp(age * 9.0, 0.0, 1.0), 3.0);
  float thin = smoothstep(0.1, 1.0, age);
  float n = a / ${TAU} * points * 2.0;
  float t = abs(fract(n + 0.5) - 0.5) * 2.0;
  float tip = mix(1.0, short_points, mod(floor(n + 0.5), 2.0));
  float valley = mix(0.5, 0.02, thin * thin);
  float radius = mix(0.65, 1.0, pop) * 0.98 / (1.0 / tip + (1.0 / valley - 1.0 / tip) * t);
  float d = r / max(radius, 0.0001);
  float aa = fwidth(d) * 1.5;
  vec3 col = mix(core.rgb, body.rgb, smoothstep(0.5 - aa, 0.5, d));
  col = mix(col, rim.rgb, smoothstep(0.8 - aa, 0.8, d));
  ALBEDO = mix(core.rgb, col, smoothstep(0.04, 0.12, age));
  ALPHA = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * (1.0 - smoothstep(0.8, 1.0, age));`,
  },
  shard: {
    vertexMod: 'pos.xy *= 1.0 - age * age;', blend: 'mix',
    uniforms: 'uniform vec4 light; uniform vec4 dark;',
    defaults: { light: [1, 0.95, 0.6, 1], dark: [1, 0.6, 0.1, 1] },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float d = abs(p.x) + abs(p.y);
  ALBEDO = mix(light.rgb, dark.rgb, step(0.0, p.x));
  ALPHA = 1.0 - smoothstep(1.0 - fwidth(d) * 1.5, 1.0, d);`,
  },
  spark: {
    vertexMod: 'pos.y *= mix(1.0, 0.35, age);', blend: 'add',
    uniforms: 'uniform vec4 hot; uniform vec4 cool;',
    defaults: { hot: [1, 0.95, 0.8, 1], cool: [1, 0.45, 0.1, 1] },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float m = (1.0 - smoothstep(0.0, 1.0, abs(p.x))) * (1.0 - smoothstep(0.2, 1.0, abs(p.y)));
  ALBEDO = mix(hot.rgb, cool.rgb, smoothstep(0.0, 0.6, age));
  ALPHA = clamp(m * (1.0 - age) * 1.5, 0.0, 1.0);`,
  },
  twinkle: {
    vertexMod: `float s = sin(age * ${PI}) * (0.65 + 0.35 * sin(age * 25.0 + aSeed * 9.0)); pos.xy *= max(s, 0.0);`, blend: 'add',
    uniforms: 'uniform vec4 color;',
    defaults: { color: [1, 0.9, 0.5, 1] },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float glint = (1.0 - smoothstep(0.0, 0.035, abs(p.x * p.y))) * (1.0 - smoothstep(0.5, 1.0, length(p)));
  float dot_ = 1.0 - smoothstep(0.1, 0.3, length(p));
  ALBEDO = mix(color.rgb, vec3(1.0), dot_);
  ALPHA = clamp(glint + dot_, 0.0, 1.0);`,
  },
  plasma: {
    vertexMod: '', blend: 'mix',
    uniforms: 'uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform float lumpiness;',
    defaults: { core: [0.95, 1, 1, 1], body: [0.2, 0.9, 1, 1], rim: [0.1, 0.4, 1, 1], lumpiness: 0.45 },
    body: `
  float seed = vSeed * 5.0;
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  vec2 dir = p / max(r, 0.001);
  float pop = 1.0 - pow(1.0 - clamp(age * 8.0, 0.0, 1.0), 3.0);
  float size = mix(0.55, 1.0, pop) * (1.0 - 0.3 * smoothstep(0.3, 1.0, age));
  float lobes = fx_noise(dir * 2.3 + seed + age * 1.5) + 0.5 * fx_noise(dir * 5.0 - seed - age * 3.0);
  float radius = size * (0.92 - lumpiness + lumpiness * lobes / 1.5);
  float d = r / max(radius, 0.001);
  float holes = fx_fbm(p * 3.5 + seed * 3.0 + vec2(0.0, age));
  float alive = step(age * 1.25 - 0.2, holes * 0.7 + (1.0 - d) * 0.55);
  float aa = fwidth(d) * 1.5;
  vec3 col = mix(core.rgb, body.rgb, smoothstep(0.48 - aa, 0.48, d + (holes - 0.5) * 0.25));
  col = mix(col, rim.rgb, smoothstep(0.8 - aa, 0.8, d + (holes - 0.5) * 0.15));
  ALBEDO = mix(core.rgb, col, smoothstep(0.03, 0.1, age));
  ALPHA = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * alive;`,
  },
  arcs: {
    vertexMod: '', blend: 'add',
    uniforms: `uniform vec4 color; uniform float count; uniform float width; uniform float flicker; uniform float inner_radius;
float jag(float x, float s) { return mix(fx_hash(vec2(floor(x), s)), fx_hash(vec2(floor(x) + 1.0, s)), fract(x)) - 0.5; }`,
    defaults: { color: [0.3, 0.85, 1, 1], count: 9, width: 0.02, flicker: 7, inner_radius: 0.25 },
    body: `
  float seed = floor(vSeed * 10.0);
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float tick = floor(age * flicker);
  float n = (atan(p.y, p.x) / ${TAU} + 0.5) * count;
  float id = floor(n);
  float s = id * 13.0 + tick * 7.0 + seed;
  float h = fx_hash(vec2(s, 2.0));
  float len = mix(0.55, 1.0, fx_hash(vec2(s, 5.0))) * mix(0.75, 1.0, min(age * 6.0, 1.0));
  float along = (r - inner_radius) / max(len - inner_radius, 0.001);
  float bend = (jag(r * 9.0, s) * 0.5 + jag(r * 23.0, s + 3.0) * 0.2) * smoothstep(0.0, 0.25, along);
  float lateral = abs(fract(n) - 0.5 + bend) * ${TAU} / count * r;
  float inside = step(0.0, along) * step(along, 1.0) * step(0.35, h);
  float w = width * (1.0 - 0.6 * along);
  float line = 1.0 - smoothstep(w * 0.5, w, lateral);
  float halo = (1.0 - smoothstep(w, w * 5.0, lateral)) * 0.45;
  ALBEDO = mix(color.rgb, vec3(1.0), line);
  ALPHA = clamp((line + halo) * inside * (1.0 - age * age) * color.a, 0.0, 1.0);`,
  },
  groundRing: {
    vertexMod: '', blend: 'add',
    uniforms: 'uniform vec4 color; uniform vec4 hot; uniform float thickness; uniform float ragged;',
    defaults: { color: [1, 0.42, 0.08, 1], hot: [1, 0.95, 0.75, 1], thickness: 0.3, ragged: 0.12 },
    body: `
  float seed = vSeed * 7.0;
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float grow = 1.0 - pow(1.0 - age, 4.0);
  float n = fx_fbm(p / max(r, 0.001) * 3.5 + seed);
  float edge = mix(0.1, 0.9, grow) * (1.0 + (n - 0.5) * ragged * 2.0);
  float w = thickness * (1.0 - age * 0.6);
  float ring = (1.0 - smoothstep(0.0, 0.02, r - edge)) * pow(smoothstep(edge - w, edge, r), 2.0);
  float disc = (1.0 - smoothstep(0.0, edge, r)) * pow(1.0 - age, 4.0) * 0.7;
  ALBEDO = mix(color.rgb, hot.rgb, clamp(ring * ring + disc, 0.0, 1.0));
  ALPHA = clamp((ring + disc) * (1.0 - age * age) * color.a, 0.0, 1.0);`,
  },
  groundCracks: {
    vertexMod: '', blend: 'mix',
    uniforms: 'uniform vec4 hot; uniform vec4 cold; uniform float count; uniform float width;',
    defaults: { hot: [1, 0.75, 0.3, 1], cold: [0.04, 0.035, 0.03, 1], count: 11, width: 0.04 },
    body: `
  float seed = floor(vSeed * 10.0);
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float reach = 1.0 - pow(1.0 - clamp(age * 7.0, 0.0, 1.0), 2.0);
  float n = (atan(p.y, p.x) / ${TAU} + 0.5) * count;
  float id = floor(n);
  float h1 = fx_hash(vec2(id, 3.0 + seed));
  float h2 = fx_hash(vec2(id, 11.0 + seed));
  float wobble = (fx_noise(vec2(r * 9.0, id * 5.0 + seed)) - 0.5) * 0.7 * smoothstep(0.0, 0.3, r);
  float lateral = abs(fract(n) - 0.5 + wobble) * ${TAU} / count * r;
  float len = mix(0.45, 0.95, h1) * reach;
  float w = width * (1.0 - r / max(len, 0.001)) * mix(0.6, 1.2, h2);
  float crack = (1.0 - smoothstep(w * 0.6, w, lateral)) * step(r, len) * step(0.15, h2);
  float rr = 0.3 + (fx_noise(p * 4.0 + seed) - 0.5) * 0.14;
  float ring = (1.0 - smoothstep(width * 0.25, width * 0.45, abs(r - rr))) * step(0.42, fx_noise(p * 3.0 + seed + 20.0)) * step(0.3, reach);
  float core = 1.0 - smoothstep(0.02, 0.05, r);
  ALBEDO = mix(hot.rgb, cold.rgb, smoothstep(0.05, 0.45, age));
  ALPHA = clamp(max(max(crack, ring), core), 0.0, 1.0) * (1.0 - smoothstep(0.6, 1.0, age));`,
  },
  puff: {
    vertexMod: 'pos.xy *= mix(0.45, 1.0, 1.0 - pow(1.0 - age, 3.0));', blend: 'mix',
    uniforms: 'uniform vec4 light; uniform vec4 dark; uniform float opacity;',
    defaults: { light: [0.78, 0.7, 0.58, 1], dark: [0.36, 0.3, 0.25, 1], opacity: 0.9 },
    body: `
  float seed = vSeed * 13.0;
  vec2 p = vUv * 2.0 - 1.0;
  float n = fx_fbm(p * 1.8 + seed);
  float body = 1.0 - length(p) + (n - 0.5) * 0.7;
  float cut = mix(0.12, 0.8, age * age);
  float lit = p.y * 0.5 + (n - 0.5) * 1.2 + 0.25;
  vec3 col = mix(dark.rgb, mix(dark.rgb, light.rgb, 0.55), step(-0.1, lit));
  col = mix(col, light.rgb, step(0.35, lit));
  ALBEDO = col;
  ALPHA = smoothstep(cut, cut + 0.05, body) * opacity * (1.0 - smoothstep(0.75, 1.0, age));`,
  },
  chunk: {
    vertexMod: 'pos *= 1.0 - smoothstep(0.75, 1.0, age);', blend: 'opaque',
    uniforms: 'uniform vec4 light; uniform vec4 mid; uniform vec4 dark;',
    defaults: { light: [0.62, 0.55, 0.47, 1], mid: [0.36, 0.31, 0.27, 1], dark: [0.17, 0.14, 0.13, 1] },
    body: `
  vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
  n = n.z < 0.0 ? -n : n;
  float d = dot(n, normalize((viewMatrix * vec4(0.35, 1.0, 0.3, 0.0)).xyz));
  ALBEDO = d > 0.4 ? light.rgb : (d > -0.15 ? mid.rgb : dark.rgb);`,
  },

  // ─═̷─ Earth, Water & Wind sampler (CC0 1.0) ─═̷─

  // earth_cracks.gdshader: a dark dented crater with a lip of pushed-up dirt, thick jagged cracks with a glowing seam.
  earthCracks: {
    vertexMod: '', blend: 'mix', uses: ['angle'], shared: GD,
    uniforms: `uniform vec4 hot; uniform vec4 edge; uniform vec4 dirt; uniform float count; uniform float width; uniform float crater;
uniform float spread; uniform float ease; uniform float glow_until; uniform float fade_from; uniform float fade_to; uniform float fade_in; uniform float delay;
// One set of jagged radial cracks: returns (crack 0..1, seam 0..1).
vec2 cracks(vec2 p, float r, float n_cracks, float w0, float reach, float s, float turn) {
  float n = fract(atan(p.y, p.x) / TAU + turn / TAU) * n_cracks;
  float id = floor(n);
  float h1 = fx_hash(vec2(mod(id, n_cracks), 3.0 + s));
  float h2 = fx_hash(vec2(mod(id, n_cracks), 11.0 + s));
  float wobble = (fx_noise(vec2(r * 7.0, id * 5.0 + s)) - 0.5) * 0.8 + (fx_noise(vec2(r * 23.0, id * 3.0 + s)) - 0.5) * 0.25;
  float lateral = abs(fract(n) - 0.5 + wobble * smoothstep(0.0, 0.25, r)) * TAU / n_cracks * r;
  float len = mix(0.55, 0.97, h1) * reach;
  float w = w0 * mix(0.7, 1.2, h2) * clamp(1.0 - r / max(len, 0.001), 0.0, 1.0);
  float c = (1.0 - smoothstep(w * 0.75, w, lateral)) * step(r, len);
  float seam = (1.0 - smoothstep(w * 0.2, w * 0.4, lateral)) * step(r, len);
  return vec2(c, seam);
}`,
    defaults: { hot: [0.45, 0.92, 0.5, 1], edge: [0.16, 0.09, 0.06, 1], dirt: [0.5, 0.38, 0.27, 0.9], count: 9, width: 0.05, crater: 0.22, spread: 0.15, ease: 2.5, glow_until: 0.6, fade_from: 0.6, fade_to: 1, fade_in: 0, delay: 0 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float seed = floor(vAngle * 10.0);
  float turn = vAngle;
  float t = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  vec2 p = UV * 2.0 - 1.0;
  float r = length(p);
  float reach = spread > 0.0 ? 1.0 - pow(1.0 - clamp(t / spread, 0.0, 1.0), ease) : 1.0;
  vec2 big = cracks(p, r, count, width, reach, seed, turn);
  vec2 twig = cracks(p, r, count * 2.0, width * 0.55, reach * 0.8, seed + 31.0, turn) * step(crater * 1.3 + 0.12, r);
  float crack = max(big.x, twig.x);
  float seam = max(big.y, twig.y * 0.7);
  float lip_r = crater * mix(0.6, 1.0, clamp(t * 8.0, 0.0, 1.0)) * (1.0 + (fx_noise(p * 6.0 + seed) - 0.5) * 0.35);
  float hole = (1.0 - smoothstep(lip_r * 0.72, lip_r * 0.8, r)) * step(0.001, crater);
  float lip = (1.0 - smoothstep(lip_r * 0.98, lip_r * 1.1, r)) * (1.0 - hole) * step(0.001, crater);
  float heat = 1.0 - smoothstep(glow_until * 0.4, glow_until, t);
  vec3 col = mix(dirt.rgb, edge.rgb, max(hole, crack));
  col = mix(col, hot.rgb, max(seam * step(lip_r * 0.75, r), hole * (1.0 - smoothstep(0.0, lip_r * 0.6, r)) * 0.8) * heat);
  float a = max(max(crack, hole), lip * dirt.a);
  a *= step(delay, age) * (1.0 - smoothstep(fade_from, max(fade_to, fade_from + 0.001), t));
  if (fade_in > 0.0) {
    a *= smoothstep(0.0, fade_in, t);
  }
  ALBEDO = col;
  ALPHA = a;`,
  },

  // earth_spike.gdshader on a unit open cylinder (6 sides, 4 bands): aData = (mesh radius, height, delay, crumble_from),
  // so the four columns of Stone Spikes share one InstancedMesh (Godot gave each its own CylinderMesh and material).
  earthSpike: {
    blend: 'opaque', front: true, uses: ['angle', 'data'],
    shared: `${GD}
${HASH3}
uniform vec4 light; uniform vec4 mid; uniform vec4 dark; uniform vec4 glow; uniform float glow_until; uniform float base; uniform float taper;
uniform float jag; uniform float bend; uniform float strata; uniform float erupt; uniform float chunks;
varying float vT;
varying float vAlong;
varying float vSpikeSeed;
varying vec3 vPos;
varying float vHeight;
varying float vCrumble;`,
    vertexMod: `
  float height = aData.y;
  float delay = aData.z;
  vec3 V = vec3(position.x * aData.x, position.y * height, position.z * aData.x);
  vT = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  vSpikeSeed = floor(aAngle * 37.0);
  vAlong = clamp(V.y / height + 0.5, 0.0, 1.0); // 0 foot, 1 tip
  float row = floor(vAlong * 8.0 + 0.5);
  float side = floor((atan(V.z, V.x) / TAU + 0.5) * 6.0 + 0.5);
  side = mod(side, 6.0); // the seam's two copies get the same knock
  float knock = 1.0 + (hash3(vec3(row, side, vSpikeSeed)) - 0.5) * 2.0 * jag * step(vAlong, 0.99);
  float width = mix(base, 0.0, pow(vAlong, taper)) * knock;
  vec2 lean = (vec2(hash3(vec3(row, 7.0, vSpikeSeed)), hash3(vec3(row, 9.0, vSpikeSeed))) - 0.5) * bend * 2.0 * vAlong;
  float k = erupt > 0.0 ? clamp(vT / erupt, 0.0, 1.0) : 1.0;
  float up = (1.0 - pow(1.0 - k, 3.0)) * step(delay, age);
  float shown = step(delay, age); // nothing at all before its delay (not a flat glowing disc)
  float burn = clamp((vT - aData.w) / max(1.0 - aData.w, 0.001), 0.0, 1.0);
  vPos = vec3(V.x * width + lean.x * 0.25, vAlong * height, V.z * width + lean.y * 0.25);
  pos = vec3(vPos.x * mix(0.6, 1.0, up), vPos.y * up - burn * 0.25 * height, vPos.z * mix(0.6, 1.0, up)) * shown;
  vHeight = height;
  vCrumble = aData.w;`,
    uniforms: '',
    defaults: { ...EARTH_COLORS, glow: [0.45, 0.92, 0.5, 1], glow_until: 0.6, base: 1, taper: 1.5, jag: 0.35, bend: 0.12, strata: 7, erupt: 0.1, chunks: 7 },
    body: `
  float burn = clamp((vT - vCrumble) / max(1.0 - vCrumble, 0.001), 0.0, 1.0);
  if (burn > 0.0 && hash3(floor(vPos * chunks / vHeight) + 0.5 + vSpikeSeed) * 0.6 + (1.0 - vAlong) * 0.7 < burn * 1.4) {
    discard; // crumbles in chunks, the tip first
  }
  vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos))); // facet normal, view space
  n = n.z < 0.0 ? -n : n;
  float d = dot(n, normalize((viewMatrix * vec4(-0.4, 0.8, 0.45, 0.0)).xyz)) + (vAlong - 0.5) * 0.15;
  vec3 col = d > 0.55 ? light.rgb : (d > 0.0 ? mid.rgb : dark.rgb);
  float band = strata > 0.0 ? step(0.72, fract(vAlong * strata + hash3(vec3(floor(vAlong * strata), vSpikeSeed, 3.0)) * 0.3)) : 0.0;
  col = mix(col, col * 0.62, band);
  float w = fract(vPos.x * 9.0 + vPos.z * 7.0 + sin(vAlong * 23.0 + vSpikeSeed) * 0.6); // wandering seams up the sides
  float crack = (1.0 - smoothstep(0.03, 0.07, abs(w - 0.5))) * (1.0 - smoothstep(0.25, 0.75, vAlong));
  float hot = glow.a * (1.0 - smoothstep(glow_until * 0.5, glow_until, vT));
  col = mix(col, glow.rgb, crack * hot);
  col = mix(col, glow.rgb, step(vT, 0.018) * step(0.0001, erupt) * 0.35); // one hot frame as it breaks out
  ALBEDO = col;`,
  },

  // earth_rock.gdshader on a low-poly sphere: its lumpy seeded shape, three earth tones, glowing veins that cool off.
  // The tumble (Godot: spin turns a second round a seeded axis, or round Y when upright) is the instance's rotation.
  earthRock: {
    blend: 'opaque', front: true, vectors: ['stretch'],
    shared: `${GD}
${HASH3}
uniform vec4 light; uniform vec4 mid; uniform vec4 dark; uniform vec4 glow; uniform float glow_until; uniform float flash; uniform float lumpy;
uniform vec3 stretch; uniform float grow; uniform float shrink_from; uniform float shrink_to; uniform float crumble_from; uniform float chunks;
uniform float delay; uniform float tilt; uniform float rise; uniform float tilt_up; uniform float tilt_back;
varying float vT;
varying float vRockSeed;
varying vec3 vPos;`,
    vertexMod: `
  vT = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  float seed = floor(aSeed * 997.0);
  vRockSeed = seed;
  vec3 dir = normalize(position + vec3(0.0, 0.00001, 0.0));
  float bump = hash3(floor(dir * 5.0 + 0.5) + seed); // same for the duplicate vertices on the mesh's seams
  vec3 shape = stretch * mix(vec3(0.75, 0.7, 0.75), vec3(1.2, 1.1, 1.2), vec3(hash3(vec3(seed, 1.0, 0.0)), hash3(vec3(seed, 2.0, 0.0)), hash3(vec3(seed, 3.0, 0.0))));
  vPos = position * (1.0 - lumpy * 0.6 + lumpy * bump) * shape;
  vec3 v = vPos;
  if (tilt > 0.0 || rise > 0.0) {
    float heave = 1.0 - pow(1.0 - clamp(vT / max(tilt_up, 0.001), 0.0, 1.0), 3.0);
    float back = tilt_back > tilt_up ? clamp((vT - tilt_up) / (tilt_back - tilt_up), 0.0, 1.0) : 0.0;
    heave *= 1.0 - back * back; // drops back like a weight
    float b = tilt * heave * mix(0.6, 1.0, hash3(vec3(seed, 10.0, 0.0)));
    float h = hash3(vec3(seed, 11.0, 0.0)) * TAU;
    vec3 ax = vec3(cos(h), 0.0, sin(h));
    v = v * cos(b) + cross(ax, v) * sin(b) + ax * dot(ax, v) * (1.0 - cos(b));
    v.y += rise * heave;
  }
  float k = grow > 0.0 ? clamp(vT / grow, 0.0, 1.0) : 1.0;
  float size = (1.0 - pow(1.0 - k, 3.0)) * (1.0 - smoothstep(shrink_from, max(shrink_to, shrink_from + 0.001), vT)) * step(delay, age);
  pos = v * size;`,
    uniforms: '',
    defaults: { ...EARTH_COLORS, glow: [0.45, 0.92, 0.5, 0], glow_until: 1, flash: 0, lumpy: 0.45, stretch: [1, 0.8, 1], grow: 0, shrink_from: 0.8, shrink_to: 1, crumble_from: 1, chunks: 14, delay: 0, tilt: 0, rise: 0, tilt_up: 0.1, tilt_back: 0 },
    body: `
  float burn = clamp((vT - crumble_from) / max(1.0 - crumble_from, 0.001), 0.0, 1.0);
  if (burn > 0.0 && hash3(floor(vPos * chunks) + 0.5 + vRockSeed) < burn * 1.2) {
    discard; // breaks up in pieces
  }
  vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos))); // facet normal, view space
  n = n.z < 0.0 ? -n : n;
  float d = dot(n, normalize((viewMatrix * vec4(-0.35, 1.0, 0.25, 0.0)).xyz)) + (hash3(vec3(vRockSeed, 8.0, 0.0)) - 0.5) * 0.2;
  vec3 col = d > 0.55 ? light.rgb : (d > 0.0 ? mid.rgb : dark.rgb);
  col *= mix(0.86, 1.08, hash3(vec3(vRockSeed, 9.0, 0.0))); // no two rocks quite the same colour
  float vn = noise3(vPos * 22.0 + vRockSeed);
  float vein = 1.0 - smoothstep(0.035, 0.07, abs(vn - 0.5));
  float hot = glow.a * (1.0 - smoothstep(glow_until * 0.5, glow_until, vT));
  col = mix(col, mix(glow.rgb, vec3(0.86, 1.0, 0.88), 1.0 - smoothstep(0.0, 0.035, abs(vn - 0.5))), vein * hot);
  ALBEDO = mix(col, glow.rgb, step(vT, flash) * step(0.0001, flash));`,
  },

  // ripple_ring.gdshader (ripple.gdshaderinc): a hard-edged three-band ripple crest with a dark trough trailing inside.
  ripple: {
    vertexMod: '', blend: 'mix', uses: ['angle'], shared: GD,
    uniforms: `uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform vec4 trough; uniform float thickness; uniform float start_radius;
uniform float reach; uniform float delay; uniform float pop; uniform float ease; uniform float ticks;`,
    defaults: { core: [1, 1, 0.95, 1], body: [1, 0.85, 0.5, 1], rim: [0.85, 0.55, 0.25, 1], trough: [0.05, 0.04, 0.04, 0], thickness: 0.18, start_radius: 0.12, reach: 0.97, delay: 0, pop: 1, ease: 2.5, ticks: 0 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float seed = floor(vAngle * 10.0);
  float t = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  vec2 p = UV * 2.0 - 1.0;
  float r = length(p);
  float radius = mix(start_radius, reach, 1.0 - pow(1.0 - t, ease));
  float w = thickness * (0.15 + 0.85 * pow(1.0 - t, 1.5)); // never sub-pixel thin: it fades out instead
  float d = (radius - r) / max(w, 0.0001); // 0 on the outer edge, 1 on the inner edge of the crest
  float aa = min(fwidth(d) * 1.5, 0.5);
  float crest = smoothstep(0.0, aa, d) * (1.0 - smoothstep(1.0 - aa, 1.0, d));
  float disc = smoothstep(0.0, aa, d) * pop * (1.0 - smoothstep(0.04, 0.14, t));
  vec3 c = mix(rim.rgb, body.rgb, smoothstep(0.3 - aa, 0.3, d));
  c = mix(c, core.rgb, smoothstep(0.6 - aa, 0.6, d));
  float n = (atan(p.y, p.x) / TAU + 0.5) * max(ticks, 1.0);
  float out_d = -d - 0.35;
  float len = mix(0.5, 1.4, fx_hash(vec2(mod(floor(n), max(ticks, 1.0)), 4.0 + seed)));
  float tw = 0.02 * (1.0 - out_d / len);
  float lateral = abs(fract(n) - 0.5) * TAU / max(ticks, 1.0) * r;
  float tick = (1.0 - smoothstep(tw * 0.6, tw, lateral)) * step(0.0, out_d) * step(out_d, len) * step(0.5, ticks) * (1.0 - t);
  c = mix(c, body.rgb, tick * (1.0 - max(crest, disc)));
  float top = max(max(crest, disc), tick);
  float low = trough.a * smoothstep(0.0, aa, d - 1.0) * clamp(1.0 - (d - 1.0) / 2.5, 0.0, 1.0) * (1.0 - top);
  float a = top + low;
  ALBEDO = (c * top + trough.rgb * low) / max(a, 0.0001);
  a *= step(delay, age) * (1.0 - smoothstep(0.55, 1.0, t)) * core.a;
  ALPHA = a;`,
  },

  // poison_pool.gdshader (Tidal Nova's wet patch): a wobbling blob-edged sheet with lighter patches drifting over it.
  pool: {
    vertexMod: '', blend: 'mix', uses: ['angle', 'time'], shared: GD,
    uniforms: `uniform vec4 core; uniform vec4 body; uniform vec4 sheen; uniform vec4 rim; uniform float bubbles; uniform float fizz; uniform float spread;
uniform float fade_from; uniform float fade_in; uniform float delay; uniform float opacity;`,
    defaults: { core: [0.93, 1, 0.62, 1], body: [0.3, 0.8, 0.08, 1], sheen: [0.55, 0.98, 0.2, 1], rim: [0.06, 0.4, 0.1, 1], bubbles: 7, fizz: 1.8, spread: 0.15, fade_from: 0.65, fade_in: 0, delay: 0, opacity: 1 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float TIME = vTime;
  float seed = floor(vAngle * 10.0);
  float t = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  vec2 p = UV * 2.0 - 1.0;
  float r = length(p);
  vec2 dir = p / max(r, 0.001);
  float grow = spread > 0.0 ? 1.0 - pow(1.0 - clamp(t / spread, 0.0, 1.0), 2.5) : 1.0;
  float dry = smoothstep(fade_from, 1.0, t);
  float lumps = fx_noise(dir * 1.8 + seed) + 0.35 * fx_noise(dir * 4.5 - seed + TIME * 0.6);
  float d = r / max(0.92 * mix(0.25, 1.0, grow) * (0.62 + 0.28 * lumps) * (1.0 - 0.5 * dry), 0.0001);
  float aa = min(fwidth(d) * 1.5, 0.5);
  vec3 col = mix(body.rgb, sheen.rgb, step(0.56, fx_fbm(p * 3.0 + seed + vec2(TIME * 0.25, -TIME * 0.15))));
  vec2 g = p * bubbles * 0.5 + seed * 0.37;
  vec2 cell = floor(g);
  float h1 = fx_hash(cell), h2 = fx_hash(cell + 17.0);
  float cycle = TIME * fizz * (0.6 + 0.8 * h2) + h1 * 7.0;
  float ph = fract(cycle);
  float on = step(0.4, fx_hash(cell + 31.0 + floor(cycle))) * step(d, 0.72) * step(0.5, bubbles); // not every cell, not on the edge
  float full = 0.2 * mix(0.5, 1.0, h1);
  float br = full * smoothstep(0.0, 0.7, ph);
  vec2 bp = fract(g) - 0.5 - (vec2(h1, h2) - 0.5) * 0.24;
  float bd = length(bp);
  float swell = step(ph, 0.8) * on;
  float fill = (1.0 - step(br, bd)) * swell;
  float glint = (1.0 - step(br * 0.25, length(bp + vec2(0.3, 0.3) * br))) * swell;
  float pk = clamp((ph - 0.8) / 0.2, 0.0, 1.0);
  float ring = (1.0 - step(0.035, abs(bd - full * (1.0 + 0.9 * pk)))) * step(0.8, ph) * (1.0 - pk) * on;
  col = mix(col, sheen.rgb, fill);
  col = mix(col, rim.rgb, fill * step(br * 0.72, bd));
  col = mix(col, core.rgb, max(glint, ring));
  col = mix(col, rim.rgb, smoothstep(0.86 - aa, 0.86, d));
  float alpha = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * step(delay, age) * (1.0 - smoothstep(mix(fade_from, 1.0, 0.6), 1.0, t)) * opacity;
  if (fade_in > 0.0) {
    alpha *= smoothstep(0.0, fade_in, t);
  }
  ALBEDO = col;
  ALPHA = alpha;`,
  },

  // water_splash.gdshader: a sheet of water bursts out as a ring, its edge breaking into fingers that fling drops.
  waterSplash: {
    vertexMod: '', blend: 'mix', uses: ['angle'], shared: GD,
    uniforms: 'uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform vec4 shallow; uniform float fingers; uniform float jag; uniform float hole; uniform float delay; uniform float flash;',
    defaults: { ...WATER_COLORS, fingers: 8, jag: 0.6, hole: 0.72, delay: 0, flash: 1 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float seed = floor(vAngle * 10.0);
  float turn = vAngle;
  float t = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  vec2 p = UV * 2.0 - 1.0;
  float r = length(p);
  vec2 dir = p / max(r, 0.0001);
  float burst = 1.0 - pow(1.0 - clamp(t * 2.2, 0.0, 1.0), 3.0); // out in the first ~45% of its life
  float count = fingers + floor(fx_hash(vec2(seed, 3.0)) * 2.999) - 1.0;
  float jg = min(jag * mix(0.65, 1.4, fx_hash(vec2(seed, 7.0))), 0.9);
  float n = fract(atan(p.y, p.x) / TAU + turn / TAU) * count;
  float sheet = mix(0.22, 0.58, burst) * (1.0 + 0.3 * (fx_noise(dir * 2.7 + vec2(seed, t * 3.0)) - 0.5));
  float fly = smoothstep(0.2, 1.0, t);
  float len = 0.0;
  float drop = 9.0;
  float far = 9.0;
  float glint = 9.0;
  for (int k = -1; k <= 1; k++) { // this finger and its two neighbours
    float i = floor(n) + float(k);
    float id = mod(i, count);
    float h = fx_hash(vec2(id, 5.0 + seed));
    float off = n - i - 0.5 - (fx_hash(vec2(id, 19.0 + seed)) - 0.5) * 0.6;
    float reach = sheet * mix(0.28, 0.5, burst) * mix(1.0 - jg, 1.0, h);
    len = max(len, reach * (1.0 - smoothstep(0.35, 0.85, t)) * pow(max(1.0 - abs(off) * 2.0, 0.0), 2.2));
    float lateral = off * TAU / count * r;
    float tip = sheet + reach + 0.05 + fly * 0.22 * (0.5 + h);
    drop = min(drop, length(vec2(r - tip, lateral)) / ((0.055 - 0.025 * fly) * step(0.3, h)));
    far = min(far, length(vec2(r - tip - 0.07 - fly * 0.12, lateral)) / ((0.032 - 0.015 * fly) * step(0.65, h)));
    glint = min(glint, length(vec2(r - tip + 0.02, lateral - 0.015)) / 0.055);
  }
  float edge = sheet + len;
  float hole_r = sheet * hole * smoothstep(0.06, 0.6, t);
  float s = (r - hole_r) / max(edge - hole_r, 0.0001); // 0 at the hole, 1 on the outer edge
  float aa = clamp(fwidth(s) * 1.5, 0.001, 0.3);
  float shape = smoothstep(0.0, aa, s) * (1.0 - smoothstep(1.0 - aa, 1.0, s));
  float drops = max(1.0 - step(1.0, drop), 1.0 - step(1.0, far));
  vec3 col = mix(shallow.rgb, body.rgb, smoothstep(0.3 - aa, 0.3, s));
  col = mix(col, core.rgb, smoothstep(0.66 - aa, 0.66, s)); // foam on the crest
  col = mix(col, core.rgb, step(0.4, s) * step(s, 0.52) * step(0.55, dot(dir, vec2(-0.7, 0.7)))); // glossy highlight
  col = mix(col, rim.rgb, smoothstep(0.86 - aa, 0.86, s));
  col = mix(col, mix(body.rgb, rim.rgb, smoothstep(0.55, 0.75, drop)), drops * (1.0 - shape));
  col = mix(col, core.rgb, drops * (1.0 - shape) * (1.0 - step(0.35, glint)));
  ALBEDO = flash > 0.5 ? mix(core.rgb, col, smoothstep(0.04, 0.14, t)) : col;
  ALPHA = max(shape * mix(0.75, 1.0, smoothstep(0.0, 0.3, s)), drops) * step(delay, age) * (1.0 - smoothstep(0.7, 1.0, t));`,
  },

  // water_band.gdshader on an open unit cylinder (64 sides, 5 bands): a wave that runs out, or a crown that jumps up.
  // Godot's reversed smoothstep(hi, lo, x) is written 1.0 - smoothstep(lo, hi, x) (the same curve, defined in GLSL).
  waterBand: {
    blend: 'mix', uses: ['time'],
    shared: `${GD}
uniform float radius_from; uniform float radius_to; uniform float ease; uniform float height; uniform float rise; uniform float sink_from;
uniform float flare; uniform float spin; uniform float lift; uniform float delay;
varying float vT;
varying float vLive;
varying float vU;
varying float vV;
varying float vTall;
varying float vAround;`,
    vertexMod: `
  vLive = step(delay, age);
  vT = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  float radius = mix(radius_from, radius_to, 1.0 - pow(1.0 - vT, ease));
  float up = (rise > 0.0 ? 1.0 - pow(1.0 - clamp(vT / rise, 0.0, 1.0), 2.0) : 1.0) * (1.0 - smoothstep(sink_from, 1.0, vT));
  vU = uv.x;
  vV = position.y + 0.5; // 0 at the foot, 1 at the top
  vTall = height * max(up, 0.001);
  float rr = radius * (1.0 + flare * vV);
  vAround = TAU * rr;
  float bob = lift * sin((vU - aTime * spin) * TAU * 2.0);
  pos = vec3(position.x * rr, vV * vTall + bob, position.z * rr);`,
    uniforms: `uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform vec4 shallow; uniform float arc; uniform float fingers; uniform float waves;
uniform float crest; uniform float opacity; uniform float fade_in; uniform float fade_from;`,
    defaults: { ...WATER_COLORS, radius_from: 0.3, radius_to: 0.3, ease: 2.5, height: 0.5, rise: 0.15, sink_from: 1, flare: 0, arc: 1, spin: 0, fingers: 0, waves: 4, crest: 0.22, lift: 0, opacity: 0.92, fade_in: 0, fade_from: 0.7, delay: 0 },
    body: `
  float TIME = vTime;
  float t = vT;
  float u = vU;
  float v = vV;
  float tall = vTall;
  float around = vAround;
  float y = v * tall; // metres up the band
  bool ribbon = arc < 0.999;
  float k = fract(u - TIME * spin) / max(arc, 0.001);
  float taper = ribbon ? smoothstep(0.0, 0.25, k) * (1.0 - smoothstep(0.7, 1.0, k)) * step(k, 1.0) : 1.0;
  float bump = 0.5 + 0.5 * sin(u * TAU * waves + TIME * 3.0);
  float top = tall * (fingers > 0.0 ? 0.62 : 1.0) * mix(0.86, 1.0, bump); // the sheet's top edge
  float fu = fract(u * fingers);
  float h = fx_hash(vec2(floor(u * fingers), 3.0));
  float side = (fu - 0.5) * around / max(fingers, 1.0); // metres from the finger's axis
  float reach = tall * 0.3 * mix(0.45, 1.0, h) * step(0.5, fingers);
  float edge = top + reach * pow(max(1.0 - abs(side) / 0.09, 0.0), 1.5);
  float drop = length(vec2(side, y - (top + reach + 0.05 + 0.1 * t))) / (0.05 * step(0.35, h) * step(0.5, fingers) + 0.0001);
  float lo = ribbon ? tall * 0.5 * (1.0 - taper) : 0.0;
  float hi = ribbon ? tall * 0.5 * (1.0 + taper) : edge;
  float d = (hi - y) / max(hi - lo, 0.0001); // 0 on the top edge, 1 on the bottom
  float aa = clamp(fwidth(d) * 1.5, 0.001, 0.3);
  float shape = smoothstep(0.0, aa, d) * smoothstep(0.0, aa, 1.0 - d) * step(0.0001, taper);
  float a = (u - TIME * spin) * TAU; // streaks drawn round a circle, so they have no seam where u wraps
  float streak = step(0.72, fx_noise(vec2(cos(a), sin(a)) * around * 0.35 + vec2(0.0, y * 9.0 / max(tall, 0.05) - TIME * 2.0)));
  vec3 col = mix(mix(body.rgb, rim.rgb, 0.3), body.rgb, 1.0 - smoothstep(0.6, 0.85, d)); // deeper near the foot
  col = mix(col, shallow.rgb, max(streak * 0.6, 1.0 - smoothstep(0.3, 0.45, d)));
  col = mix(col, core.rgb, step(d, crest) * step(0.0001, crest)); // foam on top
  float line = ribbon ? max(1.0 - smoothstep(0.0, 0.1, d), smoothstep(0.9, 1.0, d)) : 1.0 - smoothstep(0.0, 0.035, d);
  col = mix(col, rim.rgb, line); // outline
  if (!gl_FrontFacing) {
    col = mix(col, rim.rgb, 0.45); // the inside of the far side
  }
  float drops = (1.0 - step(1.0, drop)) * (1.0 - shape);
  col = mix(col, mix(core.rgb, rim.rgb, smoothstep(0.6, 0.8, drop)), drops);
  float window = (fade_in > 0.0 ? smoothstep(0.0, fade_in, t) : 1.0) * (1.0 - smoothstep(fade_from, 1.0, t));
  ALBEDO = col;
  ALPHA = max(shape, drops) * opacity * window * vLive;`,
  },

  // poison_blob.gdshader as water: a glossy blob (camera-facing) or, along_velocity = 1, a teardrop head first.
  blob: {
    blend: 'mix', uses: ['angle', 'time'],
    shared: `${GD}
varying float vAspect;`,
    vertexMod: 'vAspect = abs(position.y) / max(abs(position.x), 0.0001);',
    uniforms: `uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform float bubble; uniform float wobble; uniform float grow; uniform float shrink;
uniform float pop_at; uniform float pop_jitter; uniform float fade_from; uniform float delay; uniform float opacity; uniform float along_velocity;`,
    defaults: { core: [0.93, 1, 0.62, 1], body: [0.42, 0.95, 0.1, 1], rim: [0.06, 0.4, 0.1, 1], bubble: 0, wobble: 0.12, grow: 0, shrink: 1, pop_at: 1, pop_jitter: 0, fade_from: 1, delay: 0, opacity: 1, along_velocity: 0 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float TIME = vTime;
  float live = step(delay, age);
  age = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  float seed = vAngle * 13.0;
  float aspect = vAspect;
  bool along = along_velocity > 0.5;
  vec2 p = vec2(UV.x * 2.0 - 1.0, (1.0 - UV.y * 2.0) * aspect); // x = -1..1 over the width; +y = up, or the heading
  float pop = pop_at * (1.0 - pop_jitter * fx_hash(vec2(seed, 7.0)));
  bool pops = pop < 1.0;
  float k = pops ? clamp((age - pop) / max(1.0 - pop, 0.001), 0.0, 1.0) : 0.0;
  float pre = pops ? clamp(age / max(pop, 0.001), 0.0, 1.0) : age;
  float size = grow > 0.0 ? mix(0.3, 1.0, 1.0 - pow(1.0 - clamp(pre / grow, 0.0, 1.0), 2.0)) : 1.0;
  if (!pops) {
    size *= mix(1.0, shrink, age);
  }
  float radius = (pops ? 0.6 : 0.8) * size;
  vec2 c = along ? vec2(0.0, aspect - 1.0) : vec2(0.0);
  vec2 q = p - c;
  if (along && q.y < 0.0) { // behind the head: a tail that tapers to a point and wags
    float tail = clamp(-q.y / max(2.0 * aspect - 1.05, 0.001), 0.0, 1.0);
    q.x += sin(tail * 5.0 - TIME * 12.0 + seed) * 0.3 * radius * tail;
    q = vec2(q.x / max(pow(1.0 - tail, 0.75), 0.001), 0.0);
  }
  float r = length(q);
  float n = fx_noise(q / max(r, 0.001) * 1.6 + seed + TIME * 2.5) - 0.5;
  float d = r / max(radius * (1.0 + wobble * 2.0 * n), 0.001);
  float aa = min(fwidth(d) * 1.5, 0.5);
  vec2 h = (p - c) / max(radius, 0.001); // the blob is the unit disc
  float shade = step(0.8, length(h - vec2(-0.2, 0.22))); // crescent of shadow, lower right
  float shine = max(1.0 - step(0.21, length((h - vec2(-0.34, 0.36)) * vec2(1.0, 1.3))), 1.0 - step(0.075, length(h - vec2(0.3, -0.42))));
  float edge = mix(0.78, 0.85, bubble);
  float outline = smoothstep(edge - aa, edge, d);
  vec3 col = mix(body.rgb, mix(body.rgb, rim.rgb, 0.45), shade);
  col = mix(col, core.rgb, shine);
  col = mix(col, rim.rgb, outline);
  float alpha = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * mix(1.0, max(max(shine, outline), 0.22 + 0.3 * shade), bubble);
  if (k > 0.0) { // the pop: the film flashes, then a ring and 7 drops fly out
    float turn = seed * 3.7;
    vec2 pr = vec2(p.x * cos(turn) - p.y * sin(turn), p.x * sin(turn) + p.y * cos(turn));
    float lp = length(p);
    float burst = step(radius * 0.7, lp) * (1.0 - step(radius * 1.22, lp)) * (1.0 - step(0.2, k));
    float slot = (atan(pr.y, pr.x) / TAU + 0.5) * 7.0;
    float ca = (floor(slot) + 0.5) / 7.0 * TAU - PI;
    float reach = mix(radius * 0.9, 0.86, 1.0 - pow(1.0 - k, 2.0)) * mix(0.7, 1.0, fx_hash(vec2(floor(slot), seed)));
    float drop = 1.0 - step(0.13 * (1.0 - k) + 0.02, length(pr - vec2(cos(ca), sin(ca)) * reach));
    float ring = (1.0 - step(0.06 * (1.0 - k) + 0.012, abs(lp - mix(radius, 0.85, 1.0 - pow(1.0 - k, 3.0))))) * step(0.2, k);
    col = mix(body.rgb, core.rgb, max(burst, ring));
    alpha = max(burst, max(drop, ring)) * (1.0 - smoothstep(0.7, 1.0, k));
  }
  if (fade_from < 1.0) {
    alpha *= 1.0 - smoothstep(fade_from, 1.0, age);
  }
  ALBEDO = col;
  ALPHA = alpha * opacity * live;`,
  },

  // water_foam.gdshader: a clump of round foam bubbles that swells in, then pops one by one.
  foam: {
    blend: 'mix', uses: ['angle'],
    shared: `${GD}
uniform float delay;`,
    vertexMod: `
  float fa = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  pos.xy *= mix(0.4, 1.0, 1.0 - pow(1.0 - min(fa * 4.0, 1.0), 2.0));`,
    uniforms: 'uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform float pop_from; uniform float opacity;',
    defaults: { core: [0.97, 1, 1, 1], body: [0.68, 0.86, 0.98, 1], rim: [0.1, 0.38, 0.72, 1], pop_from: 0.35, delay: 0, opacity: 1 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float live = step(delay, age);
  age = clamp((age - delay) / (1.0 - delay), 0.0, 1.0);
  float seed = vAngle * 13.0;
  vec2 p = vec2(UV.x * 2.0 - 1.0, 1.0 - UV.y * 2.0);
  float best = 9.0;
  vec2 at = vec2(0.0);
  float size = 1.0;
  for (int i = 0; i < 7; i++) { // the nearest bubble that is still there
    float fi = float(i);
    vec2 c = (vec2(fx_hash(vec2(fi, seed)), fx_hash(vec2(fi + 11.0, seed))) - 0.5) * (i == 0 ? 0.2 : 1.05);
    float rad = mix(0.16, 0.36, fx_hash(vec2(fi + 23.0, seed))) * (i == 0 ? 1.3 : 1.0);
    float gone = step(i == 0 ? 0.92 : mix(pop_from, 0.95, fx_hash(vec2(fi + 37.0, seed))), age); // the middle one goes last
    float d = length(p - c) / rad;
    if (gone < 0.5 && d < best) {
      best = d;
      at = c;
      size = rad;
    }
  }
  float aa = clamp(fwidth(best) * 1.5, 0.001, 0.4);
  vec2 h = (p - at) / size;
  vec3 col = mix(core.rgb, body.rgb, step(0.3, dot(h, vec2(0.6, -0.6))));
  col = mix(col, vec3(1.0), 1.0 - step(0.22, length(h - vec2(-0.35, 0.35))));
  col = mix(col, rim.rgb, smoothstep(0.82 - aa, 0.82, best));
  ALBEDO = col;
  ALPHA = (1.0 - smoothstep(1.0 - aa, 1.0, best)) * opacity * live * (1.0 - smoothstep(0.9, 1.0, age));`,
  },

  // wind_swirl.gdshader flat on the ground: curved gust strokes round a centre, spiralling as they spin.
  windSwirl: {
    vertexMod: '', blend: 'mix', uses: ['angle'], shared: GD,
    uniforms: `uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform float arms; uniform float reach_from; uniform float reach_to; uniform float ease;
uniform float turns; uniform float span; uniform float drift; uniform float thickness; uniform float grow; uniform float catch_from; uniform float pop;
uniform float fade_in; uniform float fade_from; uniform float opacity;
float curve(float t) {
  return ease > 0.0 ? 1.0 - pow(1.0 - t, ease) : pow(t, -ease);
}`,
    defaults: { ...WIND_COLORS, arms: 6, reach_from: 0.25, reach_to: 0.9, ease: 2.5, turns: 0.4, span: 1.6, drift: 0.15, thickness: 0.07, grow: 0.2, catch_from: 0.6, pop: 0.1, fade_in: 0, fade_from: 1, opacity: 0.9 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float seed = floor(vAngle * 10.0);
  float turn = vAngle;
  vec2 p = UV * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float k = curve(age);
  float spin = turn + turns * TAU * k;
  float tail = span * smoothstep(0.0, grow, age) * (1.0 - smoothstep(catch_from, 1.0, age)); // the stroke's length now
  float pop_now = 1.0 - smoothstep(0.0, max(pop, 0.001), age);
  float best = 0.0;
  vec3 col = body.rgb;
  for (int i = 0; i < 12; i++) {
    if (float(i) >= arms) {
      break;
    }
    float h1 = fx_hash(vec2(float(i), 3.0 + seed));
    float h2 = fx_hash(vec2(float(i), 9.0 + seed));
    float head_r = mix(reach_from, reach_to, k) * mix(0.78, 1.05, h1);
    float head_a = spin + (float(i) + 0.35 * h2) * TAU / arms;
    float len = tail * mix(0.65, 1.0, h2);
    float phi = mod(sign(turns + 1e-4) * (head_a - a), TAU); // radians behind the head, along the spin
    float s = phi / max(len, 0.001); // 0 at the head, 1 at the tip of the tail
    float rc = head_r - drift * phi; // the stroke's centre line
    float w = thickness * mix(0.7, 1.15, h1) * (1.0 - 0.5 * age) * (1.0 + 0.4 * pop_now);
    w *= s < 0.0 ? 0.0 : (s < 0.1 ? sqrt(s / 0.1) : pow(max(1.0 - (s - 0.1) / 0.9, 0.0), 1.3)); // round head, long taper
    float d = abs(r - rc) / max(w, 0.0001); // 0 on the centre line, 1 on the edge
    float aa = clamp(fwidth(d) * 1.5, 0.001, 0.5);
    float in_s = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * step(s, 1.0);
    if (in_s > best) {
      best = in_s;
      vec3 c = mix(core.rgb, body.rgb, smoothstep(0.3 + 0.3 * pop_now - aa, 0.3 + 0.3 * pop_now, d + 0.4 * s));
      col = mix(c, rim.rgb, smoothstep(0.66 - aa, 0.66, d) * (1.0 - pop_now));
    }
  }
  float alpha = best * opacity;
  if (fade_from < 1.0) {
    alpha *= 1.0 - smoothstep(fade_from, 1.0, age);
  }
  if (fade_in > 0.0) {
    alpha *= smoothstep(0.0, fade_in, age);
  }
  ALBEDO = col;
  ALPHA = alpha;`,
  },

  // wind_dust.gdshader: a see-through smear of blown dust, streaked along the way it travels (quad Y along its flight).
  windDust: {
    blend: 'mix', uses: ['angle'], shared: GD,
    vertexMod: 'pos.xy *= mix(0.55, 1.15, 1.0 - pow(1.0 - age, 2.0)); // spreads out as it drifts',
    uniforms: 'uniform vec4 light; uniform vec4 dark; uniform float opacity; uniform float streaks;',
    defaults: { light: [0.9, 0.92, 0.86, 1], dark: [0.5, 0.56, 0.52, 1], opacity: 0.6, streaks: 4 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float seed = vAngle * 13.0;
  vec2 p = vec2(UV.x * 2.0 - 1.0, 1.0 - UV.y * 2.0); // +y = the front, where it is heading
  float n = fx_fbm(vec2(p.x * streaks + seed, p.y * 0.8 - age * 2.0 + seed)); // streaks along the travel
  float body = 1.0 - length(vec2(p.x, p.y * (p.y > 0.0 ? 1.2 : 0.85))); // a blunt front, a longer thinning back
  float dens = smoothstep(0.0, 0.6, body) * (0.25 + n) - 0.55 * age; // thins into wisps as it ages
  vec3 col = mix(dark.rgb, light.rgb, smoothstep(0.35, 0.65, n + 0.2 * p.y));
  ALBEDO = col;
  ALPHA = clamp(dens * 1.6, 0.0, 1.0) * opacity * smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.75, 1.0, age));`,
  },

  // wind_funnel.gdshader on an open cone: bands of air spiralling round and up; it rises, sways, then unwinds.
  windFunnel: {
    blend: 'mix', uses: ['time'],
    shared: `${GD}
uniform float height; uniform float sway; uniform float grow; uniform float unwind_from;
varying float vH;
varying float vOpen;`,
    vertexMod: `
  vH = position.y / height + 0.5;
  float rise = grow > 0.0 ? 1.0 - pow(1.0 - clamp(age / grow, 0.0, 1.0), 2.0) : 1.0;
  vOpen = unwind_from < 1.0 ? smoothstep(unwind_from, 1.0, age) : 0.0;
  pos.xz *= mix(0.35, 1.0, rise) * (1.0 + vOpen * (0.3 + 0.9 * vH));
  pos.y = (vH * rise * (1.0 + 0.25 * vOpen) - 0.5) * height;
  pos.xz += sway * vH * vH * vec2(sin(aTime * 2.3 + vH * 2.0), cos(aTime * 1.7 + vH * 2.6));`,
    uniforms: `uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform vec4 dust; uniform float bands; uniform float twist; uniform float spin;
uniform float width; uniform float dashes; uniform float veil; uniform float fade; uniform float opacity; uniform float back_dim;`,
    defaults: { ...WIND_COLORS, dust: [0.72, 0.7, 0.62, 0], height: 3, bands: 3, twist: 1, spin: 1.5, width: 0.35, dashes: 0, veil: 0.1, sway: 0.12, grow: 0, unwind_from: 1, fade: 0, opacity: 0.9, back_dim: 0.45 },
    body: `
  float TIME = vTime;
  float h = vH;
  float open = vOpen;
  float q = (vUv.x - twist * h + TIME * spin) * bands; // across the bands
  float id = mod(floor(q), bands);
  float lateral = abs(fract(q) - 0.5) * 2.0; // 0 in the middle of a band, 1 halfway to the next
  float w = width * (1.0 - 0.6 * open);
  if (dashes > 0.0) {
    float g = fract(h * dashes + fx_hash(vec2(id, 5.0)));
    w *= g < 0.65 ? (g < 0.06 ? sqrt(g / 0.06) : 1.0 - (g - 0.06) / 0.59) : 0.0;
  }
  float d = lateral / max(w, 0.0001); // 0 in the middle of a band, 1 on its edge
  float aa = clamp(fwidth(d) * 1.5, 0.001, 0.5);
  float band = 1.0 - smoothstep(1.0 - aa, 1.0, d);
  vec3 col = mix(core.rgb, body.rgb, smoothstep(0.3 - aa, 0.3, d));
  col = mix(col, rim.rgb, smoothstep(0.68 - aa, 0.68, d));
  col = mix(body.rgb, col, band);
  col = mix(col, dust.rgb, dust.a * (1.0 - smoothstep(0.0, 0.4, h)));
  float a = max(band, veil);
  if (!gl_FrontFacing) {
    a *= back_dim;
    col = mix(col, rim.rgb, 0.35);
  }
  a *= smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.8, 1.0, h)) * (1.0 - open) * opacity;
  if (fade > 0.0) {
    a *= smoothstep(0.0, fade, age) * (1.0 - smoothstep(1.0 - fade, 1.0, age));
  }
  ALBEDO = col;
  ALPHA = a;`,
  },

  // wind_wisp.gdshader: a speed line of air flying head first (tall thin quad, Y along its flight).
  windWisp: {
    vertexMod: '', blend: 'mix', uses: ['angle'], shared: GD,
    uniforms: 'uniform vec4 core; uniform vec4 body; uniform vec4 rim; uniform float bend; uniform float grow; uniform float catch_from; uniform float opacity; uniform float appear_at;',
    defaults: { ...WIND_COLORS, bend: 0.25, grow: 0.25, catch_from: 0.5, opacity: 0.9, appear_at: 0 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float seed = vAngle * 13.0;
  float x = UV.x * 2.0 - 1.0;
  float y = UV.y; // 0 at the leading end, 1 at the far end of the quad
  float len = smoothstep(0.0, grow, age);
  float back = 0.9 * smoothstep(catch_from, 1.0, age); // the tail end runs up to the head
  float t = (y - 0.04) / max(len - back, 0.001); // 0 at the head, 1 at the tail
  float bow = bend * sin(seed) * t * t; // the tail curls off to one side
  float w = t < 0.0 ? 0.0 : (t < 0.08 ? sqrt(t / 0.08) : pow(max(1.0 - (t - 0.08) / 0.92, 0.0), 0.9));
  w *= 0.9 * (1.0 - 0.4 * age);
  float d = abs(x - bow) / max(w, 0.0001);
  float aa = clamp(fwidth(d) * 1.5, 0.001, 0.5);
  vec3 col = mix(core.rgb, body.rgb, smoothstep(0.32 - aa, 0.32, d + 0.5 * t));
  col = mix(col, rim.rgb, smoothstep(0.7 - aa, 0.7, d));
  ALBEDO = col;
  ALPHA = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * step(t, 1.0) * opacity * (1.0 - smoothstep(0.85, 1.0, age)) * step(appear_at, age);`,
  },

  // wind_leaf.gdshader: a pointed leaf that tumbles (its spin flips it over, showing the paler underside).
  windLeaf: {
    blend: 'mix', uses: ['angle'],
    shared: `${GD}
uniform float tumble; uniform float shrink_from;
varying float vShade;
varying float vFlip;`,
    vertexMod: `
  vShade = aSeed;
  float c = cos(aAngle * tumble + vShade * 40.0);
  vFlip = c;
  pos.x *= sign(c) * max(abs(c), 0.15); // seen edge-on, then from the back
  pos.xy *= 1.0 - smoothstep(shrink_from, 1.0, age);`,
    uniforms: 'uniform vec4 light; uniform vec4 light2; uniform vec4 dark; uniform vec4 under; uniform vec4 edge; uniform float appear_at;',
    defaults: { light: [0.58, 0.86, 0.3, 1], light2: [0.86, 0.9, 0.36, 1], dark: [0.25, 0.56, 0.2, 1], under: [0.78, 0.92, 0.55, 1], edge: [0.07, 0.28, 0.12, 1], tumble: 1.6, shrink_from: 0.75, appear_at: 0 },
    body: `
  vec2 UV = vec2(vUv.x, 1.0 - vUv.y);
  float shade = vShade;
  float flip = vFlip;
  vec2 p = vec2(UV.x * 2.0 - 1.0, 1.0 - UV.y * 2.0); // +y = the tip
  float v = (p.y + 0.7) / 1.65; // 0 at the foot of the blade, 1 at the tip
  float hw = 0.62 * pow(max(sin(PI * clamp(v, 0.0, 1.0)), 0.0), 0.7) * (1.0 - 0.3 * v) * step(0.0, v) * step(v, 1.0);
  float d = abs(p.x) / max(hw, 0.0001); // 0 on the midrib, 1 on the edge
  float aa = clamp(fwidth(d) * 1.5, 0.001, 0.5);
  float blade = 1.0 - smoothstep(1.0 - aa, 1.0, d);
  float stem = (1.0 - smoothstep(0.05, 0.08, abs(p.x))) * step(-0.98, p.y) * step(p.y, -0.6);
  vec3 col = flip > 0.0 ? mix(mix(light.rgb, light2.rgb, shade), dark.rgb, step(0.0, p.x)) : under.rgb;
  col = mix(col, edge.rgb, (1.0 - smoothstep(0.035, 0.07, abs(p.x))) * step(0.0, flip) * 0.8); // midrib, on the top side
  col = mix(col, edge.rgb, smoothstep(0.72 - aa, 0.72, d));
  col = mix(col, edge.rgb, stem * (1.0 - blade));
  ALBEDO = col;
  ALPHA = max(blade, stem) * step(appear_at, age);`,
  },

  // ─═̷─ Original placement effects (Hipster, 4 Dec): Sky Pillar, Prism Shatter, Ink Bloom, Fireflies, Confetti Pop ─═̷─

  // A column of light on an open cylinder (uv.y 0 at the foot): its lit head falls from the top in `fall` of its life,
  // it swells as it lands, then thins and fades. Brightest where it faces the camera (a soft beam, a white core).
  skyPillar: {
    blend: 'add',
    shared: `uniform float fall; uniform float thin_from; uniform float flare; uniform float swell;
varying float vV;
varying vec3 vN;`,
    vertexMod: `
  vV = uv.y;
  float land = exp(-pow((age - fall) * 14.0, 2.0));
  float thin = mix(1.0, 0.06, smoothstep(thin_from, 1.0, age));
  float foot = 1.0 + flare * (1.0 - smoothstep(0.0, 0.09, vV)) * smoothstep(fall * 0.8, fall, age) * (1.0 - smoothstep(fall, 0.6, age));
  pos.xz *= thin * (1.0 + swell * land) * foot;
  vN = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);`,
    uniforms: 'uniform vec4 core; uniform vec4 body; uniform vec4 edge; uniform float streaks; uniform float intensity;',
    defaults: { core: [1, 1, 0.94, 1], body: [1, 0.86, 0.5, 1], edge: [1, 0.6, 0.18, 1], fall: 0.1, thin_from: 0.3, flare: 0.8, swell: 0.6, streaks: 18, intensity: 1 },
    body: `
  float head = 1.0 - clamp(age / fall, 0.0, 1.0); // 1 at the top, 0 on the ground
  float aa = fwidth(vV) * 1.5 + 0.002;
  float lit = smoothstep(head - aa, head + aa, vV);
  float falling = 1.0 - smoothstep(fall, fall + 0.05, age);
  float band = exp(-pow((vV - head) * 16.0, 2.0)) * falling;
  float ndv = abs(dot(normalize(vN), normalize(-vViewPos)));
  float hot = pow(ndv, 5.0);
  float soft = pow(ndv, 1.3);
  float id = floor(vUv.x * streaks); // light running down in columns (no seam where uv.x wraps)
  float sc = fx_noise(vec2(id * 3.7, vV * 10.0 + age * 22.0 + fx_hash(vec2(id, 2.0)) * 9.0));
  float top = 1.0 - smoothstep(0.2, 1.0, vV);
  float land = exp(-pow((age - fall) * 9.0, 2.0));
  float life = 1.0 - smoothstep(mix(thin_from, 1.0, 0.45), 1.0, age);
  float glow = (soft * (0.15 + 0.5 * sc) * 0.7 + hot * 0.45) * mix(0.25, 1.0, top) * lit * (1.0 + 1.2 * land) * intensity;
  vec3 col = mix(edge.rgb, body.rgb, soft);
  col = mix(col, core.rgb, clamp(hot + band + land * 0.6, 0.0, 1.0));
  ALBEDO = col;
  ALPHA = clamp(glow * life + band * 1.5, 0.0, 1.0);`,
  },

  // A flat shock ring of light (plane mesh 2: the quad grows with the ring, so it covers no more than it must):
  // a crisp leading edge, a glow trailing inside, a thinner echo, and a hard flash disc at its start.
  skyShock: {
    blend: 'add',
    shared: `uniform float reach; uniform float start;
varying float vR;`,
    vertexMod: `
  vR = mix(start, reach, 1.0 - pow(1.0 - age, 3.0));
  pos.xz *= vR * 1.15;`,
    uniforms: 'uniform vec4 core; uniform vec4 body; uniform float thickness; uniform float flash; uniform float flash_r;',
    defaults: { core: [1, 1, 0.92, 1], body: [1, 0.72, 0.3, 1], reach: 4, start: 0.3, thickness: 0.3, flash: 0.5, flash_r: 0.9 },
    body: `
  vec2 p = (vUv * 2.0 - 1.0) * vR * 1.15; // metres
  float r = length(p);
  float d = vR - r; // metres behind the front
  float aa = fwidth(r) * 1.5;
  float w = thickness * mix(1.0, 0.45, age);
  float ring = smoothstep(-aa, 0.0, d) * exp(-max(d, 0.0) / w);
  float line = smoothstep(-aa, 0.0, d) * (1.0 - smoothstep(0.0, max(w * 0.25, aa), d)); // the white-hot front
  float echo = exp(-pow((d - w * 3.0) / (w * 0.3), 2.0)) * 0.5;
  float disc = exp(-pow(r / flash_r, 2.0)) * (1.0 - smoothstep(0.0, flash, age)) * 1.6;
  float fade = pow(1.0 - age, 1.4);
  ALBEDO = mix(body.rgb, core.rgb, clamp(line + disc, 0.0, 1.0));
  ALPHA = clamp((ring * 0.75 + line + echo) * fade + disc, 0.0, 1.0) * (1.0 - smoothstep(0.97, 1.0, r / (vR * 1.15)));`,
  },

  // Light on the ground: a soft pool, an optional ring (rainbow = 1: split into a spectrum like light through a prism)
  // and optional turning rays outside the ring; fades in over `attack`, out from `release_from`.
  groundGlow: {
    vertexMod: '', blend: 'add', uses: ['angle'],
    uniforms: `uniform vec4 color; uniform vec4 hot; uniform float pool; uniform float ring; uniform float ring_w; uniform float rays; uniform float spin;
uniform float attack; uniform float release_from; uniform float intensity; uniform float rainbow;
${HUE}`,
    defaults: { color: [1, 0.75, 0.3, 1], hot: [1, 0.97, 0.85, 1], pool: 0.35, ring: 0, ring_w: 0.04, rays: 0, spin: 0, attack: 0.1, release_from: 0.6, intensity: 1, rainbow: 0 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x) + vAngle + spin * age;
  float env = smoothstep(0.0, attack, age) * (1.0 - smoothstep(release_from, 1.0, age));
  float glow = exp(-r * r / max(pool * pool, 0.0001));
  float x = (r - ring) / max(ring_w, 0.0001);
  float rg = ring > 0.0 ? exp(-x * x) : 0.0;
  float ry = rays > 0.0 ? pow(0.5 + 0.5 * cos(a * rays), 14.0) * smoothstep(ring * 0.9, ring * 1.1, r) * (1.0 - smoothstep(ring * 1.1, ring * 1.85, r)) : 0.0;
  vec3 col = mix(color.rgb, hot.rgb, clamp(glow + rg * 0.5, 0.0, 1.0));
  if (rainbow > 0.5) {
    col = mix(col, fx_hue(clamp(0.4 - x * 0.4, 0.0, 0.8)), rg);
  }
  ALBEDO = col;
  ALPHA = clamp((glow * 0.8 + rg + ry * 0.7) * env * intensity, 0.0, 1.0) * (1.0 - smoothstep(0.9, 1.0, r));`,
  },

  // A small light that blinks at its own rate: an ember, a firefly, a fleck. spiral = 1: it flies itself (layer
  // facing 'fixed', no speed): from radius_from round and in to the layer's spot `height_to` up, converged at
  // `converge` of its life; then it brightens (flare) and goes out between out_from and out_to.
  mote: {
    blend: 'add', uses: ['time'],
    shared: `${GD}
uniform float spiral; uniform float turns; uniform float converge; uniform float radius_from; uniform float height_from; uniform float height_to;
uniform float blink; uniform float size_jitter; uniform float orbit;
varying float vBlink;
varying float vHue;`,
    vertexMod: `
  float h1 = fract(aSeed * 13.37 + 0.11);
  float h2 = fract(aSeed * 71.13 + 0.37);
  float h3 = fract(aSeed * 7.77 + 0.73);
  vHue = h2;
  vBlink = 0.2 + 0.8 * pow(0.5 + 0.5 * sin(aTime * blink * (0.6 + 0.8 * h3) + h1 * 40.0), 2.0);
  float sz = mix(1.0 - size_jitter, 1.0 + size_jitter, h3);
  if (spiral > 0.5) {
    float k = clamp(age / (converge * mix(0.78, 1.0, h3)), 0.0, 1.0);
    float e = k * k * k * (k * (k * 6.0 - 15.0) + 10.0);
    float ang = h1 * TAU + turns * TAU * (0.75 + 0.5 * h2) * e + aTime * 3.0 * e; // and on round, once gathered
    float rad = mix(radius_from * mix(0.6, 1.0, h2), orbit * mix(0.8, 1.2, h3), e);
    vec3 off = vec3(cos(ang) * rad, mix(height_from * mix(0.15, 1.0, h3), height_to + (h2 - 0.5) * 0.25, e), sin(ang) * rad);
    off += (0.1 * (1.0 - e) + 0.03 * e) * vec3(sin(aTime * 3.1 + h1 * 20.0), sin(aTime * 2.3 + h2 * 20.0), cos(aTime * 2.7 + h3 * 20.0));
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    pos = off + (right * position.x + up * position.y) * sz * mix(1.0, 0.65, e);
  } else {
    pos.xy *= sz;
  }`,
    uniforms: 'uniform vec4 color; uniform vec4 color2; uniform vec4 hot; uniform float halo; uniform float fade_in; uniform float out_from; uniform float out_to; uniform float flare; uniform float dot_size;',
    defaults: { color: [1, 0.9, 0.4, 1], color2: [0.72, 1, 0.35, 1], hot: [1, 1, 0.85, 1], halo: 5, fade_in: 0.1, out_from: 0.7, out_to: 1, flare: 0, dot_size: 0.24, spiral: 0, turns: 1, converge: 0.7, orbit: 0.3, radius_from: 1.5, height_from: 1.4, height_to: 0.7, blink: 8, size_jitter: 0.3 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float dot_ = 1.0 - smoothstep(dot_size * 0.4, dot_size, r);
  float glow = exp(-r * r * halo) * (1.0 - smoothstep(0.75, 1.0, r));
  float gather = smoothstep(out_from - 0.12, out_from, age);
  float env = smoothstep(0.0, max(fade_in, 0.0001), age) * (1.0 - smoothstep(out_from, max(out_to, out_from + 0.001), age));
  float b = mix(vBlink, 1.0, gather) * (1.0 + flare * gather);
  vec3 col = mix(color.rgb, color2.rgb, vHue);
  ALBEDO = mix(col, hot.rgb, clamp(dot_ + flare * gather * 0.5, 0.0, 1.0));
  ALPHA = clamp((dot_ + glow * mix(0.75, 0.4, gather)) * b * env, 0.0, 1.0);`,
  },

  // A hovering pane of crystal glass (a tall hexagon in the middle of its quad): pops in, a glint runs over it, a
  // thin-film rainbow sheen shifts with where it is seen from, its Voronoi facets crack open from one spot (edges flare
  // white), and at `shatter` it is gone and a ring of split light (red outside, violet inside) runs out to the quad's edge.
  glassPane: {
    vertexMod: '', blend: 'mix', uses: ['angle'], shared: GD,
    uniforms: `uniform vec4 glass; uniform vec4 edge; uniform float pane; uniform float cells; uniform float appear; uniform float crack_from;
uniform float shatter; uniform float sheen;
${HUE}
// Voronoi: (F1, F2 - F1, the cell's hash).
vec3 voro(vec2 x, float s) {
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = vec2(fx_hash(n + g + s), fx_hash(n + g + s + 19.7)) * 0.8 + 0.1;
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; id = fx_hash(n + g + s + 7.3); } else if (d < d2) { d2 = d; }
    }
  }
  return vec3(d1, d2 - d1, id);
}`,
    defaults: { glass: [0.82, 0.93, 1, 0.22], edge: [1, 1, 1, 1], pane: 0.42, cells: 3.2, appear: 0.22, crack_from: 0.5, shatter: 0.7, sheen: 0.4 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float seed = floor(vAngle * 10.0);
  float ka = clamp(age / appear, 0.0, 1.0);
  float s = max(1.0 - pow(1.0 - ka, 3.0) + 0.14 * sin(ka * PI), 0.001);
  vec2 q = p / (pane * s);
  q.y /= 1.22;
  vec2 aq = abs(q);
  float hexd = max(aq.x, aq.x * 0.5 + aq.y * 0.866) / 0.866; // 1 on the hexagon's edge
  float aa = fwidth(hexd) * 1.5;
  float inside = 1.0 - smoothstep(1.0 - aa, 1.0, hexd);
  float bevel = smoothstep(0.86 - aa, 0.9, hexd) * inside;
  vec3 v = voro(q * cells + seed * 1.7, seed);
  float ea = fwidth(v.y) * 1.2;
  float ct = clamp((age - crack_from) / max(shatter - crack_from, 0.001), 0.0, 1.0);
  float cracked = 1.0 - smoothstep(ct * 2.4 - 0.15, ct * 2.4, length(q - vec2(0.3, 0.35)));
  float facet = 1.0 - smoothstep(0.0, 0.05 + ea, v.y);
  float crack = (1.0 - smoothstep(0.0, 0.12 + ea, v.y)) * cracked;
  vec2 vd = vViewPos.xy / max(-vViewPos.z, 0.1); // where it is seen from
  vec3 film = fx_hue(fract(dot(vd, vec2(1.4, 0.9)) * 1.6 + v.z * 0.4 + q.x * 0.25 - q.y * 0.2 + age * 0.9));
  float glint = exp(-pow((q.x * 0.8 + q.y * 0.6 - mix(-1.6, 1.6, clamp(age / crack_from, 0.0, 1.0))) * 4.0, 2.0));
  vec3 col = glass.rgb * (0.65 + 0.6 * v.z);
  float a = glass.a * (0.4 + 1.2 * v.z);
  col = mix(col, film, sheen * (0.4 + 0.6 * v.z));
  a = max(a, sheen * 0.45 * v.z);
  col = mix(col, mix(film, edge.rgb, 0.45), facet);
  a = max(a, facet * 0.5);
  col = mix(col, edge.rgb, glint * 0.85);
  a = max(a, glint * 0.7);
  col = mix(col, edge.rgb, crack);
  a = max(a, crack);
  col = mix(col, mix(edge.rgb, film, 0.35), bevel);
  a = max(a, bevel * 0.95);
  float white = smoothstep(shatter - 0.07, shatter, age);
  col = mix(col, edge.rgb, white * 0.7);
  float paneA = a * inside * (1.0 - step(shatter, age));
  float kr = clamp((age - shatter) / max(1.0 - shatter, 0.001), 0.0, 1.0);
  float R = mix(pane * 0.9, 0.96, 1.0 - pow(1.0 - kr, 2.5));
  float w = mix(0.14, 0.04, kr);
  float x = (R - length(p)) / w; // 0 on the ring's outer edge, 1 on its inner edge
  float xa = fwidth(x) * 1.5;
  float ringA = smoothstep(0.0, xa, x) * (1.0 - smoothstep(1.0 - xa, 1.0, x)) * step(shatter, age) * (1.0 - kr) * 0.95;
  vec3 spec = fx_hue(clamp(x, 0.0, 1.0) * 0.78);
  ALBEDO = (col * paneA + spec * ringA) / max(paneA + ringA, 0.0001);
  ALPHA = max(paneA, ringA);`,
  },

  // A glass shard (a seeded triangle): tinted with its own spectrum hue, which shifts as it turns (thin film), white
  // edges, a white glint when it faces the camera; shrinks away at the end.
  prismShard: {
    vertexMod: 'pos.xy *= 1.0 - smoothstep(0.55, 1.0, age);', blend: 'mix',
    uniforms: `uniform vec4 edge; uniform float tint; uniform float opacity;
${HUE}
float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
  vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}`,
    defaults: { edge: [1, 1, 1, 1], tint: 0.65, opacity: 0.7 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float sd = vSeed * 17.0;
  vec2 a = vec2(-0.95, -0.85 + fx_hash(vec2(sd, 1.0)) * 0.6);
  vec2 b = vec2(0.95, -0.95 + fx_hash(vec2(sd, 2.0)) * 0.7);
  vec2 c = vec2(-0.5 + fx_hash(vec2(sd, 3.0)) * 1.0, 0.97);
  float d = sdTri(p, a, b, c);
  float aa = fwidth(d) * 1.5;
  float inside = 1.0 - smoothstep(-aa, 0.0, d);
  float rim = smoothstep(-0.09 - aa, -0.09, d);
  vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
  float ndv = abs(dot(n, normalize(-vViewPos)));
  vec3 hue = fx_hue(fract(vSeed + (1.0 - ndv) * 0.4));
  float glint = smoothstep(0.93, 0.995, ndv);
  vec3 col = mix(vec3(1.0), hue, tint);
  col = mix(col, edge.rgb, rim * 0.7);
  col = mix(col, vec3(1.0), glint);
  ALBEDO = col;
  ALPHA = inside * mix(opacity, 1.0, max(rim, glint));`,
  },

  // Ink on the ground (matter, not light): it splashes out in `splash` of its life, creeps on in branching tendrils
  // (domain-warped, fingered outline) with satellite drops round it, a thin gold rim on its edge, then from
  // `drain_from` it draws back into the centre and is gone.
  inkBloom: {
    vertexMod: '', blend: 'mix', shared: GD,
    uniforms: 'uniform vec4 ink; uniform vec4 sheen; uniform vec4 gold; uniform float reach; uniform float splash; uniform float drain_from; uniform float fingers; uniform float rim; uniform float warp;',
    defaults: { ink: [0.025, 0.01, 0.045, 1], sheen: [0.2, 0.07, 0.3, 1], gold: [1, 0.78, 0.3, 1], reach: 0.82, splash: 0.16, drain_from: 0.62, fingers: 7, rim: 0.012, warp: 0.35 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float seed = floor(vSeed * 97.0);
  float grow = 1.0 - pow(1.0 - clamp(age / splash, 0.0, 1.0), 3.0);
  float creep = smoothstep(splash, drain_from, age);
  float drain = smoothstep(drain_from, 0.96, age);
  float R = reach * grow * (0.8 + 0.2 * creep) * (1.0 - drain * drain * (3.0 - 2.0 * drain));
  vec2 w = vec2(fx_fbm(p * 2.3 + seed), fx_fbm(p * 2.3 + seed + 5.2)) - 0.5;
  vec2 q = p + w * warp;
  float r = length(q);
  vec2 dir = q / max(r, 0.0001);
  float a = atan(q.y, q.x);
  float n1 = fx_noise(dir * 2.0 + seed);
  float f1 = pow(0.5 + 0.5 * cos(a * fingers + n1 * 6.0), 4.0);
  float f2 = pow(0.5 + 0.5 * cos(a * fingers * 2.0 + n1 * 9.0 + r * 7.0), 6.0) * smoothstep(0.25, 0.6, r / max(R, 0.001));
  float len = 0.4 + 0.55 * f1 * mix(0.55, 1.0, fx_noise(dir * 3.5 - seed)) + 0.22 * f2;
  float field = R * len - r; // > 0 in the ink
  vec2 g = p * 9.0 + seed;
  vec2 cell = floor(g);
  vec2 cp = (cell + 0.5 + (vec2(fx_hash(cell), fx_hash(cell + 3.1)) - 0.5) * 0.7 - seed) / 9.0;
  float cr = length(cp);
  float on = step(0.68, fx_hash(cell + 7.7)) * step(0.5 * reach, cr) * step(cr, 1.02 * reach) * step(cr, R * 1.15);
  float drop = (mix(0.012, 0.034, fx_hash(cell + 9.1)) - length(p - cp)) * on - (1.0 - on);
  float aa = fwidth(field) * 1.2 + 0.0005;
  float body = step(drop, field);
  float wet = (1.0 - smoothstep(0.0, 0.05, field)) * 0.5 * body;
  float rimB = (1.0 - smoothstep(rim - aa, rim + aa, field)) * body;
  field = max(field, drop);
  float inside = smoothstep(-aa, aa, field);
  vec3 col = mix(ink.rgb, sheen.rgb, smoothstep(0.5, 0.85, fx_fbm(p * 5.0 + seed + age)) * 0.6);
  col = mix(col, sheen.rgb, wet);
  col = mix(col, gold.rgb, rimB);
  ALBEDO = col;
  ALPHA = inside;`,
  },

  // A piece of paper confetti (drawn opaque: it is matter, and sorts with the depth buffer): one of the five paper
  // colours, the back a shade darker, lit by its facing, a glint face-on; it flutters sideways in world space.
  confetti: {
    blend: 'opaque', uses: ['time'],
    shared: `uniform float sway; uniform float shrink_from;
varying float vPick;`,
    vertexMod: `
  vPick = floor(fract(aSeed * 7.13) * 5.0);
  float h = fract(aSeed * 91.7);
  vec3 sw = vec3(sin(aTime * 6.0 + h * 30.0), 0.0, cos(aTime * 4.7 + h * 20.0)) * sway * smoothstep(0.1, 0.35, age);
  mat3 m = mat3(instanceMatrix);
  vec3 local = transpose(m) * sw / max(dot(m[0], m[0]), 0.000001); // the world-space sway in the tumbling quad's own space
  pos = pos * (1.0 - smoothstep(shrink_from, 1.0, age)) + local;`,
    uniforms: `uniform vec4 c1; uniform vec4 c2; uniform vec4 c3; uniform vec4 c4; uniform vec4 c5;
${PAPER_PICK}`,
    defaults: { ...PAPER_COLORS, sway: 0.12, shrink_from: 0.85 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  vec3 col = paper(vPick);
  vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
  float ndv = abs(dot(n, normalize(-vViewPos)));
  float lit = abs(dot(n, normalize((viewMatrix * vec4(0.3, 1.0, 0.4, 0.0)).xyz)));
  col *= (gl_FrontFacing ? 1.0 : 0.78) * (0.72 + 0.38 * lit);
  col = mix(col, vec3(1.0), pow(ndv, 24.0) * 0.5);
  ALBEDO = col;
  ALPHA = step(length(max(abs(p) - 0.7, 0.0)), 0.3);`,
  },

  // A curly paper streamer (tall quad, Y along its flight, the head first): a ribbon that twists (thin when edge-on,
  // the darker back showing) and curls more toward its tail, unfurling over `unfurl` of its life.
  streamer: {
    blend: 'mix', uses: ['time'],
    shared: 'varying float vPick;',
    vertexMod: 'vPick = floor(fract(aSeed * 7.13) * 5.0);',
    uniforms: `uniform vec4 c1; uniform vec4 c2; uniform vec4 c3; uniform vec4 c4; uniform vec4 c5; uniform float curls; uniform float width; uniform float unfurl;
${PAPER_PICK}`,
    defaults: { ...PAPER_COLORS, curls: 2.5, width: 0.35, unfurl: 0.25 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float y = 1.0 - vUv.y; // 0 at the head, 1 at the tail
  float shown = step(y, smoothstep(0.0, unfurl, age));
  float ph = y * curls * 6.2832 - vTime * 9.0 + vSeed * 20.0;
  float cx = sin(ph) * 0.55 * smoothstep(0.0, 0.25, y);
  float twist = cos(ph * 0.5 + vSeed * 7.0);
  float w = width * (0.25 + 0.75 * abs(twist)) * (1.0 - 0.45 * y);
  float d = abs(p.x - cx) / max(w, 0.0001);
  float aa = clamp(fwidth(d) * 1.5, 0.001, 0.5);
  vec3 col = paper(vPick) * (twist > 0.0 ? 1.0 : 0.72);
  ALBEDO = col;
  ALPHA = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * shown * (1.0 - smoothstep(0.85, 1.0, age));`,
  },

  // A cartoon pop: a white disc with a coloured outline punches out and opens into a ring, while short round-ended
  // dashes in paper colours fly out round it.
  popBurst: {
    vertexMod: '', blend: 'mix',
    uniforms: `uniform vec4 core; uniform vec4 rim; uniform vec4 c1; uniform vec4 c2; uniform vec4 c3; uniform vec4 c4; uniform vec4 c5; uniform float dashes;
${PAPER_PICK}`,
    defaults: { ...PAPER_COLORS, core: [1, 1, 0.97, 1], rim: [1, 0.84, 0.15, 1], dashes: 10 },
    body: `
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float pop = 1.0 - pow(1.0 - clamp(age * 4.0, 0.0, 1.0), 3.0);
  float R = mix(0.12, 0.5, pop);
  float hole = R * smoothstep(0.2, 0.8, age);
  float aa = fwidth(r) * 1.5;
  float disc = smoothstep(hole - aa, hole + aa, r) * (1.0 - smoothstep(R - aa, R + aa, r));
  float outline = smoothstep(R - 0.07 - aa, R - 0.07 + aa, r);
  float n = (a / 6.2832 + 0.5) * dashes;
  float id = mod(floor(n + 0.5), dashes);
  float lat = abs(fract(n + 0.5) - 0.5) * 6.2832 / dashes * r;
  float d0 = mix(0.3, 0.62, pop) + 0.22 * smoothstep(0.3, 1.0, age);
  float dl = mix(0.24, 0.04, smoothstep(0.2, 1.0, age)) * (mod(id, 2.0) < 0.5 ? 1.0 : 0.6);
  float dd = length(vec2(r - clamp(r, d0, d0 + dl), lat));
  float dw = 0.055 * (1.0 - smoothstep(0.5, 1.0, age)) + 0.012;
  float dash = 1.0 - smoothstep(dw - aa, dw + aa, dd);
  vec3 col = mix(core.rgb, rim.rgb, outline);
  col = dash > disc ? paper(mod(id, 5.0)) : col;
  ALBEDO = col;
  ALPHA = max(disc, dash) * (1.0 - smoothstep(0.85, 1.0, age));`,
  },
}

function toUniform(value: number | number[], vector = false): THREE.IUniform {
  if (typeof value === 'number') return { value }
  if (vector) return { value: new THREE.Vector3(value[0], value[1], value[2]) }
  // Godot source_color is sRGB: convert to the working (linear) space like THREE.Color does.
  const c = new THREE.Color().setRGB(value[0], value[1], value[2], THREE.SRGBColorSpace)
  return { value: new THREE.Vector4(c.r, c.g, c.b, value[3] ?? 1) }
}

export type ShaderParams = Partial<Record<string, number | [number, number, number, number] | [number, number, number]>>

/** The per-instance inputs a shader reads (ImpactFx.tsx makes and fills only these). */
export function impactShaderInputs(id: ShaderId): InstanceInput[] {
  return DEFS[id].uses ?? []
}

// three draws a transparent double-sided material twice (back faces, then front): two draw calls a layer. The Hit &
// Impact sampler's effects keep exactly that; the Earth, Water & Wind ones draw once, as Godot does (one draw call a
// layer, Perf's budget), their reused flash and puff layers included.
const HIT_SAMPLER = new Set<ShaderId>(['flash', 'lines', 'ring', 'star', 'shard', 'spark', 'twinkle', 'plasma', 'arcs', 'groundRing', 'groundCracks', 'puff', 'chunk'])

const cache = new Map<string, THREE.ShaderMaterial>()

/**
 * One material per shader and parameter set, shared by every effect for the whole session (no recompiles).
 * `ground`: it lies on the floor (wins the depth test against it). `singlePass`: drawn once even when transparent and
 * double-sided (default: the Earth, Water & Wind shaders).
 */
export function impactMaterial(id: ShaderId, params: ShaderParams = {}, ground = false, singlePass = !HIT_SAMPLER.has(id)): THREE.ShaderMaterial {
  const key = `${id}:${ground ? 'ground:' : ''}${singlePass ? 'once:' : ''}${JSON.stringify(params)}`
  const known = cache.get(key)
  if (known) return known
  const def = DEFS[id]
  const uniforms: Record<string, THREE.IUniform> = {}
  for (const [name, value] of Object.entries({ ...def.defaults, ...params })) uniforms[name] = toUniform(value as number | number[], def.vectors?.includes(name))
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex(def),
    fragmentShader: fragment(def),
    transparent: def.blend !== 'opaque',
    depthWrite: def.blend === 'opaque',
    blending: def.blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: def.front ? THREE.FrontSide : THREE.DoubleSide,
  })
  if (singlePass) material.forceSinglePass = true
  // Layers that lie on the ground win the depth test against it (no flicker with the floor).
  if (ground || id === 'groundCracks' || id === 'groundRing') {
    material.polygonOffset = true
    material.polygonOffsetFactor = -2
    material.polygonOffsetUnits = -2
  }
  cache.set(key, material)
  return material
}
