// ── Lightweight confetti burst ──────────────────────────────────────
// Zero-dependency canvas confetti so we don't need to add/verify an
// npm package. Fires a small, tasteful burst anchored at a screen
// point (e.g. the checkbox the user just tapped) and cleans itself up.

interface ConfettiOrigin {
  x: number;
  y: number;
}

const CONFETTI_COLORS = ['#f97316', '#22c55e', '#3b82f6', '#eab308', '#ec4899', '#8b5cf6'];

/** Four seconds of confetti fountains and firework sparks on one bounded canvas. */
export function fireDayCelebration(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  if (document.documentElement.classList.contains('reduce-motion')
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return () => {};
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:12000';
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const width = window.innerWidth;
  const height = window.innerHeight;
  const lowResource = document.documentElement.classList.contains('performance-mode');
  const scale = Math.min(window.devicePixelRatio || 1, lowResource ? 1 : 1.5);
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);
  document.body.appendChild(canvas);
  const particles: Array<{ x: number; y: number; vx: number; vy: number; born: number; spark: boolean; color: string; rotation: number }> = [];
  const startedAt = performance.now();
  let previousAt = startedAt;
  let nextBurst = 0;
  let frame = 0;
  let stopped = false;
  const cleanup = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    canvas.remove();
  };
  const timeout = window.setTimeout(cleanup, 4200);
  const draw = (now: number) => {
    if (stopped) return;
    const elapsed = now - startedAt;
    if (elapsed >= 4000) { cleanup(); return; }
    const delta = Math.min(2, (now - previousAt) / 16.67);
    previousAt = now;
    if (elapsed >= nextBurst && elapsed < 2900) {
      const spark = nextBurst % 960 !== 0;
      const x = spark ? width * (.2 + Math.random() * .6) : nextBurst % 1920 === 0 ? width * .12 : width * .88;
      const y = spark ? height * (.18 + Math.random() * .3) : height * .85;
      for (let i = 0; i < (lowResource ? 26 : 44); i++) {
        const angle = spark ? Math.random() * Math.PI * 2 : -Math.PI * (.2 + Math.random() * .6);
        const speed = spark ? 2 + Math.random() * 3 : 7 + Math.random() * 6;
        particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          born: elapsed, spark, color: CONFETTI_COLORS[i % CONFETTI_COLORS.length], rotation: Math.random() * Math.PI });
      }
      nextBurst += 480;
    }
    ctx.clearRect(0, 0, width, height);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      const life = (elapsed - p.born) / 1100;
      if (life >= 1) { particles.splice(i, 1); continue; }
      p.x += p.vx * delta;
      p.y += p.vy * delta;
      p.vy += (p.spark ? .045 : .12) * delta;
      p.rotation += .08 * delta;
      ctx.globalAlpha = Math.min(1, (1 - life) * 2, (4000 - elapsed) / 500);
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      if (p.spark) ctx.fillRect(-1, -1, 3, 3);
      else ctx.fillRect(-3, -1.5, 7, 3);
      ctx.restore();
    }
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return cleanup;
}

// Task celebrations share one bounded renderer. Repeated clicks reuse both the
// canvas backing store and particle objects; no animation work runs while idle.
export function prefersReducedMotion(): boolean {
  return typeof document === 'undefined' || document.documentElement.classList.contains('reduce-motion')
    || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

const MAX_PARTICLES = 32;
const pool = Array.from({ length: MAX_PARTICLES }, () => ({
  x: 0, y: 0, vx: 0, vy: 0, age: 2, rotation: 0, spin: 0, color: '', size: 0,
}));
let canvas: HTMLCanvasElement | null = null;
let context: CanvasRenderingContext2D | null = null;
let frame: number | null = null;
let previousAt = 0;
let cursor = 0;
let width = 0;
let height = 0;
let scale = 0;
let audioContext: AudioContext | null = null;

function resizeCanvas() {
  if (!canvas || !context) return;
  const dpr = Math.min(window.devicePixelRatio || 1,
    document.documentElement.classList.contains('performance-mode') ? 1 : 1.5);
  if (width === window.innerWidth && height === window.innerHeight && scale === dpr) return;
  width = window.innerWidth; height = window.innerHeight; scale = dpr;
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  context.setTransform(scale, 0, 0, scale, 0, 0);
}

function stopParticles() {
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
  for (const p of pool) p.age = 2;
  context?.clearRect(0, 0, width, height);
}

function drawParticles(now: number) {
  if (!context || document.hidden || prefersReducedMotion()) { stopParticles(); return; }
  resizeCanvas();
  const dt = Math.min((now - previousAt) / 1000, .04);
  previousAt = now;
  context.clearRect(0, 0, width, height);
  let active = false;
  for (const p of pool) {
    if (p.age >= 1) continue;
    p.age += dt;
    if (p.age >= 1) continue;
    active = true;
    p.vx *= Math.exp(-1.8 * dt); p.vy += 380 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rotation += p.spin * dt;
    context.globalAlpha = Math.min(1, (1 - p.age) * 3);
    context.fillStyle = p.color;
    context.save(); context.translate(p.x, p.y); context.rotate(p.rotation);
    context.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    context.restore();
  }
  context.globalAlpha = 1;
  frame = active ? requestAnimationFrame(drawParticles) : null;
}

export function fireConfettiBurst(origin: ConfettiOrigin, particleCount = 30): void {
  if (typeof window === 'undefined' || prefersReducedMotion() || document.hidden) return;
  if (!canvas) {
    const overlay = document.createElement('canvas');
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    canvas = overlay; context = ctx;
    overlay.setAttribute('aria-hidden', 'true');
    overlay.dataset.completionConfetti = '';
    overlay.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:12000';
    document.body.appendChild(overlay);
    window.addEventListener('resize', resizeCanvas, { passive: true });
    document.addEventListener('visibilitychange', stopParticles);
  }
  resizeCanvas();
  const count = Math.min(MAX_PARTICLES, Math.max(0, Math.floor(particleCount)));
  for (let i = 0; i < count; i++) {
    const p = pool[cursor++ % MAX_PARTICLES];
    const angle = -Math.PI * (.18 + Math.random() * .64);
    const speed = 130 + Math.random() * 160;
    p.x = origin.x; p.y = origin.y;
    p.vx = Math.cos(angle) * speed; p.vy = Math.sin(angle) * speed;
    p.age = 0; p.rotation = Math.random() * Math.PI;
    p.spin = (Math.random() - .5) * 12;
    p.size = 4 + Math.random() * 3;
    p.color = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
  }
  if (frame === null) { previousAt = performance.now(); frame = requestAnimationFrame(drawParticles); }
}

/** Audio is optional feedback: blocked/unavailable devices never block a save. */
export function playCompletionChime(): void {
  if (typeof window === 'undefined' || prefersReducedMotion()) return;
  try {
    if (!window.AudioContext) return;
    audioContext ??= new AudioContext();
    const ctx = audioContext;
    const play = () => {
      if (ctx.state !== 'running') return;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.frequency.value = 520;
      gain.gain.setValueAtTime(.035, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .008);
      oscillator.connect(gain); gain.connect(ctx.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(); oscillator.stop(ctx.currentTime + .008);
    };
    if (ctx.state === 'suspended') void ctx.resume().then(play).catch(() => {});
    else play();
  } catch { /* Decorative feedback must not interrupt task completion. */ }
}

export function fireConfettiAtElement(element: Element | null, particleCount = 30): void {
  if (!element) return;
  const rect = element.getBoundingClientRect();
  fireConfettiBurst({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, particleCount);
}

export function fireConfettiAtEvent(event: { clientX: number; clientY: number }, particleCount = 30): void {
  fireConfettiBurst({ x: event.clientX, y: event.clientY }, particleCount);
}

if (import.meta.hot) import.meta.hot.dispose(() => {
  stopParticles();
  window.removeEventListener('resize', resizeCanvas);
  document.removeEventListener('visibilitychange', stopParticles);
  canvas?.remove();
  void audioContext?.close().catch(() => {});
});
