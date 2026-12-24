/**
 * Ownership-tracked fullscreen state machine for Focus/Break Immersion.
 *
 * Guarantees we never exit fullscreen that the user manually toggled (e.g. F11),
 * respects external exits cleanly, and handles async enter-then-immediate-leave
 * races without leaving the window stuck in fullscreen.
 */

export type FullscreenOwner = 'tauri' | 'document' | null;

export interface FullscreenAdapter {
  hasTauri(): boolean;
  isNativeFullscreen(): Promise<boolean>;
  setNativeFullscreen(fullscreen: boolean): Promise<void>;
  hasDocumentFullscreen(): boolean;
  isDocumentFullscreen(): boolean;
  requestDocumentFullscreen(): Promise<void>;
  exitDocumentFullscreen(): Promise<void>;
}

export interface ImmersionFullscreenController {
  enter(): Promise<FullscreenOwner | 'already' | 'none'>;
  exit(): Promise<void>;
  syncDocumentFullscreenChange(): void;
  getOwner(): FullscreenOwner;
}

export function createImmersionFullscreenController(
  adapter: FullscreenAdapter,
): ImmersionFullscreenController {
  let owner: FullscreenOwner = null;
  let desired = false;
  let token = 0;

  async function enter(): Promise<FullscreenOwner | 'already' | 'none'> {
    desired = true;
    const callToken = ++token;
    if (owner) return owner;

    if (adapter.hasTauri()) {
      try {
        if (await adapter.isNativeFullscreen()) return 'already';
        if (!desired || callToken !== token) return 'none';
        await adapter.setNativeFullscreen(true);
        if (!desired || callToken !== token) {
          // Immersion closed while the OS window was transitioning; restore windowed mode cleanly.
          try { await adapter.setNativeFullscreen(false); } catch { /* Best-effort restore. */ }
          return 'none';
        }
        owner = 'tauri';
        return 'tauri';
      } catch {
        // Fall back to the Web Fullscreen API when native window permission or WM refuses.
      }
    }

    if (adapter.hasDocumentFullscreen()) {
      try {
        if (adapter.isDocumentFullscreen()) return 'already';
        if (!desired || callToken !== token) return 'none';
        await adapter.requestDocumentFullscreen();
        if (!desired || callToken !== token) {
          if (adapter.isDocumentFullscreen()) {
            try { await adapter.exitDocumentFullscreen(); } catch { /* Best-effort restore. */ }
          }
          return 'none';
        }
        owner = 'document';
        return 'document';
      } catch {
        return 'none';
      }
    }

    return 'none';
  }

  async function exit(): Promise<void> {
    desired = false;
    token += 1;
    const activeOwner = owner;
    owner = null;
    if (!activeOwner) return;

    if (activeOwner === 'tauri') {
      try { await adapter.setNativeFullscreen(false); } catch { /* Window may already be restored. */ }
      return;
    }

    if (adapter.hasDocumentFullscreen() && adapter.isDocumentFullscreen()) {
      try { await adapter.exitDocumentFullscreen(); } catch { /* Browser may already have exited. */ }
    }
  }

  function syncDocumentFullscreenChange(): void {
    if (owner === 'document' && !adapter.isDocumentFullscreen()) {
      owner = null;
    }
  }

  return {
    enter,
    exit,
    syncDocumentFullscreenChange,
    getOwner: () => owner,
  };
}
