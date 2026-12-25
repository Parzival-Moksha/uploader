// ░▒▓ POWERJUMP SHADERS ▓▒░
// Original procedural GLSL shaders for Powerjump (zero bought assets, zero
// textures, phone-light). Shared by the live VFX pools and the arrival warmup.
import * as THREE from 'three'

const NOISE_GLSL = /* glsl */ `
float pjHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float pjNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(pjHash(i), pjHash(i + vec2(1.0, 0.0)), f.x),
    mix(pjHash(i + vec2(0.0, 1.0)), pjHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
`

const BASIC_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

/** Take-off ground/air shockwave: crisp inner electric ring, solar outer flare, radial speed-rays. */
export function createTakeoffShockMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uFizzle: { value: 0 },
    },
    vertexShader: BASIC_VERT,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uProgress;
      uniform float uFizzle;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float angle = atan(p.y, p.x);
        float t = clamp(uProgress, 0.0, 1.0);
        float ease = 1.0 - pow(1.0 - t, 3.0);

        float ripple = pjNoise(vec2(angle * 4.0, r * 6.0 - t * 8.0));
        float mainR = mix(0.12, uFizzle > 0.5 ? 0.56 : 0.92, ease);
        float width = mix(0.11, 0.028, t);
        float ring1 = exp(-pow((r - mainR) / width, 2.0));

        float trailR = mix(0.06, 0.72, pow(t, 0.75));
        float ring2 = exp(-pow((r - trailR) / 0.06, 2.0)) * (1.0 - uFizzle * 0.85) * 0.65;

        // Sharp radial energy streaks shooting outward from the launch point.
        float rayWave = pow(max(0.0, sin(angle * 18.0 + ripple * 2.4)), 4.0);
        float rayMask = smoothstep(0.08, 0.25, r) * (1.0 - smoothstep(mainR * 0.75, min(1.0, mainR + 0.14), r));
        float rays = rayWave * rayMask * (1.0 - t) * (1.0 - uFizzle * 0.85) * 0.85;

        // Quick hot core flash under the soles on frame 1..8.
        float core = exp(-r * r * 14.0) * pow(1.0 - t, 3.5) * (1.0 - uFizzle * 0.7);

        float fade = pow(1.0 - t, 1.45) * (1.0 - smoothstep(0.88, 1.0, r));
        float alpha = clamp((ring1 * 1.15 + ring2 + rays + core * 1.1) * fade, 0.0, 1.0);
        alpha *= mix(1.0, 0.42, uFizzle);
        if (alpha <= 0.004) discard;

        vec3 hotCore = vec3(1.0, 0.99, 0.94);
        vec3 electricCyan = vec3(0.32, 0.91, 1.0);
        vec3 solarGold = vec3(1.0, 0.76, 0.28);
        vec3 fizzleCol = vec3(0.75, 0.58, 0.44);

        vec3 col = mix(solarGold, electricCyan, smoothstep(0.0, 0.65, ring1 + core));
        col = mix(col, hotCore, clamp(core + ring1 * (1.0 - t) * 0.65, 0.0, 1.0));
        col = mix(col, fizzleCol, uFizzle);

        gl_FragColor = vec4(col * (1.15 + core * 0.5), alpha);
      }
    `,
  })
}

/** Upward launch pressure sheath: luminous jet-cone rising from the feet on take-off. */
export function createTakeoffConeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uFizzle: { value: 0 },
    },
    vertexShader: BASIC_VERT,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uProgress;
      uniform float uFizzle;
      varying vec2 vUv;

      void main() {
        if (uFizzle > 0.5) discard;
        float t = clamp(uProgress, 0.0, 1.0);
        float y = vUv.y;
        float theta = vUv.x * 6.2831853;

        // Vertical rising wind/plasma filaments spiralling up the cone (crisp ribbons, not a solid white wall).
        float streaks = pow(pjNoise(vec2(vUv.x * 18.0 + y * 2.6, y * 4.5 - t * 10.5)), 2.8);
        float rib = pow(max(0.0, sin(theta * 5.0 - y * 6.5 + t * 15.0)), 4.0) * 0.62;

        // Moving luminous collar sweeping upward along the cone.
        float bandPos = mix(0.05, 0.92, pow(t, 0.65));
        float band = exp(-pow((y - bandPos) / 0.18, 2.0));

        float vFade = smoothstep(0.0, 0.16, y) * (1.0 - smoothstep(0.55, 1.0, y));
        float lifeFade = pow(1.0 - t, 1.4);
        float alpha = clamp((streaks * 0.85 + rib + band * 0.52) * vFade * lifeFade * 0.72, 0.0, 0.88);
        if (alpha <= 0.004) discard;

        vec3 cyan = vec3(0.18, 0.86, 1.0);
        vec3 gold = vec3(1.0, 0.72, 0.20);
        vec3 white = vec3(1.0, 0.99, 0.94);
        vec3 col = mix(gold, cyan, smoothstep(0.08, 0.62, y));
        col = mix(col, white, clamp(band * 0.45 + rib * 0.35, 0.0, 0.75));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  })
}

/** Live-tracking ascending aura sleeve: twin helical energy ribbons & slipstream streaks following the body up. */
export function createAscentHelixMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    },
    vertexShader: BASIC_VERT,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        float power = clamp(uIntensity, 0.0, 1.0);
        if (power <= 0.004) discard;
        float y = vUv.y;
        float theta = vUv.x * 6.2831853;

        // Twin counter-offset helical energy ribbons climbing around the legs/torso.
        float h1 = sin(theta * 2.0 - y * 8.5 + uTime * 15.0);
        float h2 = sin(theta * 2.0 - y * 8.5 + uTime * 15.0 + 3.14159);
        float ribbon1 = smoothstep(0.62, 0.96, h1);
        float ribbon2 = smoothstep(0.68, 0.98, h2) * 0.75;

        // Crisp vertical updraft slipstream lines rushing downward past the rising body.
        float slip = pow(pjNoise(vec2(vUv.x * 20.0, y * 5.0 + uTime * 11.0)), 3.0) * 0.85;

        float vMask = smoothstep(0.0, 0.16, y) * (1.0 - smoothstep(0.62, 1.0, y));
        float alpha = clamp((ribbon1 * 0.72 + ribbon2 * 0.6 + slip * 0.55) * vMask * power, 0.0, 0.92);
        if (alpha <= 0.004) discard;

        vec3 cyan = vec3(0.34, 0.92, 1.0);
        vec3 gold = vec3(1.0, 0.82, 0.36);
        vec3 core = vec3(1.0, 0.99, 0.96);
        vec3 col = mix(cyan, gold, clamp(ribbon2 * 1.1, 0.0, 1.0));
        col = mix(col, core, clamp(ribbon1 * 0.45 + (1.0 - y) * 0.25, 0.0, 1.0));

        gl_FragColor = vec4(col * 1.15, alpha);
      }
    `,
  })
}

/** Landing shockwave disk: crisp kinetic impact ring + ground flash + radiating dust wave. */
export function createLandingShockMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 0 },
      uStrength: { value: 1 },
    },
    vertexShader: BASIC_VERT,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uProgress;
      uniform float uStrength;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float angle = atan(p.y, p.x);
        float t = clamp(uProgress, 0.0, 1.0);
        float ease = 1.0 - pow(1.0 - t, 2.8);

        float warp = (pjNoise(vec2(angle * 3.5, r * 5.0 - t * 6.0)) - 0.5) * 0.06;
        float ringR = mix(0.14, 0.93, ease) + warp;
        float outerRing = exp(-pow((r - ringR) / mix(0.11, 0.03, t), 2.0));

        float innerR = mix(0.05, 0.64, pow(t, 0.7));
        float innerRing = exp(-pow((r - innerR) / 0.055, 2.0)) * 0.7;

        float flash = exp(-r * r * 12.0) * pow(1.0 - t, 3.2) * 0.95;
        float dustWave = pjNoise(vec2(angle * 5.0 + t * 2.0, r * 7.0 - t * 7.0))
          * smoothstep(0.1, 0.4, r) * (1.0 - smoothstep(ringR * 0.7, min(1.0, ringR + 0.12), r))
          * (1.0 - t) * 0.55;

        float fade = pow(1.0 - t, 1.25) * (1.0 - smoothstep(0.86, 1.0, r));
        float alpha = clamp((outerRing * 1.15 + innerRing * 0.85 + flash + dustWave * 0.7) * fade * clamp(uStrength, 0.75, 1.4), 0.0, 1.0);
        if (alpha <= 0.004) discard;

        vec3 gold = vec3(1.0, 0.76, 0.26);
        vec3 cyan = vec3(0.28, 0.90, 1.0);
        vec3 core = vec3(1.0, 0.98, 0.92);
        vec3 col = mix(gold, cyan, smoothstep(0.15, 0.85, outerRing));
        col = mix(col, core, clamp(flash + outerRing * (1.0 - t) * 0.5, 0.0, 0.85));

        gl_FragColor = vec4(col * 1.15, alpha);
      }
    `,
  })
}

/** Instanced diamond-streak spark material shared by take-off bursts, rising wake trails, and landing sparks. */
export function createSparkStreakMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aLife;
      attribute float aMix;
      varying vec2 vUv;
      varying float vLife;
      varying float vMix;
      void main() {
        vUv = uv;
        vLife = aLife;
        vMix = aMix;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vLife;
      varying float vMix;
      void main() {
        if (vLife <= 0.004) discard;
        vec2 p = vUv * 2.0 - 1.0;
        // Stretched luminous diamond core with soft glow skirt.
        float d = abs(p.x) * 1.35 + abs(p.y) * 0.95;
        float shape = smoothstep(1.0, 0.12, d);
        float hot = exp(-(p.x * p.x * 5.0 + p.y * p.y * 2.5));
        float alpha = clamp((shape * 0.85 + hot * 0.55) * vLife, 0.0, 1.0);
        if (alpha <= 0.004) discard;

        vec3 cyan = vec3(0.35, 0.94, 1.0);
        vec3 gold = vec3(1.0, 0.78, 0.30);
        vec3 white = vec3(1.0, 0.99, 0.96);
        vec3 col = mix(cyan, gold, clamp(vMix, 0.0, 1.0));
        col = mix(col, white, clamp(hot * 0.75, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.25, alpha);
      }
    `,
  })
}
