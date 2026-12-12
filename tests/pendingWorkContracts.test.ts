import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(path, 'utf8');

test('Focus queue picker restores its previous focus target and exposes keyboard task range selection', () => {
  const picker = read('src/components/focus/FocusTaskPicker.tsx');
  assert.match(picker, /returnFocusElement\.current = activeElement/);
  assert.match(picker, /if \(element\?\.isConnected[\s\S]*element\.focus\(/);
  assert.doesNotMatch(picker, /onCloseAutoFocus=\{event => \{ event\.preventDefault\(\); optionsTrigger\.current\?\.focus/);
  assert.match(picker, /data-focus-picker-item="Tasks"/);
  assert.match(picker, /keyboardRangeRef\.current/);
  assert.match(picker, /Shift \+ ↑ \/ ↓/);
  assert.match(picker, /data-focus-kind-tab/);
});

test('Start Day waits for the configured time and requires a priority or explicit skip confirmation', () => {
  const home = read('src/pages/home.tsx');
  const lifecycle = read('src/utils/dayLifecycle.ts');
  const card = read('src/components/day/StartDayCard.tsx');
  const modal = read('src/components/day/StartDayModal.tsx');
  assert.match(home, /const shouldShowStartDayCard = phase === 'not_started_ready'/);
  assert.match(lifecycle, /\(!clockTodayRecord \|\| clockTodayRecord\.status === 'not_started'\) &&\s*!configuredStartHasPassed &&\s*!earlyStartUnlocked &&\s*yesterdayRecord\?\.status === 'closed'/);
  for (const source of [card, modal]) {
    assert.match(source, /selectedPriorities\.length === 0/);
    assert.match(source, /<ConfirmDialog/);
    assert.match(source, /Start without priorities/);
  }
});

test('Zen blackout remains mounted to fade out using opacity and is disabled for low-motion policies', () => {
  const immersion = read('src/components/focus/ImmersionDialog.tsx');
  assert.match(immersion, /!settings\.reduceMotion && !settings\.performanceMode/);
  assert.match(immersion, /transition-opacity duration-500/);
  assert.match(immersion, /opacity: zenBlackout \? 1 : 0/);
});

test('habit order reset clears persisted sortOrder copies and zero trend days do not render a filled activity bar', () => {
  const habits = read('src/hooks/useHabits.ts');
  const tracker = read('src/components/LoopHabitTracker.tsx');
  const analytics = read('src/components/habits/HabitAnalyticsPanel.tsx');
  assert.match(habits, /const resetHabitOrder:[\s\S]*await persistHabitsAndTemplates\(/);
  assert.match(tracker, />\s*Reset order\s*</);
  assert.match(analytics, /bar\.value > 0 \? 'rounded-t-sm bg-primary\/75' : 'border-t border-muted-foreground\/45 bg-muted\/40'/);
  assert.match(analytics, /height: `\$\{bar\.value\}%`, minHeight: bar\.value > 0 \? 3 : 1/);
});
