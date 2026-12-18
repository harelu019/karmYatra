// Pure policy, formatting, and safety helpers for the signed Tauri desktop updater.

export const GITHUB_RELEASES_URL = 'https://github.com/harelu019/karmYatra/releases';
export const SKIPPED_UPDATE_VERSION_KEY = 'karmyatra:desktopSkippedUpdateVersion';
export const LAST_UPDATE_CHECK_KEY = 'karmyatra:desktopLastUpdateCheckAt';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ReleaseNoteBlock {
  kind: 'heading' | 'bullet' | 'paragraph';
  text: string;
}

export interface ClassifiedUpdaterError {
  code: 'unconfigured' | 'offline' | 'not_published' | 'invalid_manifest' | 'signature' | 'network' | 'install' | 'unknown';
  title: string;
  detail: string;
}

export function normalizeVersionString(version: string): string {
  return version.trim().replace(/^v/i, '');
}

function parseSemverParts(version: string): { core: number[]; pre: string[] } {
  const clean = normalizeVersionString(version);
  const [withoutBuild] = clean.split('+', 1);
  const dashIndex = withoutBuild.indexOf('-');
  const coreRaw = dashIndex >= 0 ? withoutBuild.slice(0, dashIndex) : withoutBuild;
  const preRaw = dashIndex >= 0 ? withoutBuild.slice(dashIndex + 1) : '';
  const core = coreRaw.split('.').map((part) => {
    const parsed = Number.parseInt(part, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  while (core.length < 3) core.push(0);
  const pre = preRaw ? preRaw.split('.').filter(Boolean) : [];
  return { core, pre };
}

/** Compare two semantic versions (`> 0` if `a > b`, `< 0` if `a < b`, `0` if equal). */
export function compareSemver(a: string, b: string): number {
  const left = parseSemverParts(a);
  const right = parseSemverParts(b);
  const maxLen = Math.max(left.core.length, right.core.length);
  for (let i = 0; i < maxLen; i++) {
    const l = left.core[i] ?? 0;
    const r = right.core[i] ?? 0;
    if (l !== r) return l > r ? 1 : -1;
  }
  if (left.pre.length === 0 && right.pre.length === 0) return 0;
  if (left.pre.length === 0) return 1;
  if (right.pre.length === 0) return -1;
  const preLen = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < preLen; i++) {
    const l = left.pre[i];
    const r = right.pre[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    const lNum = /^\d+$/.test(l) ? Number.parseInt(l, 10) : null;
    const rNum = /^\d+$/.test(r) ? Number.parseInt(r, 10) : null;
    if (lNum !== null && rNum !== null) {
      if (lNum !== rNum) return lNum > rNum ? 1 : -1;
    } else if (l !== r) {
      return l > r ? 1 : -1;
    }
  }
  return 0;
}

export function shouldPromptUpdateModal(
  availableVersion: string,
  currentVersion: string,
  skippedVersion: string | null,
  force: boolean,
): boolean {
  const next = normalizeVersionString(availableVersion);
  const current = normalizeVersionString(currentVersion);
  if (!next || compareSemver(next, current) <= 0) return false;
  if (force) return true;
  if (skippedVersion && normalizeVersionString(skippedVersion) === next) return false;
  return true;
}

export function readSkippedUpdateVersion(storage: Pick<StorageLike, 'getItem'>): string | null {
  try {
    const raw = storage.getItem(SKIPPED_UPDATE_VERSION_KEY);
    const clean = raw ? normalizeVersionString(raw) : '';
    return clean || null;
  } catch {
    return null;
  }
}

export function writeSkippedUpdateVersion(
  storage: Pick<StorageLike, 'setItem' | 'removeItem'>,
  version: string | null,
): void {
  try {
    const clean = version ? normalizeVersionString(version) : '';
    if (clean) storage.setItem(SKIPPED_UPDATE_VERSION_KEY, clean);
    else storage.removeItem(SKIPPED_UPDATE_VERSION_KEY);
  } catch {
    // Device storage failure should not block updater dismissal.
  }
}

export function readLastUpdateCheckAt(storage: Pick<StorageLike, 'getItem'>): number | null {
  try {
    const raw = storage.getItem(LAST_UPDATE_CHECK_KEY);
    if (!raw) return null;
    const value = Number.parseInt(raw, 10);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeLastUpdateCheckAt(
  storage: Pick<StorageLike, 'setItem'>,
  timestamp: number,
): void {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return;
  try {
    storage.setItem(LAST_UPDATE_CHECK_KEY, String(Math.round(timestamp)));
  } catch {
    // Non-fatal
  }
}

export function formatTransferBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function computeDownloadPercent(downloadedBytes: number, totalBytes: number | null | undefined): number | null {
  if (!totalBytes || !Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  if (!Number.isFinite(downloadedBytes) || downloadedBytes <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((downloadedBytes / totalBytes) * 100)));
}

export function formatReleaseDate(dateString?: string): string | null {
  if (!dateString) return null;
  const parsed = Date.parse(dateString);
  if (!Number.isFinite(parsed)) return null;
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(parsed));
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();
}

/**
 * Converts GitHub release markdown notes into plain-text structured blocks so
 * update details render safely without HTML injection.
 */
export function parseReleaseNotesLines(body?: string): ReleaseNoteBlock[] {
  if (!body || !body.trim()) return [];
  const blocks: ReleaseNoteBlock[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#{1,4}\s+/.test(line)) {
      const text = stripInlineMarkdown(line.replace(/^#{1,4}\s+/, ''));
      if (text) blocks.push({ kind: 'heading', text });
      continue;
    }
    if (/^[-*+]\s+/.test(line)) {
      const text = stripInlineMarkdown(line.replace(/^[-*+]\s+/, ''));
      if (text) blocks.push({ kind: 'bullet', text });
      continue;
    }
    const text = stripInlineMarkdown(line);
    if (text) blocks.push({ kind: 'paragraph', text });
  }
  return blocks;
}

export function classifyUpdaterError(
  error: unknown,
  options?: { updaterConfigured?: boolean; online?: boolean },
): ClassifiedUpdaterError {
  const message = error instanceof Error ? error.message : String(error || '');
  const lower = message.toLowerCase();

  if (options?.updaterConfigured === false || lower.includes('plugin updater not found') || lower.includes('updater is not configured')) {
    return {
      code: 'unconfigured',
      title: 'In-app updater not configured in this build',
      detail: 'This binary was built without an update signing key. Download the newest installer directly from GitHub Releases.',
    };
  }
  if (options?.online === false || lower.includes('offline') || lower.includes('dns') || lower.includes('failed to resolve') || lower.includes('network')) {
    return {
      code: 'offline',
      title: 'Cannot reach GitHub right now',
      detail: 'Check your internet connection and retry, or download the release from GitHub when online.',
    };
  }
  if (
    lower.includes('404') ||
    lower.includes('not found') ||
    lower.includes('latest.json') ||
    lower.includes('could not fetch a valid release json') ||
    lower.includes('valid release json')
  ) {
    return {
      code: 'not_published',
      title: 'No valid desktop update manifest found',
      detail:
        'GitHub Releases did not return a readable latest.json manifest. This usually happens when the repository is private, the latest release is still a draft or pre-release, or latest.json has not been uploaded yet.',
    };
  }
  if (
    lower.includes('error decoding response body') ||
    lower.includes('invalid json') ||
    lower.includes('unexpected token') ||
    lower.includes('missing field') ||
    lower.includes('serde')
  ) {
    return {
      code: 'invalid_manifest',
      title: 'Update manifest could not be read',
      detail:
        'The remote release manifest was malformed or incomplete. Check GitHub Releases directly or retry after the next signed release is published.',
    };
  }
  if (lower.includes('signature') || lower.includes('minisign') || lower.includes('pubkey') || lower.includes('verify')) {
    return {
      code: 'signature',
      title: 'Update signature verification failed',
      detail: 'The downloaded release did not match this build’s signing key. Download directly from GitHub Releases if updating manually.',
    };
  }
  if (lower.includes('install') || lower.includes('permission') || lower.includes('access is denied')) {
    return {
      code: 'install',
      title: 'Installer could not complete',
      detail: message || 'Close any open background instances or run the installer from GitHub Releases.',
    };
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('connection') || lower.includes('reqwest')) {
    return {
      code: 'network',
      title: 'Update check timed out',
      detail: 'GitHub took too long to respond. Please try checking again in a moment.',
    };
  }
  return {
    code: 'unknown',
    title: 'Could not complete update check',
    detail: message || 'An unexpected error interrupted the desktop updater.',
  };
}
