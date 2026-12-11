import 'fake-indexeddb/auto';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, getDoc, setDoc, writeBatch, FieldPath, arrayUnion } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';
import { collectHistoricalHabits, resolveHabitLibrary } from '../src/utils/habitLibrary';
Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
const app = initializeApp({ projectId: 'habit-library-test' }, 'habit-library-test');
const db = getFirestore(app);
after(() => deleteApp(app));

test('rapid creations append day placements and merge separate persistent definitions atomically', async () => {
  const day = doc(db, 'users', LOCAL_WORKSPACE_UID, 'dailyHabits', '2026-11-12');
  const catalog = doc(db, 'users', LOCAL_WORKSPACE_UID, 'habitTemplates', 'main');
  await setDoc(day, { date: '2026-11-12', segments: [{ id: 'keep-me', habits: [] }], allDayHabits: [] });
  const habits = ['first', 'second'].map(id => ({ id, name: id, type: 'checkmark' }));
  await Promise.all(habits.map(habit => {
    const batch = writeBatch(db);
    batch.set(day, { allDayHabits: arrayUnion(habit) }, { merge: true });
    batch.set(catalog, { habitDefinitions: { [habit.id]: habit } }, { merge: true });
    return batch.commit();
  }));
  const savedDay = (await getDoc(day)).data()!;
  const definitions = (await getDoc(catalog)).data()!.habitDefinitions;
  assert.equal(savedDay.allDayHabits.length, 2);
  assert.equal(savedDay.segments[0].id, 'keep-me');
  assert.deepEqual(Object.keys(definitions).sort(), ['first', 'second']);
  const batch = writeBatch(db);
  batch.update(catalog, new FieldPath('habitDefinitions', 'first'), { ...habits[0], deletedAt: 'now' });
  await batch.commit();
  const library = resolveHabitLibrary(collectHistoricalHabits([savedDay]), [], (await getDoc(catalog)).data()!.habitDefinitions);
  assert.deepEqual(library.map(habit => habit.id), ['second']);
  assert.equal((await getDoc(day)).data()!.allDayHabits.length, 2, 'deletion tombstones do not rewrite historical days');
});
