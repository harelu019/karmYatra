import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveConfig } from 'vite';

test('PWA precache entries have no conflicting revisions for the same URL', async () => {
  const root = process.cwd();
  const temporaryConfig = path.join(root, 'node_modules/.cache', `pwa-config-${process.pid}.ts`);
  const entries: Array<{ url: string; revision: string }> = [];
  const globals = globalThis as typeof globalThis & { __pwaTestEntries?: typeof entries };
  const source = await readFile(path.join(root, 'vite.config.ts'), 'utf8');
  assert.ok(source.includes('injectManifest: {'));
  const instrumented = source
    .replace('"./package.json"', JSON.stringify(path.join(root, 'package.json')))
    .replace('injectManifest: {', 'injectManifest: { additionalManifestEntries: globalThis.__pwaTestEntries,');
  await mkdir(path.dirname(temporaryConfig), { recursive: true });
  globals.__pwaTestEntries = entries;
  try {
    await writeFile(temporaryConfig, instrumented);
    await resolveConfig({ configFile: temporaryConfig, root }, 'build');
    const revisions = new Map<string, string>();
    for (const entry of entries) {
      const url = new URL(entry.url, 'https://example.test/').href;
      assert.ok(!revisions.has(url) || revisions.get(url) === entry.revision, `Conflicting precache revisions for ${url}`);
      revisions.set(url, entry.revision);
    }
    assert.equal(entries.filter(entry => entry.url === 'manifest.webmanifest').length, 1);
  } finally {
    delete globals.__pwaTestEntries;
    await unlink(temporaryConfig).catch(() => {});
  }
});
