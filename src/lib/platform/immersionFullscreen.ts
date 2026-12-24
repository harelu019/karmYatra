import { isDesktopApp } from './runtime';
import { createImmersionFullscreenController, type FullscreenAdapter } from '@/utils/immersionFullscreen';

function createRuntimeAdapter(): FullscreenAdapter {
  const hasDoc = () =>
    typeof document !== 'undefined' && typeof document.documentElement?.requestFullscreen === 'function';

  return {
    hasTauri: () => isDesktopApp(),
    async isNativeFullscreen() {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      return getCurrentWindow().isFullscreen();
    },
    async setNativeFullscreen(fullscreen: boolean) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().setFullscreen(fullscreen);
    },
    hasDocumentFullscreen: hasDoc,
    isDocumentFullscreen: () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
    async requestDocumentFullscreen() {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    },
    async exitDocumentFullscreen() {
      await document.exitFullscreen();
    },
  };
}

let sharedController: ReturnType<typeof createImmersionFullscreenController> | null = null;

/** Shared singleton so rapid mode switches (focus -> break) keep single ownership of fullscreen. */
export function getImmersionFullscreenController() {
  if (!sharedController) {
    sharedController = createImmersionFullscreenController(createRuntimeAdapter());
  }
  return sharedController;
}
