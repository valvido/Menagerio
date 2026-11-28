// Arbio Helios: shared offscreen WebGL2 renderer for every <Orb /> on screen.
// One WebGL2 context serves all mounted orbs (avoiding browser context limits),
// blitting each orb's crisp transparent frame onto its 2D canvas in a single rAF loop.

export type HeliosState = 'idle' | 'listen' | 'think' | 'speak'

export type HeliosConfig = {
  state: HeliosState
  dark: boolean
  /** Optional 0..1 live audio energy getter (mic RMS or TTS output). */
  level?: () => number
  /** Target pointer offset in [-1, 1] for subtle 3D parallax on large orbs. */
  pointerX: number
  pointerY: number
}

const VERT_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

// Arbio Helios: tuned between Helios Eclipse and Helios Ultra, with true alpha
// transparency so the corona blooms seamlessly onto any Arbio light/dark surface.
const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2  uRes;
uniform float uTime;
uniform float uEnergy;
uniform float uIdle;
uniform float uListen;
uniform float uThink;
uniform float uSpeak;
uniform float uDark;
uniform float uSpin;
uniform vec2  uMouse;

const vec3 LIME      = vec3(0.8667, 0.9490, 0.6000); // #ddf299 Arbio brand
const vec3 LIME_HOT  = vec3(0.96,   0.99,   0.86);
const vec3 LIME_DEEP = vec3(0.56,   0.75,   0.24);
const vec3 COOL_MIST = vec3(0.80,   0.86,   0.88);

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}
vec3 rotY(vec3 p, float a) { p.xz = rot2(a) * p.xz; return p; }
vec3 rotX(vec3 p, float a) { p.yz = rot2(a) * p.yz; return p; }

vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g  = step(x0.yzx, x0.xyz);
  vec3 l  = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod(i, 289.0);
  vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}

vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 p = vUv;
  p.x *= uRes.x / max(uRes.y, 1.0);
  float r = length(p);
  float px = 2.2 / min(uRes.x, uRes.y);
  float edgeFade = smoothstep(0.99, 0.72, r);
  float ang = atan(p.y, p.x);

  // Sphere occupies ~55% of the oversized canvas so the corona blooms without clipping.
  float R0 = 0.54
    + uIdle   * 0.006 * sin(uTime * 1.25)
    + uListen * (0.010 + uEnergy * 0.024)
    - uThink  * 0.008
    + uSpeak  * (0.016 + uEnergy * 0.036);

  // Think: subtle ~5% extruded orbital eclipse bulge gliding around the rim.
  float thinkAng = uTime * 2.25;
  float da = atan(sin(ang - thinkAng), cos(ang - thinkAng));
  float bulgeProfile = pow(smoothstep(1.38, 0.0, abs(da)), 2.1);
  float R = R0 * (1.0 + 0.052 * bulgeProfile * uThink);

  float distOut = max(0.0, r - R);

  // Outward sunlit solar corona rays.
  float ca = ang - uSpin * 0.24;
  vec3 rc1 = vec3(cos(ca) * 1.55, sin(ca) * 1.55, distOut * 1.55 - uTime * (0.30 + uSpeak * 0.68 + uListen * 0.34));
  vec3 rc2 = vec3(cos(ca * 2.0 + 0.6) * 1.25, sin(ca * 2.0 + 0.6) * 1.25, distOut * 2.1 - uTime * (0.48 + uSpeak * 0.85));
  float s1 = 0.5 + 0.5 * snoise(rc1);
  float s2 = 0.5 + 0.5 * snoise(rc2);
  float rayPattern = pow(s1 * 0.64 + s2 * 0.36, 1.38);
  float solarRays = 0.45 + 0.88 * rayPattern;

  float spread = 0.135
    + uSpeak  * (0.100 + uEnergy * 0.090)
    + uListen * (0.050 + uEnergy * 0.058)
    + uThink  * (0.045 + 0.055 * bulgeProfile);
  float corona = exp(-distOut / spread) * solarRays * edgeFade;

  // Photosphere rim.
  float photosphere = exp(-pow(distOut / (0.017 + uSpeak * 0.017 + uListen * 0.012 + uThink * 0.012 * bulgeProfile), 1.35)) * edgeFade;

  // Listen: hairline acoustic corona waves.
  float sonar = 0.0;
  if (uListen > 0.01) {
    float w1 = fract(uTime * 0.54);
    float w2 = fract(uTime * 0.54 + 0.5);
    float c1 = exp(-pow((distOut - w1 * 0.29) * 80.0, 2.0)) * pow(1.0 - w1, 1.5);
    float c2 = exp(-pow((distOut - w2 * 0.29) * 80.0, 2.0)) * pow(1.0 - w2, 1.5);
    sonar = (c1 + c2) * (0.32 + uEnergy * 0.68) * uListen * edgeFade;
  }

  // Think: sculpted luminous eclipse crescent hugging the +5% bulge.
  float thinkCrescent = 0.0;
  if (uThink > 0.01) {
    float arc = pow(smoothstep(1.75, 0.0, abs(da)), 1.65);
    float tight = exp(-pow((r - (R + 0.008)) * 62.0, 2.0));
    float aura  = exp(-pow((r - (R + 0.014)) * 15.0, 2.0)) * 0.48;
    thinkCrescent = (tight * 1.55 + aura) * arc * uThink * edgeFade;
  }

  // Compute outer atmosphere in straight RGBA, adapting optically for Night vs Day.
  vec3 coronaHue = mix(vec3(0.95, 0.97, 0.93), LIME, 0.44 + uSpeak * 0.34 + uListen * 0.28 + uThink * 0.42);
  vec3 darkGlow = coronaHue * corona * (0.24 + uSpeak * (0.42 + uEnergy * 0.44) + uListen * (0.18 + uEnergy * 0.26) + uThink * (0.15 + 0.22 * bulgeProfile))
                + mix(vec3(1.0), LIME, 0.42) * photosphere * (0.60 + uListen * (0.34 + uEnergy * 0.48) + uSpeak * (0.50 + uEnergy * 0.42) + uThink * 0.35 * bulgeProfile)
                + mix(vec3(1.0), LIME, 0.62) * sonar * 0.72
                + mix(vec3(1.0), LIME, 0.56) * thinkCrescent;
  float darkOuterA = clamp(max(darkGlow.r, max(darkGlow.g, darkGlow.b)), 0.0, 1.0);
  vec3 darkOuterRgb = darkOuterA > 0.0001 ? clamp(darkGlow / max(darkOuterA, 0.0001), 0.0, 1.0) : vec3(0.0);

  // Day outer halo: soft sunlit chartreuse corona + crisp chartreuse accents that read on #ffffff / #f3f3f3.
  float dayAuraA = clamp((corona * 0.62 + photosphere * 0.65) * (0.62 + uSpeak * 0.48 + uListen * 0.34 + uThink * 0.32 * bulgeProfile), 0.0, 0.82);
  float dayAccentA = clamp(sonar * 0.62 + thinkCrescent * 0.80, 0.0, 0.88);
  float dayOuterA = clamp(max(dayAuraA, dayAccentA), 0.0, 0.92);
  vec3 dayOuterRgb = mix(vec3(0.76, 0.90, 0.40), LIME_DEEP, clamp(dayAccentA / max(dayOuterA, 0.001), 0.0, 1.0));

  vec3 outerRgb = mix(dayOuterRgb, darkOuterRgb, uDark);
  float outerA  = mix(dayOuterA, darkOuterA, uDark);

  // Inside the rotating 3D obsidian sun — crisp-yet-silky solar warps & ripples.
  vec3 sphereRgb = vec3(0.0);
  float mask = smoothstep(R + px, R - px, r);
  if (mask > 0.001) {
    vec2 sp = p / R;
    float rr = dot(sp, sp);
    float z = sqrt(max(0.0, 1.0 - rr));
    vec3 N = vec3(sp, z);

    vec3 sCol = vec3(0.020, 0.022, 0.024);
    float flowT = uTime * (0.20 + uSpeak * 0.48 + uThink * 0.58 + uListen * 0.24);
    vec3 volLight = vec3(0.0);

    for (int k = 0; k < 2; k++) {
      float fk = float(k);
      float sc = 1.0 - fk * 0.15;
      vec2 ssp = sp * sc;
      float sz = sqrt(max(0.01, 1.0 - dot(ssp, ssp)));
      vec3 q = rotX(rotY(vec3(ssp, sz), uSpin * (0.86 + fk * 0.32) + fk * 1.15 + uMouse.x * 0.28), 0.34 + fk * 0.16 - uMouse.y * 0.24);

      float n1 = snoise(q * (0.96 + fk * 0.30) + vec3(flowT * (1.0 + fk * 0.22), fk * 2.0, -flowT * 0.42));
      float n2 = snoise(q * (1.58 + fk * 0.35) + vec3(-flowT * 0.35, 3.1, flowT * 0.48) + n1 * 0.42);

      float wave = sin(q.y * (2.35 + fk * 0.55) + n1 * (0.64 + uSpeak * 0.36) + n2 * 0.26);
      float softRipple = exp(-pow(wave * (2.15 + fk * 0.35), 2.0));
      float crispCrest = exp(-pow(wave * 4.9, 2.0));

      vec3 layerCol = k == 0 ? vec3(0.95, 0.97, 0.95) : mix(LIME, COOL_MIST, 0.28);
      volLight += layerCol * (softRipple * 0.42 + crispCrest * 0.46) * (1.0 - fk * 0.24);
    }

    float coreMask = mix(
      smoothstep(0.06, 0.92, 1.0 - z * 0.72),
      smoothstep(0.02, 0.90, 1.0 - z * 0.46),
      uSpeak * (0.65 + uEnergy * 0.35)
    );
    sCol += volLight * coreMask * (0.38 + uListen * (0.24 + uEnergy * 0.34) + uThink * 0.34 + uSpeak * (0.56 + uEnergy * 0.48));

    if (uSpeak > 0.01) {
      float warmArc = exp(-pow((z - 0.46) * 4.0, 2.0)) * (0.58 + 0.42 * sin(ang * 2.0 - uTime * 2.2));
      sCol += mix(LIME_HOT, LIME, 0.55) * warmArc * (0.18 + uEnergy * 0.30) * uSpeak;
    }

    float fresnel = pow(1.0 - z, 2.45);
    float razor   = pow(1.0 - z, 5.3);
    vec3 limbCol  = mix(vec3(0.98, 0.99, 0.98), LIME, 0.44 + uListen * 0.32 + uThink * 0.42 + uSpeak * 0.34);
    sCol += limbCol * fresnel * (0.88 + uListen * (0.48 + uEnergy * 0.55) + uSpeak * (0.64 + uEnergy * 0.50) + uThink * (0.62 + 0.45 * bulgeProfile));
    sCol += vec3(1.0) * razor * (0.74 + uSpeak * 0.38 + uListen * 0.38 + uThink * 0.35 * bulgeProfile);

    if (uThink > 0.01) {
      sCol += LIME_HOT * bulgeProfile * pow(1.0 - z, 1.55) * 1.15 * uThink;
    }

    float hemi = smoothstep(-0.65, 0.85, dot(N, normalize(vec3(-0.40 + uMouse.x * 0.25, 0.54 - uMouse.y * 0.20, 0.74))));
    sCol *= (0.78 + 0.28 * hemi);

    if (uDark < 0.5) {
      sCol *= mix(1.0, 0.72, smoothstep(0.90, 1.0, length(sp)) * (1.0 - uThink * 0.45));
    }

    sphereRgb = aces(sCol * 1.07);
  }

  // Premultiplied alpha output: sphere is opaque (alpha=1), corona fades cleanly to 0.
  vec3 finalRgb = mix(outerRgb * outerA, sphereRgb, mask);
  float finalA  = mix(outerA, 1.0, mask);
  fragColor = vec4(clamp(finalRgb, 0.0, 1.0), clamp(finalA, 0.0, 1.0));
}
`

type Uniforms = Record<'uRes' | 'uTime' | 'uEnergy' | 'uIdle' | 'uListen' | 'uThink' | 'uSpeak' | 'uDark' | 'uSpin' | 'uMouse', WebGLUniformLocation | null>

type Engine = {
  offscreen: HTMLCanvasElement
  gl: WebGL2RenderingContext
  prog: WebGLProgram
  vao: WebGLVertexArrayObject
  u: Uniforms
}

type Instance = {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  config: () => HeliosConfig
  wgt: Record<HeliosState, number>
  darkLerp: number
  spin: number
  energy: number
  mx: number
  my: number
  phase: number
  drawn: boolean
  onReady?: () => void
}

let engine: Engine | null | 'unsupported' = null
const instances = new Set<Instance>()
let rafId: number | null = null
let lastFrame = 0
let startTime = 0
let nextPhase = 0
let visibilityHooked = false

const prefersReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function buildEngine(): Engine | null {
  if (engine === 'unsupported') return null
  if (engine) return engine
  if (typeof document === 'undefined' || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) {
    engine = 'unsupported'
    return null
  }
  const offscreen = document.createElement('canvas')
  let gl: WebGL2RenderingContext | null = null
  try {
    gl = offscreen.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'high-performance' })
  } catch {
    gl = null
  }
  if (!gl) {
    engine = 'unsupported'
    return null
  }

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)
    if (!s) return null
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      gl.deleteShader(s)
      return null
    }
    return s
  }

  const vs = compile(gl.VERTEX_SHADER, VERT_SRC)
  const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC)
  if (!vs || !fs) {
    engine = 'unsupported'
    return null
  }

  const prog = gl.createProgram()
  if (!prog) {
    engine = 'unsupported'
    return null
  }
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog)
    engine = 'unsupported'
    return null
  }

  const buf = gl.createBuffer()
  const vao = gl.createVertexArray()
  if (!buf || !vao) {
    engine = 'unsupported'
    return null
  }
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'aPos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

  const u: Uniforms = {
    uRes: gl.getUniformLocation(prog, 'uRes'),
    uTime: gl.getUniformLocation(prog, 'uTime'),
    uEnergy: gl.getUniformLocation(prog, 'uEnergy'),
    uIdle: gl.getUniformLocation(prog, 'uIdle'),
    uListen: gl.getUniformLocation(prog, 'uListen'),
    uThink: gl.getUniformLocation(prog, 'uThink'),
    uSpeak: gl.getUniformLocation(prog, 'uSpeak'),
    uDark: gl.getUniformLocation(prog, 'uDark'),
    uSpin: gl.getUniformLocation(prog, 'uSpin'),
    uMouse: gl.getUniformLocation(prog, 'uMouse'),
  }

  offscreen.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    engine = null
  })

  engine = { offscreen, gl, prog, vao, u }
  return engine
}

function ambientEnergy(t: number, phase: number, state: HeliosState): number {
  if (state === 'idle' || state === 'think') return 0.25
  const phrase = 0.45 + 0.55 * Math.sin(t * 1.45 + phase)
  const syl = Math.pow(0.5 + 0.5 * Math.sin(t * 5.6 + Math.sin(t * 1.9 + phase) * 1.3), 1.3)
  return state === 'speak' ? 0.30 + 0.56 * phrase * syl : 0.22 + 0.36 * phrase * syl
}

function renderInstance(eng: Engine, inst: Instance, t: number, dt: number, snap: boolean) {
  const rect = inst.canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.min(512, Math.max(48, Math.round(rect.width * dpr)))
  const h = Math.min(512, Math.max(48, Math.round(rect.height * dpr)))
  if (inst.canvas.width !== w || inst.canvas.height !== h) {
    inst.canvas.width = w
    inst.canvas.height = h
  }
  if (eng.offscreen.width !== w || eng.offscreen.height !== h) {
    eng.offscreen.width = w
    eng.offscreen.height = h
  }

  const cfg = inst.config()
  const rate = snap ? 1 : 0.09
  const states: HeliosState[] = ['idle', 'listen', 'think', 'speak']
  for (const s of states) {
    const target = s === cfg.state ? 1 : 0
    inst.wgt[s] += (target - inst.wgt[s]) * rate
  }
  const darkTarget = cfg.dark ? 1 : 0
  inst.darkLerp += (darkTarget - inst.darkLerp) * (snap ? 1 : 0.16)

  const liveLevel = cfg.level?.()
  const targetEnergy =
    typeof liveLevel === 'number' && Number.isFinite(liveLevel)
      ? Math.max(0.08, Math.min(1, liveLevel))
      : ambientEnergy(t, inst.phase, cfg.state)
  inst.energy += (targetEnergy - inst.energy) * (snap ? 1 : 0.18)

  inst.mx += (cfg.pointerX - inst.mx) * (snap ? 1 : 0.09)
  inst.my += (cfg.pointerY - inst.my) * (snap ? 1 : 0.09)

  const spinRate = 0.22 * inst.wgt.idle + 0.48 * inst.wgt.listen + 1.50 * inst.wgt.think + 0.70 * inst.wgt.speak
  inst.spin += dt * spinRate

  const { gl, prog, vao, u } = eng
  gl.viewport(0, 0, w, h)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.useProgram(prog)
  gl.bindVertexArray(vao)

  gl.uniform2f(u.uRes, w, h)
  gl.uniform1f(u.uTime, t + inst.phase)
  gl.uniform1f(u.uEnergy, inst.energy)
  gl.uniform1f(u.uIdle, inst.wgt.idle)
  gl.uniform1f(u.uListen, inst.wgt.listen)
  gl.uniform1f(u.uThink, inst.wgt.think)
  gl.uniform1f(u.uSpeak, inst.wgt.speak)
  gl.uniform1f(u.uDark, inst.darkLerp)
  gl.uniform1f(u.uSpin, inst.spin)
  gl.uniform2f(u.uMouse, inst.mx, inst.my)

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

  inst.ctx.clearRect(0, 0, w, h)
  inst.ctx.drawImage(eng.offscreen, 0, 0, w, h)
  if (!inst.drawn) {
    inst.drawn = true
    inst.onReady?.()
  }
}

function step(now: number) {
  rafId = null
  if (instances.size === 0 || (typeof document !== 'undefined' && document.hidden)) return
  const eng = buildEngine()
  if (!eng) return

  if (startTime === 0) startTime = now
  const dt = lastFrame === 0 ? 0.016 : Math.min((now - lastFrame) / 1000, 0.05)
  lastFrame = now
  const t = (now - startTime) / 1000

  const reduced = prefersReducedMotion()
  for (const inst of instances) {
    renderInstance(eng, inst, reduced ? 2.4 : t, reduced ? 0 : dt, reduced)
  }

  if (!reduced) {
    rafId = requestAnimationFrame(step)
  }
}

function schedule() {
  if (rafId !== null || instances.size === 0) return
  if (typeof document !== 'undefined' && document.hidden) return
  lastFrame = performance.now()
  rafId = requestAnimationFrame(step)
}

function ensureVisibilityHook() {
  if (visibilityHooked || typeof document === 'undefined') return
  visibilityHooked = true
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && instances.size > 0) schedule()
  })
}

/**
 * Attaches a canvas to the shared Arbio Helios WebGL2 loop.
 * Returns null if WebGL2 or 2D canvas is unavailable (e.g. jsdom tests), so <Orb />
 * keeps its pure CSS fallback cleanly.
 */
export function registerHeliosOrb(
  canvas: HTMLCanvasElement,
  config: () => HeliosConfig,
  onReady?: () => void,
): { refresh(): void; dispose(): void } | null {
  const eng = buildEngine()
  if (!eng) return null
  let ctx: CanvasRenderingContext2D | null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    ctx = null
  }
  if (!ctx) return null

  const initial = config()
  const inst: Instance = {
    canvas,
    ctx,
    config,
    wgt: {
      idle: initial.state === 'idle' ? 1 : 0,
      listen: initial.state === 'listen' ? 1 : 0,
      think: initial.state === 'think' ? 1 : 0,
      speak: initial.state === 'speak' ? 1 : 0,
    },
    darkLerp: initial.dark ? 1 : 0,
    spin: 0,
    energy: 0.25,
    mx: 0,
    my: 0,
    phase: (nextPhase++ * 1.37) % 12,
    drawn: false,
    onReady,
  }

  ensureVisibilityHook()
  instances.add(inst)
  schedule()

  return {
    refresh() {
      if (prefersReducedMotion()) schedule()
    },
    dispose() {
      instances.delete(inst)
      if (instances.size === 0 && rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    },
  }
}
