import { normalizeCommitmentImages, type CommitmentImage } from './commitmentImages';
import { safeJsonParse } from '@/lib/safeJson';

export type BreakInspirationMode = 'shared' | 'separate';
export type BreakType = 'cycle-break' | 'standalone-break';
export type BreakInspirationScope = 'shared' | BreakType;

export interface BreakInspirationData {
  images: CommitmentImage[];
  quote: string;
}

export const OPEN_INSPIRATION_EVENT = 'karmyatra:open-inspiration';
export const TOGGLE_IMMERSIVE_INSPIRATION_EVENT = 'karmyatra:toggle-immersive-inspiration';
export const BREAK_INSPIRATION_CHANGED_EVENT = 'karmyatra:break-inspiration';

export function breakInspirationStorageKey(
  uid: string | undefined | null,
  scope: BreakInspirationScope = 'shared',
): string {
  const account = uid || 'signed-out';
  if (scope === 'shared') {
    return `karmyatra:break-inspiration:v1:${account}`;
  }
  return `karmyatra:break-inspiration:v1:${account}:${scope}`;
}

export function resolveActiveInspirationScope(
  mode: BreakInspirationMode | undefined,
  breakType: BreakType,
): BreakInspirationScope {
  return mode === 'separate' ? breakType : 'shared';
}

export function readBreakInspiration(raw: string | null): BreakInspirationData {
  if (!raw) return { images: [], quote: '' };
  const data = safeJsonParse<{ images?: unknown; quote?: unknown } | null>(raw, { fallback: null });
  return {
    images: normalizeCommitmentImages(data?.images),
    quote: typeof data?.quote === 'string' ? data.quote.slice(0, 600) : '',
  };
}

export function hasInspirationContent(data: BreakInspirationData): boolean {
  return Boolean(data.images.length > 0 || data.quote.trim().length > 0);
}
