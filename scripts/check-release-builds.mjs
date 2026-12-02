import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , web, desktop] = process.argv;
assert.ok(web && desktop, 'Pass the Web/PWA and Tauri frontend output directories');
const webHtml = readFileSync(join(web, 'index.html'), 'utf8');
const desktopHtml = readFileSync(join(desktop, 'index.html'), 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const npmLock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const tauri = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8');
assert.equal(npmLock.version, pkg.version);
assert.equal(npmLock.packages[''].version, pkg.version);
assert.equal(tauri.version, pkg.version);
assert.equal(cargo.match(/^version = "([^"]+)"/m)?.[1], pkg.version);
if (existsSync('src-tauri/Cargo.lock')) {
  const cargoLock = readFileSync('src-tauri/Cargo.lock', 'utf8');
  assert.equal(cargoLock.match(/^name = "karmyatra"\r?\nversion = "([^"]+)"/m)?.[1], pkg.version);
} else {
  console.warn('Note: src-tauri/Cargo.lock is not present in this workspace; skipping Cargo.lock version check.');
}

assert.equal([...webHtml.matchAll(/rel=["']manifest["']/g)].length, 1);
assert.doesNotMatch(desktopHtml, /rel=["']manifest["']/);
assert.ok(!existsSync(join(desktop, 'sw.js')), 'Tauri frontend must leave alarm scheduling to the native runtime');
const worker = readFileSync(join(web, 'sw.js'), 'utf8');
assert.match(worker, /notificationclick/);
assert.match(worker, /karmyatra:notification-open/);
assert.doesNotMatch(worker, /__WB_MANIFEST/);

const manifest = JSON.parse(readFileSync(join(web, 'manifest.webmanifest'), 'utf8'));
assert.equal(manifest.display, 'standalone');
for (const icon of manifest.icons) {
  assert.ok(existsSync(join(web, icon.src)), `Missing PWA icon ${icon.src}`);
}
for (const [folder, html, prefix] of [[web, webHtml, '/assets/'], [desktop, desktopHtml, './assets/']]) {
  const entry = html.match(/<script\b[^>]*\bsrc="([^"]+)"/)?.[1];
  assert.ok(entry?.startsWith(prefix), `Missing production entry point in ${folder}`);
  assert.ok(existsSync(join(folder, entry)));
  const release = JSON.stringify(pkg.version);
  assert.ok(readdirSync(join(folder, 'assets')).some(asset =>
    asset.endsWith('.js') && readFileSync(join(folder, 'assets', asset), 'utf8').includes(release)),
  `The production assets in ${folder} do not contain v${pkg.version}`);
}
console.log(`Verified v${pkg.version} Web/PWA and Tauri frontend artifacts.`);
