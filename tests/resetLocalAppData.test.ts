import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildDatabaseDeleteList,
  eraseAllLocalAppDataWithDeps,
  isEraseConfirmationValid,
} from '../src/lib/resetLocalAppData';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';

test('isEraseConfirmationValid requires exact ERASE word ignoring case and whitespace', () => {
  assert.equal(isEraseConfirmationValid('ERASE'), true);
  assert.equal(isEraseConfirmationValid('  erase  '), true);
  assert.equal(isEraseConfirmationValid('Erase'), true);
  assert.equal(isEraseConfirmationValid(''), false);
  assert.equal(isEraseConfirmationValid('DELETE'), false);
  assert.equal(isEraseConfirmationValid('ERASE ALL'), false);
});

test('buildDatabaseDeleteList always includes core databases without duplicates', () => {
  assert.deepEqual(buildDatabaseDeleteList([]), ['karmyatra-workspace', 'karmyatra-alerts']);
  assert.deepEqual(
    buildDatabaseDeleteList(['karmyatra-workspace', 'firebaseLocalStorageDb', '']),
    ['karmyatra-workspace', 'karmyatra-alerts', 'firebaseLocalStorageDb'],
  );
});

test('eraseAllLocalAppDataWithDeps cancels writers, removes snapshots, clears storage/DBs, and reloads', async () => {
  const steps: string[] = [];
  let deletedSnapshots: string[] = [];
  let deletedDbs: string[] = [];

  await eraseAllLocalAppDataWithDeps({
    activeUid: 'user-123',
    signOut: async () => {
      steps.push('signOut');
    },
    cancelPendingSnapshots: () => steps.push('cancelPendingSnapshots'),
    clearBufferedWrites: () => steps.push('clearBufferedWrites'),
    deleteDesktopSnapshots: async (uids) => {
      deletedSnapshots = uids;
      steps.push('deleteDesktopSnapshots');
    },
    stopNativeAlerts: async () => {
      steps.push('stopNativeAlerts');
    },
    terminateCloudDb: async () => {
      steps.push('terminateCloudDb');
    },
    closeAlertStores: async () => {
      steps.push('closeAlertStores');
    },
    unregisterServiceWorkers: async () => {
      steps.push('unregisterServiceWorkers');
    },
    clearLocalCache: () => steps.push('clearLocalCache'),
    clearWebStorage: () => steps.push('clearWebStorage'),
    closeDatabase: async () => {
      steps.push('closeDatabase');
    },
    listIndexedDatabases: async () => ['firebaseLocalStorageDb'],
    deleteIndexedDatabases: async (names) => {
      deletedDbs = names;
      steps.push('deleteIndexedDatabases');
      return [];
    },
    clearBrowserCaches: async () => {
      steps.push('clearBrowserCaches');
    },
    reloadApp: () => steps.push('reloadApp'),
  });

  assert.deepEqual(steps, [
    'cancelPendingSnapshots',
    'clearBufferedWrites',
    'stopNativeAlerts',
    'deleteDesktopSnapshots',
    'signOut',
    'terminateCloudDb',
    'clearLocalCache',
    'clearWebStorage',
    'closeAlertStores',
    'closeDatabase',
    'deleteIndexedDatabases',
    'unregisterServiceWorkers',
    'clearBrowserCaches',
    'reloadApp',
  ]);
  assert.deepEqual(deletedSnapshots, ['user-123', LOCAL_WORKSPACE_UID]);
  assert.deepEqual(deletedDbs, ['karmyatra-workspace', 'karmyatra-alerts', 'firebaseLocalStorageDb']);
});

test('eraseAllLocalAppDataWithDeps throws instead of reloading when a database stays blocked', async () => {
  let reloaded = false;
  await assert.rejects(
    () => eraseAllLocalAppDataWithDeps({
      activeUid: null,
      cancelPendingSnapshots: () => {},
      clearBufferedWrites: () => {},
      deleteDesktopSnapshots: async () => {},
      stopNativeAlerts: async () => {},
      clearLocalCache: () => {},
      clearWebStorage: () => {},
      closeDatabase: async () => {},
      listIndexedDatabases: async () => [],
      deleteIndexedDatabases: async () => ['karmyatra-workspace'],
      clearBrowserCaches: async () => {},
      reloadApp: () => { reloaded = true; },
    }),
    /karmyatra-workspace/,
  );
  assert.equal(reloaded, false);
});

test('Settings Danger Zone wires EraseAllDataModal with typed confirmation and cloud safety notice', () => {
  const settings = readFileSync('src/pages/settings.tsx', 'utf8');
  const modal = readFileSync('src/components/settings/EraseAllDataModal.tsx', 'utf8');
  const localDb = readFileSync('src/lib/storage/localDatabase.ts', 'utf8');

  assert.match(settings, /EraseAllDataModal/);
  assert.match(settings, /Erase All Data &amp; Start Fresh/);
  assert.match(modal, /isEraseConfirmationValid/);
  assert.match(modal, /not deleted/);
  assert.match(localDb, /export async function closeLocalDatabase/);
});
