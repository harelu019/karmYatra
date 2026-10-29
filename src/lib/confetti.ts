// ── Lightweight confetti burst ──────────────────────────────────────
// Zero-dependency canvas confetti so we don't need to add/verify an
// npm package. Fires a small, tasteful burst anchored at a screen
// point (e.g. the checkbox the user just tapped) and cleans itself up.

interface ConfettiOrigin {
  x: number;
  y: number;
}

const CONFETTI_COLORS = ['#f97316', '#22c55e', '#3b82f6', '#eab308', '#ec4899', '#8b5cf6'];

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
