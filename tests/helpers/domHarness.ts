import { Window } from 'happy-dom';

export interface DomTestEnvironment {
  window: Window;
  document: Document;
  cleanup: () => void;
}

const GLOBAL_KEYS = [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'Element',
  'Node',
  'Event',
  'CustomEvent',
  'MouseEvent',
  'KeyboardEvent',
  'MutationObserver',
  'localStorage',
  'sessionStorage',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'IS_REACT_ACT_ENVIRONMENT',
] as const;

/**
 * Installs an isolated Happy DOM environment on `globalThis` for real DOM/React
 * integration tests running inside Node's isolated test runner. Always invoke `cleanup()`
 * in a `finally` block (or `t.after`).
 */
export function installDomEnvironment(): DomTestEnvironment {
  const win = new Window({ url: 'https://karmyatra.test/' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const target = globalThis as Record<string, unknown>;

  for (const key of GLOBAL_KEYS) {
    saved.set(key, Object.getOwnPropertyDescriptor(target, key));
  }

  const define = (key: string, value: unknown) => {
    Object.defineProperty(target, key, {
      configurable: true,
      writable: true,
      value,
    });
  };

  define('window', win);
  define('document', win.document);
  define('navigator', win.navigator);
  define('HTMLElement', win.HTMLElement);
  define('Element', win.Element);
  define('Node', win.Node);
  define('Event', win.Event);
  define('CustomEvent', win.CustomEvent);
  define('MouseEvent', win.MouseEvent);
  define('KeyboardEvent', win.KeyboardEvent);
  define('MutationObserver', win.MutationObserver);
  define('localStorage', win.localStorage);
  define('sessionStorage', win.sessionStorage);
  define('getComputedStyle', win.getComputedStyle.bind(win));
  define('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0) as unknown as number);
  define('cancelAnimationFrame', (id: number) => clearTimeout(id));
  define('IS_REACT_ACT_ENVIRONMENT', true);

  return {
    window: win,
    document: win.document as unknown as Document,
    cleanup: () => {
      try {
        void win.close();
      } catch {
        // Ignore teardown warnings from already-closed windows.
      }
      for (const [key, descriptor] of saved.entries()) {
        if (descriptor) {
          Object.defineProperty(target, key, descriptor);
        } else {
          delete target[key];
        }
      }
    },
  };
}
