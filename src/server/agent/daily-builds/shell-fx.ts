// src/play/fx.ts for every daily game (D200): canvas juice, WebAudio sound and music, haptics.
// Generated code: no template literals inside, so String.raw stays safe.
export const FX = String.raw`import { isMuted } from "../game/sound";

const reduced = () => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

// ---------- Haptics ----------
/** A short buzz on phones that support it. Ignored elsewhere and when sound is muted. */
export function buzz(pattern: number | number[] = 12) {
  try { if (!isMuted() && "vibrate" in navigator) navigator.vibrate(pattern); } catch { /* not supported */ }
}

// ---------- Audio ----------
let ac: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (isMuted()) return null;
  try {
    if (!ac) {
      ac = new AudioContext();
      master = ac.createGain();
      master.gain.value = 0.55;
      const squeeze = ac.createDynamicsCompressor();
      master.connect(squeeze).connect(ac.destination);
      noiseBuffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ac.state === "suspended") void ac.resume();
    return ac;
  } catch {
    return null;
  }
}

type NoteOptions = { type?: OscillatorType; volume?: number; delay?: number; slide?: number; attack?: number; at?: number; cutoff?: number };

/** One synth note: frequency in Hz, length in seconds. */
export function note(freq: number, seconds = 0.12, o: NoteOptions = {}) {
  const ctx = audio();
  if (!ctx || !master) return;
  const start = (o.at ?? ctx.currentTime) + (o.delay ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = o.type ?? "triangle";
  osc.frequency.setValueAtTime(freq, start);
  if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), start + seconds);
  const peak = o.volume ?? 0.16;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + (o.attack ?? 0.008));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  let out: AudioNode = gain;
  if (o.cutoff) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = o.cutoff;
    gain.connect(filter);
    out = filter;
  }
  osc.connect(gain);
  out.connect(master);
  osc.start(start);
  osc.stop(start + seconds + 0.02);
}

/** A burst of filtered noise: hits, whooshes, snares and hats. */
export function noise(seconds = 0.1, o: { volume?: number; delay?: number; at?: number; freq?: number; band?: BiquadFilterType; sweep?: number } = {}) {
  const ctx = audio();
  if (!ctx || !master || !noiseBuffer) return;
  const start = (o.at ?? ctx.currentTime) + (o.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = o.band ?? "bandpass";
  filter.frequency.setValueAtTime(o.freq ?? 1800, start);
  if (o.sweep) filter.frequency.exponentialRampToValueAtTime(o.sweep, start + seconds);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(o.volume ?? 0.2, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  src.connect(filter).connect(gain).connect(master);
  src.start(start, Math.random() * 0.5);
  src.stop(start + seconds + 0.02);
}

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** Ready-made sounds. coin and pop take a step so a combo climbs in pitch. */
export const sound = {
  tap: () => note(660, 0.05, { type: "triangle", volume: 0.09 }),
  select: () => { note(520, 0.05, { volume: 0.08 }); note(780, 0.07, { delay: 0.04, volume: 0.07 }); },
  coin: (step = 0) => {
    const base = hz(76 + Math.min(step, 12));
    note(base, 0.07, { type: "square", volume: 0.07, cutoff: 4000 });
    note(base * 1.5, 0.14, { type: "square", volume: 0.06, delay: 0.06, cutoff: 4000 });
  },
  pop: (step = 0) => note(hz(72 + Math.min(step, 14)), 0.09, { type: "sine", volume: 0.18, slide: hz(84 + Math.min(step, 14)) }),
  hit: () => { noise(0.22, { volume: 0.35, freq: 900, sweep: 120, band: "lowpass" }); note(140, 0.25, { type: "sawtooth", volume: 0.12, slide: 45, cutoff: 900 }); },
  thud: () => { note(110, 0.16, { type: "sine", volume: 0.3, slide: 50 }); noise(0.06, { volume: 0.12, freq: 400, band: "lowpass" }); },
  whoosh: () => noise(0.25, { volume: 0.12, freq: 600, sweep: 3200 }),
  bounce: (step = 0) => note(hz(60 + step), 0.08, { type: "square", volume: 0.07, slide: hz(67 + step), cutoff: 2600 }),
  error: () => { note(220, 0.14, { type: "square", volume: 0.07, cutoff: 1400 }); note(165, 0.2, { type: "square", volume: 0.07, delay: 0.1, cutoff: 1400 }); },
  win: () => [72, 76, 79, 84, 88].forEach((m, i) => note(hz(m), 0.22, { type: "triangle", volume: 0.12, delay: i * 0.08 })),
  lose: () => [67, 63, 60, 55].forEach((m, i) => note(hz(m), 0.26, { type: "triangle", volume: 0.12, delay: i * 0.12 })),
  fanfare: () => {
    [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => note(hz(m), 0.3, { type: "square", volume: 0.06, delay: i * 0.07, cutoff: 3000 }));
    noise(0.6, { volume: 0.08, freq: 6000, band: "highpass", delay: 0.45 });
  },
};

// ---------- Music ----------
/**
 * A loop in 16th-note steps. Numbers are scale degrees (0 = root); null is a rest.
 * drums uses k (kick), s (snare), h (hat), "-" (rest), one character per step.
 */
export type Song = {
  bpm: number;
  root: number;
  scale: number[];
  bass: (number | null)[];
  lead: (number | null)[];
  drums?: string;
  bassWave?: OscillatorType;
  leadWave?: OscillatorType;
  volume?: number;
};

let song: Song | null = null;
let timer = 0;
let stepAt = 0;
let step = 0;

function pitch(s: Song, degree: number, octave: number) {
  const n = s.scale.length;
  const o = Math.floor(degree / n);
  const d = ((degree % n) + n) % n;
  return hz(s.root + 12 * (octave + o) + s.scale[d]);
}

function schedule() {
  const ctx = audio();
  if (!ctx || !song) return;
  const s = song;
  const length = 60 / s.bpm / 4;
  if (stepAt < ctx.currentTime) stepAt = ctx.currentTime + 0.05;
  const vol = s.volume ?? 1;
  while (stepAt < ctx.currentTime + 0.2) {
    const b = s.bass[step % s.bass.length];
    if (b !== null && b !== undefined) note(pitch(s, b, -1), length * 1.8, { type: s.bassWave ?? "triangle", volume: 0.09 * vol, at: stepAt, cutoff: 900 });
    const l = s.lead[step % s.lead.length];
    if (l !== null && l !== undefined) note(pitch(s, l, 1), length * 1.6, { type: s.leadWave ?? "square", volume: 0.035 * vol, at: stepAt, cutoff: 2600 });
    const d = s.drums?.[step % s.drums.length];
    if (d === "k") note(120, 0.12, { type: "sine", volume: 0.22 * vol, slide: 45, at: stepAt });
    if (d === "s") noise(0.1, { volume: 0.09 * vol, freq: 1800, at: stepAt });
    if (d === "h") noise(0.03, { volume: 0.04 * vol, freq: 8000, band: "highpass", at: stepAt });
    stepAt += length;
    step++;
  }
}

export const music = {
  play(next: Song) {
    song = next;
    if (isMuted() || timer) return;
    step = 0;
    stepAt = 0;
    schedule();
    timer = window.setInterval(schedule, 60);
  },
  stop() {
    window.clearInterval(timer);
    timer = 0;
  },
};

// ---------- Canvas juice ----------
type Shape = "dot" | "square" | "spark" | "confetti" | "ring";
type Particle = { x: number; y: number; vx: number; vy: number; life: number; total: number; size: number; color: string; shape: Shape; gravity: number; spin: number; angle: number };
type Floater = { text: string; x: number; y: number; life: number; total: number; color: string; size: number };

export type BurstOptions = { count?: number; color?: string; colors?: string[]; speed?: number; life?: number; size?: number; gravity?: number; shape?: Shape; spread?: number; angle?: number };

/** Particles, rings, floating text, screen shake and flashes for a canvas game. */
export class Fx {
  parts: Particle[] = [];
  texts: Floater[] = [];
  shakeTime = 0;
  shakeSize = 0;
  flashAlpha = 0;
  flashColor = "#ffffff";
  quiet = reduced();
  clock = 0;

  reset() {
    this.parts.length = 0;
    this.texts.length = 0;
    this.shakeTime = this.flashAlpha = 0;
    this.quiet = reduced();
  }

  burst(x: number, y: number, o: BurstOptions = {}) {
    const count = Math.round((o.count ?? 14) * (this.quiet ? 0.3 : 1));
    for (let i = 0; i < count && this.parts.length < 320; i++) {
      const a = (o.angle ?? 0) + (Math.random() - 0.5) * (o.spread ?? Math.PI * 2);
      const v = (o.speed ?? 140) * (0.35 + Math.random() * 0.75);
      const life = (o.life ?? 0.6) * (0.6 + Math.random() * 0.6);
      const colors = o.colors ?? [o.color ?? "#ffffff"];
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, total: life, size: (o.size ?? 3) * (0.6 + Math.random() * 0.8),
        color: colors[i % colors.length], shape: o.shape ?? "dot", gravity: o.gravity ?? 260, spin: (Math.random() - 0.5) * 14, angle: Math.random() * 6 });
    }
  }

  ring(x: number, y: number, color = "#ffffff", size = 40, life = 0.4) {
    this.parts.push({ x, y, vx: 0, vy: 0, life, total: life, size, color, shape: "ring", gravity: 0, spin: 0, angle: 0 });
  }

  pop(text: string, x: number, y: number, color = "#ffffff", size = 22) {
    if (this.texts.length > 12) this.texts.shift();
    this.texts.push({ text, x, y, life: 0.9, total: 0.9, color, size });
  }

  shake(size = 6, time = 0.25) {
    if (this.quiet) return;
    this.shakeSize = Math.max(this.shakeSize * (this.shakeTime > 0 ? 1 : 0), size);
    this.shakeTime = Math.max(this.shakeTime, time);
  }

  flash(color = "#ffffff", alpha = 0.35) {
    if (this.quiet) return;
    this.flashColor = color;
    this.flashAlpha = alpha;
  }

  update(dt: number) {
    this.clock += dt;
    this.shakeTime = Math.max(0, this.shakeTime - dt);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.4);
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      p.vx *= 1 - dt * 1.4;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      t.y -= dt * 42;
      if (t.life <= 0) this.texts.splice(i, 1);
    }
  }

  /** Call before drawing the world: applies the shake. */
  begin(ctx: CanvasRenderingContext2D) {
    ctx.save();
    if (this.shakeTime > 0) {
      const k = this.shakeSize * Math.min(1, this.shakeTime * 5);
      ctx.translate((Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k);
    }
  }

  /** Call after drawing the world: particles, floating text and the flash on top. */
  end(ctx: CanvasRenderingContext2D, width: number, height: number) {
    for (const p of this.parts) {
      const k = p.life / p.total;
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.shape === "ring") {
        ctx.lineWidth = 3 * k + 0.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.15 - k), 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === "spark") {
        ctx.lineWidth = p.size * 0.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05);
        ctx.stroke();
      } else if (p.shape === "square" || p.shape === "confetti") {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        const w = p.size * 2;
        ctx.fillRect(-w / 2, -w / (p.shape === "confetti" ? 4 : 2), w, p.shape === "confetti" ? w / 2 : w);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * k), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    for (const t of this.texts) {
      const age = 1 - t.life / t.total;
      const scale = age < 0.18 ? 0.6 + (age / 0.18) * 0.55 : 1.15 - Math.min(0.15, (age - 0.18) * 0.5);
      ctx.globalAlpha = Math.min(1, t.life * 3);
      ctx.font = "900 " + Math.round(t.size * scale) + "px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.lineJoin = "round";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "rgba(10,8,20,.75)";
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "start";
    ctx.restore();
    if (this.flashAlpha > 0) {
      ctx.globalAlpha = this.flashAlpha;
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }
}

// ---------- Drawing helpers ----------
export function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** A soft elliptical shadow under an object. */
export function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha = 0.3) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A radial glow (a lamp, a crystal, a light). */
export function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha = 0.5) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

/** Paint a static layer once into an offscreen canvas, then blit it every frame. */
export function layer(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(ratio, ratio);
  paint(ctx);
  return canvas;
}

export const easeOut = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
export const easeBack = (t: number) => { const c = 1.70158; const u = Math.min(1, Math.max(0, t)) - 1; return 1 + (c + 1) * u * u * u + c * u * u; };
`;
