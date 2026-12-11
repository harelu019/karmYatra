import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { mockIPC, clearMocks } from '@tauri-apps/api/mocks';
import { retainAcceptedAlerts } from '../src/lib/alerts/handoff';
import { NativeAlertExecutor } from '../src/lib/alerts/nativeExecutor';
import { applyAlertPolicy, type AlertFact } from '../src/lib/alerts/planner';
import { DEFAULT_SETTINGS } from '../src/lib/settingsRegistry';
import { AlertWebStore } from '../src/lib/alerts/web/store';
import type { AlertInput, AlertRow } from '../src/lib/alerts/model';

const settings = DEFAULT_SETTINGS;
const ready = { tasksLoading:false, calendarLoading:false, remoteLoading:false };
function makeFact(id: string, category: AlertInput['category']): AlertFact {
  return {id, category, route:'/focus', title:'Reminder', body:'', fireAt:1000};
}
function row(fact: AlertFact, status: AlertRow['status']): AlertRow {
  return {...applyAlertPolicy(fact, settings)!, status, updatedAt:1000, audio:'not-requested', banner:'not-requested'};
}

test('nested snoozes survive independent source hydration and an authoritative deletion cancels the whole chain', async () => {
  const db = new AlertWebStore('handoff', new IDBFactory());
  try {
    const root = row(makeFact('task:one', 'task'), 'snoozed');
    await db.reconcile('workspace', [root], 0);
    const first = await db.snooze('workspace', root.id, 4000, 1000);
    assert.ok(first);
    const second = await db.snooze('workspace', first.id, 7000, 4000);
    assert.ok(second);
    const rows: AlertRow[] = [root, {...root,id:first.id,parentId:root.id}, {...root,id:second.id,parentId:first.id,status:'armed'}];
    const proposed = new Map<string, AlertInput>();
    retainAcceptedAlerts(proposed, rows, [], settings, {...ready,tasksLoading:true});
    assert.deepEqual([...proposed.keys()], [root.id]);
    await db.reconcile('workspace', [...proposed.values()], 4500);
    assert.equal((await db.get('workspace',second.id))?.status, 'armed');
    proposed.clear();
    retainAcceptedAlerts(proposed, rows, [], settings, ready);
    await db.reconcile('workspace', [...proposed.values()], 5000);
    assert.equal(await db.claim('workspace', second.id, 'new-tab', 3000, 7000), null);
    assert.equal((await db.get('workspace',second.id))?.status, 'cancelled');
  } finally { await db.close(); }
});

test('a missing cloud snapshot while offline preserves only passive timer facts until server reconciliation', () => {
  const local = row(makeFact('local', 'focus'), 'armed');
  const remote = row({...makeFact('remote', 'focus'), remoteTimer:true}, 'armed');
  const calendar = row(makeFact('meeting', 'calendar'), 'armed');
  const retained = new Map<string, AlertInput>();
  retainAcceptedAlerts(retained,[local,remote,calendar],[],settings,{...ready,remoteLoading:true});
  assert.deepEqual([...retained.keys()], ['remote']);
  retained.clear();
  retainAcceptedAlerts(retained,[local,remote,calendar],[],settings,ready);
  assert.equal(retained.size,0);
});

test('rolling Flow preserves an active milestone while the same interval runs and cancels on policy, interval or session change', () => {
  const active = row(makeFact('flow:session:10:1','flow'),'active');
  const later = makeFact('flow:session:10:3','flow');
  for (const [fact, expected] of [
    [later,true], [{...later,id:'flow:session:15:2'},false], [{...later,id:'flow:other:10:3'},false],
    [{...later,override:{enabled:false}},false],
  ] as const) {
    const inputs = new Map<string,AlertInput>();
    retainAcceptedAlerts(inputs,[active],[fact],settings,ready);
    assert.equal(inputs.has(active.id),expected);
  }
});

test('recovered desktop Stop uses the persisted epoch before hydration and a workspace switch fences Snooze', async () => {
  Object.defineProperty(globalThis,'window',{value:{crypto:globalThis.crypto},configurable:true});
  let namespace = 'original';
  const actions: string[] = [];
  mockIPC((command, args) => {
    if (command === 'get_native_alert_epoch') return 12;
    if (command === 'get_native_alert_namespace') return namespace;
    if (command === 'acknowledge_native_alert') {
      assert.deepEqual(args, {namespace:'original',epoch:12,id:'recovered'});
      actions.push(command);
      return;
    }
    throw new Error('Unexpected IPC ' + command);
  }, {shouldMockEvents:true});
  const executor = new NativeAlertExecutor(namespace, () => {}, error => { throw error; });
  try {
    await executor.acknowledge('recovered');
    namespace = 'replacement';
    await assert.rejects(executor.snooze('recovered',5), /another workspace/);
    assert.deepEqual(actions,['acknowledge_native_alert']);
  } finally { executor.dispose(); await new Promise(resolve => setImmediate(resolve)); clearMocks(); }
});

test('rollback keeps Stop terminal and the latest snooze deadline regardless of journal read order', async () => {
  const {updateRollbackLedger} = await import('../src/lib/alerts/legacyLedger');
  const root = row(makeFact('focus:block:end:300','focus'),'snoozed');
  const pending = {...root,parentId:root.id,id:'postponed',status:'armed' as const,fireAt:6000};
  const legacyId = 'focus:block:end';
  const entries = { [legacyId]: { status:'pending', fireAt:1000, updatedAt:0 } };
  assert.equal(updateRollbackLedger(entries,[pending,root]),true);
  assert.equal(entries[legacyId].status,'snoozed');
  assert.equal(entries[legacyId].fireAt,6000);
  const stopped = {...pending,status:'acknowledged' as const,updatedAt:6001};
  assert.equal(updateRollbackLedger(entries,[root,stopped]),true);
  assert.equal(entries[legacyId].status,'delivered');
  assert.equal(updateRollbackLedger(entries,[root,pending]),false);
  const db = new AlertWebStore('rollback',new IDBFactory());
  try {
    await db.migrateLegacy('workspace',entries,7000);
    assert.equal((await db.list('workspace')).length,0);
  } finally { await db.close(); }
});
