const listeners = new Set<() => void>();
const activeSources = new Set<symbol>();

export function beginImmersiveActivity(): () => void {
  const token = Symbol('immersive-scene');
  const wasActive = activeSources.size > 0;
  activeSources.add(token);
  if (!wasActive) {
    if (typeof document !== 'undefined') document.documentElement.dataset.focusImmersive = 'true';
    listeners.forEach(listener => listener());
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeSources.delete(token);
    if (!activeSources.size) {
      if (typeof document !== 'undefined') delete document.documentElement.dataset.focusImmersive;
      listeners.forEach(listener => listener());
    }
  };
}

export function subscribeImmersiveActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getImmersiveActivitySnapshot(): boolean {
  return activeSources.size > 0;
}
