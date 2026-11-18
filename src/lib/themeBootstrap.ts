import { THEME_CLASS_NAMES } from './themes';

/** Used by Vite in both development and production before any app code paints. */
export function injectThemeRegistry(html: string): string {
  return html.replace('/* THEME_REGISTRY */ {"light":"light","dark":"dark"}', JSON.stringify(THEME_CLASS_NAMES).replace(/</g, '\\u003c'));
}
