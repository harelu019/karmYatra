import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { AlertWebStore, type WebAlertRecord } from '../src/lib/alerts/web/store';

const record = (id: string): WebAlertRecord => ({ id, namespace: 'account', dueAt: 100, status: 'armed', revision: 1, updatedAt: 100 });
test('competing tabs claim an occurrence and installation lease atomically', async () => {
  const factory = new IDBFactory(); const a = new AlertWebStore('test', factory); const b = new AlertWebStore('test', factory);
  await a.put(record('alarm'));
  const owners = await Promise.all([a.owner('account','a',100,100), b.owner('account','b',100,100)]);
  assert.equal(owners.filter(Boolean).length, 1);
  const claims = await Promise.all([a.claim('account','alarm','a',100,100), b.claim('account','alarm','b',100,100)]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.ok(await b.claim('account','alarm','b',100,201));
  await a.close(); await b.close();
});
test('acknowledge fences late channel results and snooze is a distinct durable occurrence', async () => {
  const db = new AlertWebStore('test', new IDBFactory()); await db.put(record('alarm'));
  await db.claim('account','alarm','a',1000,100); await db.acknowledge('account','alarm',101);
  assert.equal(await db.updateChannels('account','alarm','a',{audio:'running'},102), false);
  assert.equal(await db.put(record('alarm')), false);
  await db.put(record('other')); const snooze = await db.snooze('account','other',1000,200);
  assert.ok(snooze); assert.notEqual(snooze.id, 'other'); assert.equal((await db.get('account','other'))?.status,'snoozed');
  assert.equal((await db.get('account',snooze.id))?.status,'armed'); assert.equal(await db.snooze('account','other',1100,200),null);
  await db.close();
});
test('legacy delivered records cannot replay and snoozes migrate once', async () => {
  const db = new AlertWebStore('test', new IDBFactory());
  const entries = { first: {status:'delivered',fireAt:100}, second: {status:'snoozed',snoozedUntil:1000} };
  await db.migrateLegacy('account',entries,200); await db.migrateLegacy('account',entries,200);
  assert.equal((await db.get('account','first'))?.status,'acknowledged');
  assert.equal((await db.get('account','second:snooze:legacy'))?.dueAt,1000);
  assert.equal((await db.list('account')).length,3); await db.close();
});

test('atomic reconciliation cancels obsolete work and preserves legacy delivered identities', async () => {
  const db = new AlertWebStore('test', new IDBFactory());
  const make = (id: string, fireAt: number) => ({ id, fireAt, expiresAt: fireAt + 5000, category: 'focus' as const, title:'Focus', body:'', route:'/focus', soundMode:'chime' as const, soundVolume:.5, chimePreset:'school_bell', rampSeconds:0, systemNotification:false, attention:false, fullscreen:false, privateBanner:false });
  await db.migrateLegacy('account', { 'focus:session:focus:1:end': { status:'delivered', fireAt:1000 } }, 500);
  await db.reconcile('account', [make('focus:session:focus:1:end:60',1000), make('new',2000)],500);
  assert.equal((await db.get('account','focus:session:focus:1:end:60'))?.status,'acknowledged');
  await db.reconcile('account',[],600);
  assert.equal((await db.get('account','new'))?.status,'cancelled');
  assert.equal(await db.claim('account','new','owner',100,2000),null);
  await db.reconcile('account',[make('new',2000)],700);
  assert.equal((await db.get('account','new'))?.status,'armed');
  await db.close();
});

test('an armed routine missed during sleep expires once, while enabling routines omits old unarmed dates', async () => {
  const db = new AlertWebStore('missed',new IDBFactory());
  const input = {id:'routine:today',category:'routine' as const,fireAt:1000,expiresAt:2000,title:'Plan',body:'',route:'/',
    soundMode:'silent' as const,soundVolume:0,chimePreset:'school_bell',rampSeconds:0,systemNotification:true,attention:false,fullscreen:false,privateBanner:false};
  try {
    await db.reconcile('account',[input],0);
    await db.reconcile('account',[input,{...input,id:'routine:yesterday'}],3000);
    assert.equal(await db.get('account','routine:yesterday'),undefined);
    assert.equal(await db.expireIfDue('account',input.id,3000,0),true);
    assert.equal(await db.expireIfDue('account',input.id,3001,0),false);
    assert.equal((await db.get('account',input.id))?.status,'expired');
    await db.acknowledge('account',input.id,3100);
    await db.reconcile('account',[input],3200);
    assert.equal((await db.get('account',input.id))?.status,'acknowledged');
  } finally { await db.close(); }
});
