/**
 * Year in Books background: one WebGL shader with three shapes it morphs
 * between (heat blobs, a glowing doorway, a rising plume). Each slide sets a
 * target; the live values ease toward it, so motion never stops or cuts.
 */

export const RAMPS = {
  // Top stops stay coloured, never near-white, so nothing glares.
  yellow: ["#0A0A07", "#22260A", "#5F6600", "#A8B300", "#D2DC4A"],
  amber: ["#0C0806", "#2A1105", "#7A3510", "#C07A26", "#E0A85A"],
  lime: ["#070A07", "#0D2418", "#285E20", "#8FA300", "#C4D24A"],
  teal: ["#06090B", "#0A1F24", "#14514A", "#7F9100", "#B9C64E"],
} as const;

/** w = [blobs, doorway, plume, intensity]; p = [centre x, centre y, doorway half-width, half-height]; tc = text colour. */
export type Bg = { ramp: keyof typeof RAMPS; w: [number, number, number, number]; p: [number, number, number, number]; tc: string };

export const BG: Record<string, Bg> = {
  doorway: { ramp: "amber", w: [0, 1, 0, 0.95], p: [0.5, 0.85, 0.2, 0.36], tc: "#CFDC00" },
  blobsYellow: { ramp: "yellow", w: [1, 0, 0, 0.95], p: [0.22, 0.78, 0.2, 0.3], tc: "#CFDC00" },
  plumeLime: { ramp: "lime", w: [0, 0, 1, 1], p: [0.5, 0.5, 0.2, 0.3], tc: "#E9F27A" },
  mistTeal: { ramp: "teal", w: [0.6, 0, 0.35, 0.45], p: [0.12, 0.9, 0.2, 0.3], tc: "#CFDC00" },
  blobsAmber: { ramp: "amber", w: [0.9, 0, 0, 0.8], p: [0.26, 0.95, 0.2, 0.3], tc: "#F6E27A" },
  ringTeal: { ramp: "teal", w: [0, 0.9, 0, 0.9], p: [0.27, 0.5, 0.3, 0.3], tc: "#CFDC00" },
  blobsLime: { ramp: "lime", w: [1, 0, 0.2, 0.9], p: [0.1, 0.35, 0.2, 0.3], tc: "#CFDC00" },
  blobsTeal: { ramp: "teal", w: [1, 0, 0.2, 0.75], p: [0.22, 0.3, 0.2, 0.3], tc: "#CFDC00" },
  plumeAmber: { ramp: "amber", w: [0, 0, 1, 0.95], p: [0.5, 0.5, 0.2, 0.3], tc: "#F6E27A" },
  ringAmber: { ramp: "amber", w: [0, 0.9, 0, 0.9], p: [0.27, 0.5, 0.3, 0.3], tc: "#F6E27A" },
  highYellow: { ramp: "yellow", w: [0.9, 0, 0, 0.85], p: [0.27, 0.98, 0.2, 0.3], tc: "#CFDC00" },
  mixTeal: { ramp: "teal", w: [0.7, 0, 0.5, 0.95], p: [0.27, 0.2, 0.2, 0.3], tc: "#CFDC00" },
  share: { ramp: "yellow", w: [0.5, 0, 0.3, 0.6], p: [0.85, 0.85, 0.2, 0.3], tc: "#CFDC00" },
};
export type BgKey = keyof typeof BG;

const FRAG = `
precision highp float;
uniform vec2 R; uniform float T;
uniform vec4 W; uniform vec4 P; uniform float F; uniform float Q;
uniform vec3 C0, C1, C2, C3, C4;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++){ v += a*noise(p); p = p*2.03 + vec2(1.7, 9.2); a *= .5; } return v; }
vec3 ramp(float v){ v = clamp(v, 0., 1.);
  vec3 c = mix(C0, C1, smoothstep(.0, .26, v)); c = mix(c, C2, smoothstep(.2, .48, v));
  c = mix(c, C3, smoothstep(.42, .72, v)); c = mix(c, C4, smoothstep(.7, 1., v)); return c; }
void main(){
  vec2 uv = gl_FragCoord.xy / R; float asp = R.x / R.y;
  vec2 p = (uv - .5) * vec2(asp, 1.);
  float t = T * .12;
  vec2 q = vec2(fbm(p*1.4 + vec2(t, -t*.7)), fbm(p*1.4 + vec2(-t*.8, t) + 5.2));
  vec2 w = p + .42*(q - .5);
  vec2 c0 = (P.xy - .5) * vec2(asp, 1.);
  float b = 0.;
  for (int i = 0; i < 5; i++){ float fi = float(i);
    vec2 c = c0 + vec2(sin(t*2.1*(1.+fi*.27) + fi*2.4)*asp*.32, cos(t*1.7*(1.+fi*.19) + fi*1.3)*.3);
    vec2 d = (w - c) * vec2(1., 1.5 + .3*sin(fi));
    b += exp(-dot(d, d) * (5. + fi*3.)) * (1. - fi*.13); }
  vec2 hs = P.zw; float r = min(hs.x, hs.y);
  vec2 pw = p - c0 + .08*(q - .5);
  vec2 dq = abs(pw) - (hs - r);
  float sd = length(max(dq, 0.)) + min(max(dq.x, dq.y), 0.) - r;
  float outside = smoothstep(-.004, .012, sd);
  float field = fbm(w*2.6 + vec2(t*1.6, -t));
  float ring = outside * (exp(-sd * 24.) * .92 + smoothstep(.07, .24, sd) * smoothstep(.75, .3, sd) * (.15 + .85*field) * .95);
  ring += exp(-abs(sd) * 90.) * .55;
  float y = mix(w.y + .5, .5 - w.y, F);
  float pl = smoothstep(.5, 0., y + .14*sin(w.x*2.6 + t*3.) + .2*(fbm(w*2.2 + vec2(t*1.5, 0.)) - .5));
  pl *= .45 + .9*fbm(vec2(w.x*2.2 - t*1.4, w.y*5.5 + t*.6));
  float f = (W.x*b + W.y*ring + W.z*pl) * W.w;
  f += .035*sin(f*26.);
  float g = f * .82;
  g = mix(g, (floor(g * 9.) + .5) / 9., Q);   // Q > 0: stepped bands, like a thermal camera
  vec3 col = ramp(g);
  col *= .86 - .5*length(uv - .5);
  gl_FragColor = vec4(col, 1.);
}`;
const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

const hex = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);

type State = { w: number[]; p: number[]; f: number; c: number[][] };

/** Starts the field on a canvas. Returns a setter for the target and a stop function.
 *  fit "window" fills the screen (the story); "element" follows the canvas's own CSS box (the Home banner).
 *  bands: 0 smooth (the story), 1 fully stepped into thermal-camera colour bands.
 *  res: drawing resolution as a share of CSS pixels (the story's blur hides a low one; a small banner needs more). */
export function startHeatField(canvas: HTMLCanvasElement, reduce: boolean, fit: "window" | "element" = "window", res = 0.45, bands = 0) {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false });
  if (!gl) return null;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "a");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U: Record<string, WebGLUniformLocation | null> = {};
  for (const n of ["R", "T", "W", "P", "F", "Q", "C0", "C1", "C2", "C3", "C4"]) U[n] = gl.getUniformLocation(prog, n);

  let cur: State | null = null, tgt: State | null = null, raf = 0, paused = false;
  const box = () => fit === "window"
    ? { w: innerWidth, h: innerHeight }
    : { w: canvas.clientWidth || 1, h: canvas.clientHeight || 1 };
  let T = Math.random() * 100, last = performance.now();

  const resize = () => {
    // Soft and cheap: the CSS blur hides the low resolution.
    const s = res * Math.min(devicePixelRatio || 1, 2);
    const { w, h } = box();
    canvas.width = Math.max(1, Math.round(w * s));
    canvas.height = Math.max(1, Math.round(h * s));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  addEventListener("resize", resize);
  const ro = fit === "element" ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);

  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    T += dt * (reduce ? 0.15 : 1);
    if (cur && tgt) {
      const k = 1 - Math.exp(-dt * 1.8);
      for (let i = 0; i < 4; i++) { cur.w[i] += (tgt.w[i] - cur.w[i]) * k; cur.p[i] += (tgt.p[i] - cur.p[i]) * k; }
      cur.f += (tgt.f - cur.f) * k;
      cur.c.forEach((c, j) => { for (let i = 0; i < 3; i++) c[i] += (tgt!.c[j][i] - c[i]) * k; });
      gl.uniform2f(U.R, canvas.width, canvas.height);
      gl.uniform1f(U.T, T);
      gl.uniform1f(U.F, cur.f);
      gl.uniform1f(U.Q, bands);
      gl.uniform4fv(U.W, cur.w);
      gl.uniform4fv(U.P, cur.p);
      cur.c.forEach((c, j) => gl.uniform3fv(U["C" + j], c));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (!paused) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    /** split: the slide puts words on one side, so the glow goes to the other (left on desktop, top on phones). */
    set(bg: Bg, split: boolean) {
      const { w: bw, h: bh } = box();
      const p = [...bg.p], asp = bw / bh;
      const wide = bw >= 900 && asp >= 1.25;
      let f = 0;
      if (split && !wide) { p[0] = 0.5; p[1] = Math.max(p[1], 0.74); f = 1; }
      p[2] = Math.min(p[2], asp * 0.4);
      const w = [...bg.w];
      w[3] *= 0.8;
      tgt = { w, p, f, c: RAMPS[bg.ramp].map(hex) };
      if (!cur) cur = { w: [...w], p: [...p], f, c: tgt.c.map((c) => [...c]) };
    },
    /** Stop drawing while off screen, so a banner below the fold costs nothing. */
    pause(on: boolean) {
      if (on === paused) return;
      paused = on;
      cancelAnimationFrame(raf);
      if (!on) { last = performance.now(); raf = requestAnimationFrame(frame); }
    },
    stop() {
      paused = true;
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      ro?.disconnect();
    },
  };
}

/**
 * One still frame of the field, for share images. Drawn at a reduced size
 * (the caller scales it up with a soft blur, as the story does) and returned
 * as a canvas to draw from. null when WebGL isn't available.
 */
export function renderHeatStill(width: number, height: number, bg: Bg, opts: { bands?: number; t?: number } = {}): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "a");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.viewport(0, 0, width, height);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  const asp = width / height;
  const p = [...bg.p];
  p[2] = Math.min(p[2], asp * 0.4);
  const w = [...bg.w];
  w[3] *= 0.8;
  gl.uniform2f(u("R"), width, height);
  gl.uniform1f(u("T"), opts.t ?? Math.random() * 100);
  gl.uniform1f(u("F"), 0);
  gl.uniform1f(u("Q"), opts.bands ?? 0);
  gl.uniform4fv(u("W"), w);
  gl.uniform4fv(u("P"), p);
  RAMPS[bg.ramp].map(hex).forEach((c, j) => gl.uniform3fv(u("C" + j), c));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return canvas;
}
