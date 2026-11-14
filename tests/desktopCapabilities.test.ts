import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const capability = (name: string) => JSON.parse(read(`src-tauri/capabilities/${name}.json`)) as {
  windows: string[];
  permissions: Array<string | { identifier: string }>;
};

test('all registered native commands are covered by explicit main-window ACLs', () => {
  const rust = read('src-tauri/src/lib.rs');
  const handlers = rust.match(/tauri::generate_handler!\[([\s\S]*?)\]/)?.[1];
  assert.ok(handlers, 'native command registry must be discoverable');
  const commands = handlers.split(',').map((handler) => handler.trim().split('::').at(-1)).filter(Boolean) as string[];
  const manifest = read('src-tauri/build.rs');
  const main = capability('main');
  for (const command of commands) {
    assert.ok(manifest.includes(`"${command}"`), `${command} is missing from the app ACL manifest`);
    assert.ok(main.permissions.includes(`allow-${command.replace(/_/g, '-')}`), `${command} is missing from main-window permissions`);
  }
});

test('isolated alarm surface can only read and handle native active alarms', () => {
  const attention = capability('alert-attention');
  assert.deepEqual(attention.windows, ['alert-attention']);
  assert.deepEqual(new Set(attention.permissions), new Set([
    'core:event:allow-listen',
    'core:event:allow-unlisten',
    'allow-read-active-attention',
    'allow-acknowledge-attention',
    'allow-snooze-attention',
    'allow-stop-all-attention',
  ]));
  assert.equal(capability('main').windows.includes('alert-attention'), false);
  assert.equal(capability('focus-overlay').windows.includes('alert-attention'), false);
});
