import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('local AI Studio artifacts stay ignored in git and excluded from Workbox precache', async () => {
  const [gitignore, viteConfig] = await Promise.all([
    readFile('.gitignore', 'utf8'),
    readFile('vite.config.ts', 'utf8'),
  ]);
  assert.match(gitignore, /^public\/assets\/aistudio\/?$/m, '.gitignore must ignore public/assets/aistudio/');
  assert.match(viteConfig, /globIgnores\s*:\s*\[[^\]]*\*\*\/assets\/aistudio\/\*\*/, 'vite.config.ts must exclude **/assets/aistudio/** from Workbox globIgnores');
});

test('unused workbox-window dependency is removed from package.json', async () => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  assert.equal(pkg.dependencies?.['workbox-window'], undefined);
  assert.equal(pkg.devDependencies?.['workbox-window'], undefined);
});

test('vercel.json includes web CSP report-only, HSTS, and clickjacking headers', async () => {
  const vercel = JSON.parse(await readFile('vercel.json', 'utf8')) as {
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  };
  const spaEntry = vercel.headers.find((rule) => rule.source === '/index.html');
  assert.ok(spaEntry, 'expected /index.html header rule in vercel.json');
  const keys = new Map(spaEntry.headers.map((header) => [header.key, header.value]));
  assert.equal(keys.get('X-Frame-Options'), 'DENY');
  assert.match(keys.get('Strict-Transport-Security') ?? '', /max-age=31536000/);
  const csp = keys.get('Content-Security-Policy-Report-Only') ?? '';
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
});
