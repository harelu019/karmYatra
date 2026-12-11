import { buildCalendarAlertPlan, emptyCalendarAlertPreferences } from '../src/lib/alerts/sources/calendar';
import type { CalendarEvent } from '../src/hooks/useCalendarEvents';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { AlertWebStore } from '../src/lib/alerts/web/store';
import { WebAlertExecutor, revokeWebWorkspace } from '../src/lib/alerts/web/executor';
import type { AlertInput } from '../src/lib/alerts/model';
import { webAlertAudio } from '../src/lib/alerts/web/audio';
import { applyAlertPolicy, scheduledFacts, timerFacts } from '../src/lib/alerts/planner';
import { DEFAULT_SETTINGS } from '../src/lib/settingsRegistry';
import { chillAlertId, chillClockDisplay, finishStoredChill, formatChillOvertime, readActiveChill } from '../src/utils/chillTime';
import type { ActiveChill, ChillSession } from '../src/types/chill';

const alarm = (overrides: Partial<AlertInput> = {}): AlertInput => ({ id:'focus:1', category:'focus', title:'Focus', body:'Done', route:'/focus', fireAt:1000, expiresAt:100000, soundMode:'alarm', soundVolume:.5, chimePreset:'school_bell', rampSeconds:0, systemNotification:true, attention:false, fullscreen:false, privateBanner:false, ...overrides });
const wait = () => new Promise<void>(resolve => setTimeout(resolve, 2));
async function settle(executor: WebAlertExecutor) { for (let n=0;n<100;n++) { await wait(); if (!(executor as any).busy) return; } throw Error('executor did not settle'); }
async function tick(executor: WebAlertExecutor) { await settle(executor); await (executor as any).tick(); await settle(executor); }
function setup() {
  Object.defineProperty(globalThis, 'BroadcastChannel', {value: undefined, configurable:true, writable:true});
  Object.defineProperty(globalThis, 'localStorage', {value:{getItem:()=>null}, configurable:true});
  const win = new EventTarget(); const doc = new EventTarget() as EventTarget & {visibilityState: string}; doc.visibilityState = 'visible';
  Object.defineProperty(globalThis, 'window', {value:win, configurable:true});
  Object.defineProperty(globalThis, 'document', {value:doc, configurable:true});
  return {win,doc};
}
function fakeAudio() {
  const events: string[] = [];
  return { events, audio: { ready: true, activate: async () => true, start: () => {events.push('start'); return 'running' as const;}, stop: () => {events.push('stop');} } as unknown as typeof webAlertAudio };
}

test('transient banners retry with backoff without replaying audio; acknowledgement fences retries', async () => {
  setup(); const factory = new IDBFactory(); const store = new AlertWebStore('retry',factory); let now=0, calls=0; const sound = fakeAudio();
  const ex = new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store,audio:sound.audio,now:()=>now,sendBanner:async()=>{calls++; return calls<3 ? 'failed' : 'accepted';}});
  await ex.reconcile([alarm()]); await settle(ex); now=1000; await tick(ex);
  assert.equal(calls,1); assert.equal((await store.get('ns','focus:1'))?.nextBannerAt,2000);
  now=2000; await tick(ex); assert.equal(calls,2); assert.equal((await store.get('ns','focus:1'))?.nextBannerAt,5000);
  now=5000; await tick(ex); assert.equal(calls,3); assert.equal((await ex.read())[0].banner,'accepted'); assert.equal(sound.events.filter(e=>e==='start').length,1);
  await ex.acknowledge('focus:1'); now=20000; await tick(ex); assert.equal(calls,3); ex.dispose();
});

test('blocked banners are not retried, quiet and pause suppress audio, and removal cancels snooze ancestry', async () => {
  setup(); const store = new AlertWebStore('policy',new IDBFactory()); let now=0, calls=0; const sound=fakeAudio();
  const ex = new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store,audio:sound.audio,now:()=>now,sendBanner:async()=>{calls++;return 'blocked';}});
  await ex.reconcile([alarm(),alarm({id:'paused',paused:true}),alarm({id:'quiet',quietHours:{start:'00:00',end:'23:59'}})]); await settle(ex);
  now=1000; await tick(ex); assert.equal(calls,1); assert.equal((await store.get('ns','paused'))?.status,'paused'); assert.equal((await store.get('ns','quiet'))?.status,'quiet-hours');
  await ex.snooze('focus:1',1); let child=(await ex.read()).find(row=>row.parentId==='focus:1')!; assert.ok(child);
  now=61000; await tick(ex); await ex.snooze(child.id,1); const grandchild=(await ex.read()).find(row=>row.parentId===child.id)!; assert.ok(grandchild);
  await ex.reconcile([]); assert.equal((await store.get('ns',grandchild.id))?.status,'cancelled'); now=200000; await tick(ex); assert.equal(calls,2); ex.dispose();
});

test('a yielded or expired owner releases a continuous alarm to another executor', async () => {
  const {doc} = setup(); const factory=new IDBFactory(); let now=0; const aSound=fakeAudio(), bSound=fakeAudio();
  const a=new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store:new AlertWebStore('handoff',factory),audio:aSound.audio,now:()=>now,sendBanner:async()=> 'accepted'});
  const b=new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store:new AlertWebStore('handoff',factory),audio:bSound.audio,now:()=>now,sendBanner:async()=> 'accepted'});
  await a.reconcile([alarm({systemNotification:false})]); await b.reconcile([alarm({systemNotification:false})]); await settle(a); await settle(b);
  now=1000; await tick(a); assert.equal(aSound.events.filter(e=>e==='start').length,1);
  doc.visibilityState='hidden'; (a as any).visibility(); await wait(); await wait(); doc.visibilityState='visible';
  await tick(b); assert.equal(bSound.events.filter(e=>e==='start').length,1); assert.ok(aSound.events.includes('stop'));
  // Let B's leases expire without a renewal; A can recover the same active alarm.
  now=10000; (a as any).yieldUntil=0; await tick(a); assert.equal(aSound.events.filter(e=>e==='start').length,2);
  await tick(b); assert.ok(bSound.events.includes('stop'));
  a.dispose(); b.dispose();
});

test('stop while banner submission is pending fences late success and prevents retries', async () => {
  setup(); const store = new AlertWebStore('stop-race',new IDBFactory()); let now=0, resolveBanner!: (value: 'accepted') => void, started=false; const sound=fakeAudio();
  const ex=new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store,audio:sound.audio,now:()=>now,sendBanner:()=>{ started=true; return new Promise(resolve=>{resolveBanner=resolve;}); }});
  await ex.reconcile([alarm()]); await settle(ex); now=1000; void (ex as any).tick();
  for (let i=0;i<100 && !started;i++) await wait(); assert.equal(started,true);
  assert.equal((await store.get('ns','focus:1'))?.audio,'running');
  await ex.acknowledge('focus:1'); resolveBanner('accepted'); await settle(ex);
  const row=await store.get('ns','focus:1'); assert.equal(row?.status,'acknowledged'); assert.notEqual(row?.banner,'accepted'); assert.equal(row?.nextBannerAt,undefined); assert.ok(sound.events.includes('stop'));
  ex.dispose();
});

test('claim uses current policy rather than an earlier list snapshot', async () => {
  setup(); const store=new AlertWebStore('stale',new IDBFactory()); let now=0; const sound=fakeAudio();
  const ex=new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store,audio:sound.audio,now:()=>now,sendBanner:async()=> 'accepted'});
  const original=store.claim.bind(store); let changed=false;
  store.claim=async (...args) => { if (!changed) { changed=true; await store.reconcile('ns',[alarm({soundMode:'silent',systemNotification:false})],now); } return original(...args); };
  await ex.reconcile([alarm()]); await settle(ex); now=1000; await tick(ex);
  assert.equal(sound.events.filter(e=>e==='start').length,0); assert.equal((await store.get('ns','focus:1'))?.audio,'not-requested'); ex.dispose();
});

test('a blocked owner releases the alert to an audio-ready tab', async () => {
  setup(); const factory=new IDBFactory(); let now=0; const good=fakeAudio(); let blockedStarts=0;
  const blocked={ ready:false, activate:async()=>false, start:()=>{blockedStarts++;return 'blocked' as const;}, stop:()=>{} } as unknown as typeof webAlertAudio;
  const a=new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store:new AlertWebStore('ready',factory),audio:blocked,now:()=>now,sendBanner:async()=> 'accepted'});
  const b=new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store:new AlertWebStore('ready',factory),audio:good.audio,now:()=>now,sendBanner:async()=> 'accepted'});
  await a.reconcile([alarm({systemNotification:false})]); await b.reconcile([alarm({systemNotification:false})]); await settle(a); await settle(b);
  now=1000; await tick(a); assert.equal(blockedStarts,1); await tick(b); assert.equal(good.events.filter(e=>e==='start').length,1);
  a.dispose(); b.dispose();
});

test('revoke fences stale tabs while a fresh session can arm new work', async () => {
  setup(); const factory=new IDBFactory(); let now=0; const sound=fakeAudio();
  const a=new WebAlertExecutor('ns',()=>{},()=>{},{store:new AlertWebStore('revoke',factory),audio:sound.audio,now:()=>now});
  const b=new WebAlertExecutor('ns',()=>{},()=>{},{store:new AlertWebStore('revoke',factory),audio:fakeAudio().audio,now:()=>now});
  await a.reconcile([alarm()]); await b.reconcile([alarm()]); await settle(a); await settle(b); await a.revoke();
  await assert.rejects(b.reconcile([alarm({id:'new'})]),/revoked/); now=1000; await tick(b); assert.equal(sound.events.filter(e=>e==='start').length,0);
  const c=new WebAlertExecutor('ns',()=>{},()=>{},{store:new AlertWebStore('revoke',factory),audio:fakeAudio().audio,now:()=>now});
  await c.reconcile([alarm({id:'new',fireAt:2000})]); assert.equal((await c.read()).find(r=>r.id==='new')?.status,'armed');
  a.dispose(); b.dispose(); c.dispose();
});

test('overlapping chimes share one mix and a continuous alarm takes priority', async () => {
  setup(); const store=new AlertWebStore('mix',new IDBFactory()); let now=0; const sound=fakeAudio();
  const ex=new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store,audio:sound.audio,now:()=>now});
  const inputs=[alarm({id:'a',soundMode:'chime',systemNotification:false}),alarm({id:'b',soundMode:'chime',systemNotification:false})];
  await ex.reconcile(inputs); await settle(ex); now=1000; await tick(ex); assert.equal(sound.events.filter(e=>e==='start').length,1);
  await ex.reconcile([...inputs,alarm({id:'c',soundMode:'alarm',systemNotification:false})]); await settle(ex); await tick(ex);
  assert.equal(sound.events.filter(e=>e==='start').length,2); await ex.acknowledge('c'); assert.ok(sound.events.includes('stop')); ex.dispose();
});

test('retries stop after the bounded attempt count and never repeat the audio', async () => {
  setup(); const store = new AlertWebStore('bounded',new IDBFactory()); let now=0, calls=0; const sound=fakeAudio();
  const ex=new WebAlertExecutor('ns',()=>{},e=>{throw e;},{store,audio:sound.audio,now:()=>now,sendBanner:async()=>{calls++;return 'failed';}});
  await ex.reconcile([alarm()]); await settle(ex);
  for (const time of [1000,2000,5000,8000,11000,15000,18000,22000,26000,30000]) {now=time; await tick(ex);}
  assert.equal(calls,4); assert.equal((await store.get('ns','focus:1'))?.nextBannerAt,undefined); assert.equal(sound.events.filter(e=>e==='start').length,1); ex.dispose();
});

test('standalone namespace revocation commits before broadcasting', async () => {
  setup(); const factory=new IDBFactory(); Object.defineProperty(globalThis,'indexedDB',{value:factory,configurable:true});
  const store=new AlertWebStore(); await store.put({id:'x',namespace:'ns',dueAt:100,status:'armed',revision:0,updatedAt:0});
  let messages=0; class Channel { postMessage() { messages++; } close() {} }
  Object.defineProperty(globalThis,'BroadcastChannel',{value:Channel,configurable:true});
  await revokeWebWorkspace('ns'); assert.equal(messages,1); assert.equal((await store.get('ns','x'))?.status,'cancelled'); assert.equal(await store.generation('ns'),1); await store.close();
});

test('a new tab recovers a continuous alarm after the previous owner crashed between claim and playback', async () => {
  setup();
  const store = new AlertWebStore('claim-crash', new IDBFactory());
  const sound = fakeAudio();
  const input = alarm();
  await store.reconcile('ns',[input],0);
  await store.claim('ns',input.id,'crashed',500,1000);
  const executor = new WebAlertExecutor('ns',()=>{},error=>{throw error;},{
    store, audio:sound.audio, now:()=>2000, sendBanner:async()=>assert.fail('Uncertain prior banner must not be submitted twice'),
  });
  try {
    await executor.reconcile([input]);
    await tick(executor);
    assert.equal(sound.events.filter(event=>event==='start').length,1);
    const recovered = await store.get('ns',input.id);
    assert.equal(recovered?.audio,'running');
    assert.equal(recovered?.banner,'unknown');
    await executor.acknowledge(input.id);
    assert.equal((await store.get('ns',input.id))?.status,'acknowledged');
  } finally { executor.dispose(); }
});

test('standalone countdown keeps one original overtime origin through late dismissal, repeated snoozes and restart', async () => {
  const { doc } = setup();
  const factory = new IDBFactory();
  const session: ActiveChill = { id: 'restored', mode: 'countdown', startedAt: 1123, durationSeconds: 5,
    chime: true, notification: false, notes: '' };
  const deadline = 6123;
  const stored = new Map([['active', JSON.stringify(session)]]);
  const storage = { getItem: (key: string) => stored.get(key) ?? null, removeItem: (key: string) => { stored.delete(key); } };
  const getChill = () => readActiveChill(storage.getItem('active'));
  const rootId = chillAlertId('ns', session)!;
  const plan = (now: number) => timerFacts('ns', null, getChill(), DEFAULT_SETTINGS, now)
    .map(fact => ({ ...applyAlertPolicy(fact, DEFAULT_SETTINGS)!, soundMode: 'alarm' as const, systemNotification: false }));
  const log: ChillSession[] = [];
  const accepted = fakeAudio();
  let now = session.startedAt;
  const create = () => new WebAlertExecutor('ns', () => {}, cause => { throw cause; }, {
    store: new AlertWebStore('standalone-overtime', factory), audio: accepted.audio, now: () => now,
    accepts: input => input.id === chillAlertId('ns', getChill()),
  });
  let executor = create();
  const active = async () => (await executor.read()).find(row => row.status === 'active');
  const pendingSnooze = async () => (await executor.read()).find(row => row.status === 'armed' && row.parentId);
  try {
    const originalPlan = plan(now);
    await executor.reconcile(originalPlan);
    await settle(executor);
    now = deadline;
    await tick(executor);
    assert.equal((await active())?.timerContext?.breakDeadline, deadline);
    assert.equal((await active())?.timerContext?.breakDurationSeconds, 5);
    assert.equal(chillClockDisplay(getChill()!, now).text, '00:05 + 00:00');

    now += 37_000;
    assert.equal(formatChillOvertime((await active())!.timerContext!.breakDeadline!, now), '+00:37');
    await executor.snooze(rootId, 1);
    let next = (await pendingSnooze())!;
    assert.equal(next.fireAt, now + 60_000);
    assert.equal(next.timerContext?.breakDeadline, deadline);

    // A new executor and a visible tab recover from stored timer and alarm state.
    doc.visibilityState = 'hidden';
    executor.dispose();
    executor = create();
    now = next.fireAt + 500;
    doc.visibilityState = 'visible';
    await executor.reconcile(plan(now));
    await tick(executor);
    assert.equal((await active())?.id, next.id);
    assert.equal(chillClockDisplay(getChill()!, now).text, '00:05 + 01:37');
    now += 12_000;
    await executor.snooze(next.id, 5);
    next = (await pendingSnooze())!;
    assert.equal(next.fireAt, now + 300_000);
    assert.equal(next.timerContext?.breakDeadline, deadline);
    now = next.fireAt;
    await tick(executor);
    assert.equal((await active())?.id, next.id);
    now += 27_000;
    await executor.acknowledge(next.id);
    await tick(executor);
    assert.equal(await active(), undefined);
    assert.equal(chillClockDisplay(getChill()!, now).text, '00:05 + 07:16');
    assert.equal(log.length, 0);
    assert.ok(accepted.events.includes('stop'));

    const saved = finishStoredChill(storage, 'active', now, record => { log.push(record); }, session.id);
    assert.equal(saved?.durationSeconds, 441);
    assert.equal(finishStoredChill(storage, 'active', now, record => { log.push(record); }, session.id), undefined);
    assert.deepEqual(log.map(record => record.id), [session.id]);
    await executor.reconcile(originalPlan);
    assert.equal((await executor.read()).some(row => row.status === 'armed' || row.status === 'active'), false);
  } finally { executor.dispose(); }
});

test('ending before a pending snooze or first ring cancels it even if a tab submits an old plan', async () => {
  setup();
  const store = new AlertWebStore('standalone-end', new IDBFactory());
  const sound = fakeAudio();
  let now = 0;
  let current = 'ns:chill:countdown';
  const first = alarm({ id: current, category: 'breakCountdown', timerContext: { breakDeadline: 1000 }, systemNotification: false });
  const executor = new WebAlertExecutor('ns', () => {}, cause => { throw cause; }, {
    store, audio: sound.audio, now: () => now, accepts: input => input.id === current,
  });
  try {
    await executor.reconcile([first]);
    await settle(executor);
    now = first.fireAt;
    await tick(executor);
    await executor.snooze(first.id, 1);
    const child = (await executor.read()).find(row => row.parentId === first.id)!;
    now += 5000;
    current = '';
    await executor.snooze(child.id, 1);
    assert.equal((await executor.read()).some(row => row.parentId === child.id), false);
    await executor.reconcile([first]);
    assert.equal((await store.get('ns', child.id))?.status, 'cancelled');
    now = child.fireAt + 1000;
    await tick(executor);
    assert.equal(sound.events.filter(event => event === 'start').length, 1);
    const beforeDeadline = { ...first, id: 'ns:chill:new', fireAt: now + 5000, expiresAt: now + 20_000 };
    current = beforeDeadline.id;
    await executor.reconcile([beforeDeadline]);
    current = '';
    await executor.reconcile([beforeDeadline]);
    assert.equal((await store.get('ns', beforeDeadline.id))?.status, 'cancelled');
    await executor.reconcile([beforeDeadline]);
    assert.equal((await store.get('ns', beforeDeadline.id))?.status, 'cancelled');
  } finally { executor.dispose(); }
});

test('crossing into quiet hours stops a previously started alarm before renewing its lease', async () => {
  setup();
  const store = new AlertWebStore('ringing-quiet', new IDBFactory());
  const sound = fakeAudio();
  let now = new Date(2026, 10, 23, 21, 59, 58).getTime();
  const start = now;
  const executor = new WebAlertExecutor('ns', () => {}, error => { throw error; }, { store, audio: sound.audio, now: () => now });
  try {
    await executor.reconcile([alarm({ fireAt: start + 1000, expiresAt: start + 60_000, systemNotification: false,
      quietHours: { start: '22:00', end: '07:00' } })]);
    now = start + 1000;
    await tick(executor);
    assert.deepEqual(sound.events, ['start']);
    now = start + 2000;
    await tick(executor);
    assert.deepEqual(sound.events, ['start', 'stop']);
    assert.equal((await store.get('ns', 'focus:1'))?.status, 'quiet-hours');
  } finally { executor.dispose(); }
});

test('web and installed-PWA plans deliver the rescheduled calendar event, task, and Break exactly once', async () => {
  setup();
  const namespace = 'release-workspace';
  const start = new Date(2026, 10, 23, 10, 0).getTime();
  let now = start;
  const banners: { route?: string; title: string; taskId?: string; namespace?: string }[] = [];
  const settings = {
    ...DEFAULT_SETTINGS, taskRemindersEnabled: true, routineRemindersEnabled: false,
    backupReminderEnabled: false, weeklyReviewEnabled: false, notificationsEnabled: true, alertSystemNotification: true,
  };
  const event: CalendarEvent = {
    id: 'school', title: 'School meeting', dateId: '2026-11-23', startTime: '10:12', endTime: '10:30',
    createdAt: new Date(start).toISOString(), source: 'manual',
  };
  const task = {
    id: 'physics', title: 'Physics practice', dateId: event.dateId, scheduledTime: '10:08', reminderMinutesBefore: 5 as const,
    createdAt: event.createdAt, status: 'pending' as const, segmentId: '', segmentName: '',
  };
  const chill: ActiveChill = {
    id: 'break-one', startedAt: start, durationSeconds: 120, mode: 'countdown',
    notes: '', chime: true, notification: true,
  };
  const plan = (entry: CalendarEvent) => {
    const preferences = emptyCalendarAlertPreferences();
    preferences.sources.manual = true;
    const facts = [
      ...timerFacts(namespace, null, chill, settings, now),
      ...scheduledFacts([task], settings, now, namespace, start),
      ...buildCalendarAlertPlan([entry], preferences, namespace).map(item => ({ ...item, category: 'calendar' as const })),
    ];
    return facts.flatMap(fact => {
      const input = applyAlertPolicy(fact, settings);
      return input ? [input] : [];
    });
  };
  const store = new AlertWebStore('release-integration', new IDBFactory());
  const executor = new WebAlertExecutor(namespace, () => {}, error => { throw error; }, {
    store, now: () => now, audio: fakeAudio().audio,
    sendBanner: async options => { banners.push(options); return 'accepted'; },
  });
  try {
    const original = plan(event);
    await executor.reconcile(original);
    const moved = { ...event, startTime: '10:14' };
    await executor.reconcile(plan(moved));
    for (const elapsed of [120_000, 180_000, 240_000, 270_000]) {
      now = start + elapsed;
      await tick(executor);
    }
    assert.equal(banners.length, 3);
    assert.ok(banners.every(item => item.namespace === namespace));
    assert.equal(banners.filter(item => item.route === '/focus?tab=break').length, 1);
    assert.equal(banners.filter(item => item.route === '/tasks' && item.taskId === task.id).length, 1);
    assert.equal(banners.filter(item => item.route === '/schedule?date=2026-11-23&event=school').length, 1);
    const oldEvent = original.find(item => item.category === 'calendar')!;
    assert.equal((await store.get(namespace, oldEvent.id))?.status, 'cancelled');
  } finally { executor.dispose(); }
});

test('an alarm worker wake during banner delivery runs the next due alert immediately afterward', async () => {
  const { win } = setup();
  const store = new AlertWebStore('worker-wake-while-busy', new IDBFactory());
  let now = 0;
  let releaseFirst: ((value: 'accepted') => void) | undefined;
  const shown: string[] = [];
  const executor = new WebAlertExecutor('ns', () => {}, error => { throw error; }, {
    store, now: () => now, audio: fakeAudio().audio,
    sendBanner: options => {
      shown.push(options.id!);
      return options.id === 'first' ? new Promise(resolve => { releaseFirst = resolve; }) : Promise.resolve('accepted');
    },
  });
  try {
    await executor.reconcile([alarm({ id: 'first', fireAt: 1000 }), alarm({ id: 'next', fireAt: 2000 })]);
    await settle(executor);
    now = 1000;
    win.dispatchEvent(new Event('karmyatra:alarms-due'));
    for (let i = 0; i < 100 && !releaseFirst; i++) await wait();
    assert.ok(releaseFirst);
    now = 2000;
    win.dispatchEvent(new Event('karmyatra:alarms-due'));
    releaseFirst('accepted');
    await settle(executor);
    assert.deepEqual(shown, ['first', 'next']);
  } finally { executor.dispose(); }
});
