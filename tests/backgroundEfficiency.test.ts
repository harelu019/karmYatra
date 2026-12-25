import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('bakedGradient installs its documentElement MutationObserver lazily only while subscribed', () => {
  const source = readFileSync('src/utils/bakedGradient.ts', 'utf8');
  assert.match(source, /function ensureThemeObserver\(\)/);
  assert.match(source, /function teardownThemeObserverIfIdle\(\)/);
  assert.match(source, /ensureThemeObserver\(\);/);
  assert.match(source, /teardownThemeObserverIfIdle\(\);/);
  assert.doesNotMatch(source, /^if \(typeof window !== 'undefined' && typeof document !== 'undefined'\) \{/m);
});

test('background intervals pause or skip work when hidden and task rows reuse stable empty arrays', () => {
  const tasks = readFileSync('src/hooks/useTasks.ts', 'utf8');
  const gcal = readFileSync('src/hooks/useGoogleCalendarSync.ts', 'utf8');
  const inspiration = readFileSync('src/components/focus/BreakInspiration.tsx', 'utf8');
  const pin = readFileSync('src/components/PINModal.tsx', 'utf8');
  const row = readFileSync('src/components/tasks/TaskRowBody.tsx', 'utf8');
  const inspector = readFileSync('src/components/today/TaskInspectorDrawer.tsx', 'utf8');

  assert.match(tasks, /document\.visibilityState === 'hidden'/);
  assert.match(tasks, /task\.deletedAt && !task\.purged/);
  assert.match(gcal, /if \(document\.visibilityState === 'hidden' \|\| !navigator\.onLine/);
  assert.match(inspiration, /if \(!expanded \|\| reduced \|\| !foreground \|\| value\.images\.length < 2\) return;/);
  assert.match(pin, /if \(!isOpen \|\| !lockedUntil\) return;/);
  assert.match(row, /EMPTY_CHECKLIST/);
  assert.match(inspector, /useMemo\(\(\) => currentTask\?\.subtasks \?\? \[\], \[currentTask\?\.subtasks\]\)/);
});
