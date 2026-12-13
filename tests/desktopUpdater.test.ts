// Cover desktop updater policies, version matching, note formatting, and Tauri/CI wiring contracts.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  classifyUpdaterError,
  compareSemver,
  computeDownloadPercent,
  formatTransferBytes,
  parseReleaseNotesLines,
  readLastUpdateCheckAt,
  readSkippedUpdateVersion,
  shouldPromptUpdateModal,
  writeLastUpdateCheckAt,
  writeSkippedUpdateVersion,
} from '../src/utils/desktopUpdaterPolicy';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

test('semver comparisons and prompt suppression handle skipped versions and manual checks', () => {
  assert.equal(compareSemver('1.20.0', '1.19.0'), 1);
  assert.equal(compareSemver('v1.19.1', '1.19.0'), 1);
  assert.equal(compareSemver('1.19.0', '1.19.0'), 0);
  assert.equal(compareSemver('1.20.0-beta.1', '1.20.0'), -1);

  assert.equal(shouldPromptUpdateModal('1.20.0', '1.19.0', null, false), true);
  assert.equal(shouldPromptUpdateModal('1.19.0', '1.19.0', null, false), false);
  assert.equal(shouldPromptUpdateModal('1.20.0', '1.19.0', '1.20.0', false), false);
  assert.equal(shouldPromptUpdateModal('1.20.0', '1.19.0', 'v1.20.0', false), false);
  // Manual check overrides skipped version.
  assert.equal(shouldPromptUpdateModal('1.20.0', '1.19.0', '1.20.0', true), true);
});

test('skipped version and last check timestamps persist cleanly', () => {
  const storage = createMemoryStorage();
  assert.equal(readSkippedUpdateVersion(storage), null);
  writeSkippedUpdateVersion(storage, 'v1.20.0');
  assert.equal(readSkippedUpdateVersion(storage), '1.20.0');
  writeSkippedUpdateVersion(storage, null);
  assert.equal(readSkippedUpdateVersion(storage), null);

  assert.equal(readLastUpdateCheckAt(storage), null);
  writeLastUpdateCheckAt(storage, 1_700_000_000_000);
  assert.equal(readLastUpdateCheckAt(storage), 1_700_000_000_000);
});

test('byte progress and markdown-to-plain-text release notes format safely', () => {
  assert.equal(formatTransferBytes(0), '0 B');
  assert.equal(formatTransferBytes(512_000), '500.0 KB');
  assert.equal(formatTransferBytes(15 * 1024 * 1024), '15.0 MB');
  assert.equal(computeDownloadPercent(50, 100), 50);
  assert.equal(computeDownloadPercent(150, 100), 100);
  assert.equal(computeDownloadPercent(10, null), null);

  const notes = parseReleaseNotesLines(`
## Highlights
- Added **Unattached Focus** via [Settings](https://example.com)
* Fixed \`empty-queue\` loophole
Plain summary line
  `);
  assert.deepEqual(notes, [
    { kind: 'heading', text: 'Highlights' },
    { kind: 'bullet', text: 'Added Unattached Focus via Settings' },
    { kind: 'bullet', text: 'Fixed empty-queue loophole' },
    { kind: 'paragraph', text: 'Plain summary line' },
  ]);
});

test('updater error classifier produces clear diagnostics for real failure modes', () => {
  assert.equal(classifyUpdaterError(new Error('plugin updater not found')).code, 'unconfigured');
  assert.equal(classifyUpdaterError(new Error('offline'), { online: false }).code, 'offline');
  assert.equal(classifyUpdaterError(new Error('HTTP 404 latest.json')).code, 'not_published');
  assert.equal(classifyUpdaterError(new Error('Minisign signature mismatch')).code, 'signature');
  assert.equal(classifyUpdaterError(new Error('Access is denied while running installer')).code, 'install');
});

test('tauri updater config, capabilities, and release workflow align with GitHub Releases', () => {
  const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')) as {
    plugins?: { updater?: { endpoints?: string[]; windows?: { installMode?: string } } };
  };
  assert.deepEqual(conf.plugins?.updater?.endpoints, [
    'https://github.com/nmn-programmer/karmYatra/releases/latest/download/latest.json',
  ]);
  assert.equal(conf.plugins?.updater?.windows?.installMode, 'passive');

  const releaseConf = JSON.parse(readFileSync('src-tauri/tauri.release.conf.json', 'utf8')) as {
    bundle?: { createUpdaterArtifacts?: boolean };
  };
  assert.equal(releaseConf.bundle?.createUpdaterArtifacts, true);

  const mainCaps = JSON.parse(readFileSync('src-tauri/capabilities/main.json', 'utf8')) as {
    permissions: Array<string | { identifier: string; allow?: Array<{ url: string }> }>;
  };
  assert.ok(mainCaps.permissions.includes('updater:default'));
  assert.ok(mainCaps.permissions.includes('process:allow-restart'));
  const opener = mainCaps.permissions.find(
    (perm): perm is { identifier: string; allow?: Array<{ url: string }> } =>
      typeof perm === 'object' && perm.identifier === 'opener:allow-open-url',
  );
  assert.ok(opener?.allow?.some((entry) => entry.url.includes('nmn-programmer/karmYatra/releases')));

  const workflow = readFileSync('.github/workflows/release.yml', 'utf8');
  assert.match(workflow, /includeUpdaterJson:\s*true/);
  assert.match(workflow, /updaterJsonPreferNsis:\s*true/);
  assert.match(workflow, /tauri\.release\.conf\.json/);
  assert.match(workflow, /workflow_dispatch:/);
});
