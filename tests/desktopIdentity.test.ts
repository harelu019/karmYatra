import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('Tauri desktop identity uses the karmyatra. brand', () => {
  const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  const linux = JSON.parse(readFileSync('src-tauri/tauri.linux.conf.json', 'utf8'));
  const desktop = readFileSync('src-tauri/karmyatra.desktop', 'utf8');

  assert.equal(config.productName, 'karmyatra.');
  assert.equal(config.mainBinaryName, 'karmyatra.');
  assert.equal(config.identifier, 'app.karmyatra.desktop');
  assert.equal(config.app.windows[0].title, 'karmyatra.');
  assert.equal(linux.app.enableGTKAppId, true);
  assert.equal(linux.bundle.linux.deb.desktopTemplate, 'karmyatra.desktop');
  assert.match(desktop, /^Name=\{\{name\}\}$/m);
  assert.match(desktop, /^StartupWMClass=app\.karmyatra\.desktop$/m);
});
