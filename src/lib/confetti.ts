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

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  rotationSpeed: number;
  shape: 'rect' | 'circle';
  gravity: number;
  opacity: number;
}

/**
 * Fires a small, quick confetti burst anchored at the given screen point.
 * Safe to call repeatedly — each call gets its own canvas that removes
 * itself once the animation finishes.
 */
export function fireConfettiBurst(origin: ConfettiOrigin, particleCount = 22): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // Respect users who've asked for reduced motion.
  if (document.documentElement.classList.contains('reduce-motion')
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = document.createElement('canvas');
  canvas.style.position = 'fixed';
  canvas.style.left = '0';
  canvas.style.top = '0';
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '9999';
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  document.body.appendChild(canvas);

  const particles: Particle[] = Array.from({ length: particleCount }, () => {
    const angle = Math.random() * Math.PI * 2;
    const speed = 2.5 + Math.random() * 3.5;
    return {
      x: origin.x,
      y: origin.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2.5,
      size: 4 + Math.random() * 4,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.4,
      shape: Math.random() > 0.5 ? 'rect' : 'circle',
      gravity: 0.12 + Math.random() * 0.06,
      opacity: 1,
    };
  });

  let frame = 0;
  const maxFrames = 70;
  let animationFrameId: number;

  function draw() {
    if (!ctx) return;
    frame += 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    particles.forEach((particle) => {
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.vy += particle.gravity;
      particle.rotation += particle.rotationSpeed;
      if (frame > maxFrames * 0.55) {
        particle.opacity = Math.max(0, particle.opacity - 0.06);
      }

      ctx.save();
      ctx.globalAlpha = particle.opacity;
      ctx.translate(particle.x, particle.y);
      ctx.rotate(particle.rotation);
      ctx.fillStyle = particle.color;
      if (particle.shape === 'rect') {
        ctx.fillRect(-particle.size / 2, -particle.size / 4, particle.size, particle.size / 2);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, particle.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    if (frame < maxFrames) {
      animationFrameId = requestAnimationFrame(draw);
    } else {
      canvas.remove();
    }
  }

  animationFrameId = requestAnimationFrame(draw);

  // Safety net: ensure cleanup even if the tab is backgrounded and rAF stalls.
  setTimeout(() => {
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    canvas.remove();
  }, 2200);
}

/** Convenience helper: fires a burst centered on the given element's bounding box. */
export function fireConfettiAtElement(element: Element | null, particleCount = 22): void {
  if (!element) return;
  const rect = element.getBoundingClientRect();
  fireConfettiBurst({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, particleCount);
}

/** Convenience helper: fires a burst at a mouse/touch event's client coordinates. */
export function fireConfettiAtEvent(event: { clientX: number; clientY: number }, particleCount = 22): void {
  fireConfettiBurst({ x: event.clientX, y: event.clientY }, particleCount);
}
