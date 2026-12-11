// ── Lightweight confetti burst ──────────────────────────────────────
// Zero-dependency canvas confetti so we don't need to add/verify an
// npm package. Fires a small, tasteful burst anchored at a screen
// point (e.g. the checkbox the user just tapped) and cleans itself up.

interface ConfettiOrigin {
  x: number;
  y: number;
}

const CONFETTI_COLORS = ['#f97316', '#22c55e', '#3b82f6', '#eab308', '#ec4899', '#8b5cf6'];

/** A full-width shower from above the screen; one bounded, short-lived canvas. */
export function fireDayCelebration(): () => void {
  if (typeof window === 'undefined' || prefersReducedMotion()) return () => {};
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:12000';
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const width = window.innerWidth, height = window.innerHeight;
  const lowResource = document.documentElement.classList.contains('performance-mode');
  const scale = Math.min(window.devicePixelRatio || 1, lowResource ? 1 : 1.5);
  canvas.width = width * scale; canvas.height = height * scale; ctx.scale(scale, scale);
  document.body.appendChild(canvas);
  const particles: Array<{ x: number; y: number; vx: number; vy: number; born: number; color: string; rotation: number; spin: number }> = [];
  const startedAt = performance.now();
  let previousAt = startedAt, nextBurst = 0, frame = 0;
  let stopped = false;
  const cleanup = () => {
    if (stopped) return;
    stopped = true; cancelAnimationFrame(frame); clearTimeout(timeout); canvas.remove();
  };
  const timeout = window.setTimeout(cleanup, 4200);
  const draw = (now: number) => {
    if (stopped) return;
    const elapsed = now - startedAt;
    if (elapsed >= 4000) { cleanup(); return; }
    const delta = Math.min(3, (now - previousAt) / 16.67); previousAt = now;
    if (elapsed >= nextBurst && elapsed < 1400) {
      const count = lowResource ? 5 : 12;
      for (let i = 0; i < count; i++) {
        particles.push({ x: width * (i + Math.random()) / count, y: -10 - Math.random() * 60,
          vx: (Math.random() - .5) * 1.5, vy: height / 150 + Math.random() * 2,
          born: elapsed, color: CONFETTI_COLORS[i % CONFETTI_COLORS.length], rotation: Math.random() * Math.PI, spin: (Math.random() - .5) * .16 });
      }
      nextBurst += 80;
    }
    ctx.clearRect(0, 0, width, height);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (p.y > height + 20 || elapsed - p.born > 3300) { particles.splice(i, 1); continue; }
      p.x += (p.vx + Math.sin(elapsed / 500 + p.born) * .4) * delta;
      p.y += p.vy * delta; p.rotation += p.spin * delta;
      ctx.globalAlpha = Math.min(1, (4000 - elapsed) / 600);
      ctx.fillStyle = p.color; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rotation);
      ctx.fillRect(-4, -2, 8, 4); ctx.restore();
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
    if (document.documentElement.dataset.feedbackSound === 'off' || !window.AudioContext) return;
    audioContext ??= new AudioContext();
    const ctx = audioContext;
    const play = () => {
      if (document.documentElement.dataset.feedbackSound === 'off' || ctx.state !== 'running') return;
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
