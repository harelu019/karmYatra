import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

test('ResponsivePopup preserves Radix dialog lifecycle and accessibility primitives', () => {
  const shell = read('src/components/ui/ResponsivePopup.tsx');
  for (const primitive of ['Root', 'Portal', 'Title', 'Description', 'Close']) {
    assert.match(shell, new RegExp(`const ${primitive} = DialogPrimitive\\.${primitive}`));
  }
  assert.match(shell, /<DialogPrimitive\.Overlay[\s\S]*\{\.\.\.props\}/);
  assert.match(shell, /<DialogPrimitive\.Content[\s\S]*\{\.\.\.props\}/);
  assert.match(shell, /data-responsive-popup-content=/);
  assert.match(shell, /data-responsive-popup-overlay=/);
  assert.match(shell, /popupLayout = 'stage'/);
  assert.match(shell, /onCloseAutoFocus=\{event => \{[\s\S]*opener\.current/);
});

test('popup layouts cover mobile sheets, desktop sizing, fixed chrome, and 1/2/3-column breakpoints', () => {
  const css = read('src/components/ui/responsive-popup.css');
  assert.match(css, /data-responsive-popup-layout='standard'[\s\S]*?bottom: max\(/);
  assert.match(css, /@media \(min-width: 640px\)/);
  assert.match(css, /@media \(min-width: 960px\)/);
  assert.match(css, /@media \(min-width: 1280px\)/);
  assert.match(css, /\.responsive-popup-grid\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.responsive-popup-two-column\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /@media \(min-width: 640px\)[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(min-width: 960px\)[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(css, /backdrop-filter|filter:\s*blur|box-shadow/);
  assert.match(css, /\.responsive-popup-header,\s*\.responsive-popup-footer\s*\{[^}]*flex: 0 0 auto/);
  assert.match(css, /\.responsive-popup-body\s*\{[^}]*overflow-y: auto/);
  assert.match(css, /\.responsive-popup-body--contained\s*\{[^}]*overflow: hidden/);
});

test('all requested dialogs use the shared Radix shell and retain dialog titles', () => {
  const files = [
    'src/components/focus/FocusTaskPicker.tsx',
    'src/components/PINModal.tsx',
    'src/components/capture/CaptureDialog.tsx',
    'src/components/capture/GlobalQuickAddModal.tsx',
    'src/components/schedule/EventEditor.tsx',
    'src/components/focus/FocusRatingModal.tsx',
    'src/components/chill/BreakRatingModal.tsx',
    'src/components/focus/ImmersionDialog.tsx',
    'src/components/goal-calendar/GoalCalendarDialog.tsx',
    'src/components/goal-calendar/GoalCalendarExperience.tsx',
    'src/components/day/EveningReviewShell.tsx',
    'src/components/day/EndDayModal.tsx',
    'src/components/alerts/AlarmPanel.tsx',
  ];
  for (const path of files) {
    const source = read(path);
    assert.match(source, /ResponsivePopup/, `${path} must use the shared popup shell`);
    const accessibleTitle = /Dialog\.Title|<Dialog\.Title|ResponsivePopup\.Title/.test(source)
      || (path.endsWith('EndDayModal.tsx') && /<EveningReviewShell/.test(source));
    assert.ok(accessibleTitle, `${path} must keep an accessible title`);
  }
});

test('centered alarms keep their panel inside the full-viewport stage wrapper', () => {
  const alarm = read('src/components/alerts/AlarmPanel.tsx');
  const centeredAlarm = alarm.slice(alarm.indexOf('if (centered)'), alarm.indexOf('return (\n    <>'));
  assert.match(centeredAlarm, /popupLayout="stage"/);
  assert.match(centeredAlarm, /className="[^"]*fixed inset-0[^"]*items-center justify-center/);
  assert.match(centeredAlarm, /<div className="app-popup-surface ky-alarm-surface [^"]*w-\[min\(34rem,calc\(100vw-1\.5rem\)\)\]/);
  assert.doesNotMatch(centeredAlarm, /ky-alarm-surface[^\n]*fixed left-1\/2 top-1\/2/);
});

test('keyboard close, focus return, and nested-popup guards remain explicit', () => {
  const picker = read('src/components/focus/FocusTaskPicker.tsx');
  const pin = read('src/components/PINModal.tsx');
  const focusPicker = read('src/components/focus/FocusTaskPicker.tsx');
  const quickAdd = read('src/components/capture/GlobalQuickAddModal.tsx');
  const eventEditor = read('src/components/schedule/EventEditor.tsx');
  const eveningReview = read('src/components/day/EveningReviewShell.tsx');
  const immersion = read('src/components/focus/ImmersionDialog.tsx');

  assert.match(picker, /onEscapeKeyDown/);
  assert.match(picker, /onCloseAutoFocus[\s\S]*returnFocusElement\.current/);
  assert.doesNotMatch(picker, /onCloseAutoFocus=\{event => \{ event\.preventDefault\(\); optionsTrigger\.current\?\.focus/);
  assert.match(pin, /e\.key === 'Escape'[\s\S]*onClose\(\)/);
  assert.match(pin, /onCloseAutoFocus[\s\S]*opener\.current\.focus/);
  assert.match(focusPicker, /returnFocusTo=\{createTaskTrigger\.current\}/);
  assert.match(focusPicker, /onCloseAutoFocus[\s\S]*createTaskTrigger\.current/);
  assert.match(quickAdd, /returnFocusTo=\{opener\.current\}/);
  assert.match(eventEditor, /onEscapeKeyDown=\{e => \{ if \(busy\.current\) e\.preventDefault\(\); \}\}/);
  assert.match(eventEditor, /onCloseAutoFocus[\s\S]*opener\.current\.focus/);
  assert.match(eveningReview, /onEscapeKeyDown/);
  assert.match(immersion, /onCloseAutoFocus[\s\S]*event\.preventDefault\(\)/);
});

test('popup motion honors both application and operating-system reduced-motion preferences', () => {
  const css = read('src/components/ui/responsive-popup.css');
  assert.match(css, /html\.reduce-motion[\s\S]*?animation: none !important/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation: none !important/);
  assert.match(css, /responsive-popup-content \*::before/);
  assert.match(css, /responsive-popup-content \*::after/);
});

test('closed PIN dialogs do not install a global keyboard listener', () => {
  const pin = read('src/components/PINModal.tsx');
  assert.match(pin, /useEffect\(\(\) => \{\s*if \(!isOpen\) return;[\s\S]*?window\.addEventListener\('keydown', handleKeyDown\)/);
});

test('focus queue bounds large-list rendering and ignores hidden cached routes', () => {
  const picker = read('src/components/focus/FocusTaskPicker.tsx');
  assert.match(picker, /if \(!open \|\| kind !== 'Tasks'\) return \[\]/);
  assert.match(picker, /if \(!open \|\| kind !== 'Habits'\) return \[\]/);
  assert.match(picker, /useProgressiveRenderCount\(tasks\.length,[\s\S]*?, 30, 35\)/);
  assert.match(picker, /(?:tasks|orderedTaskRows)\.slice\(0, visibleTaskLimit\)/);
  assert.ok((picker.match(/closest\('\[inert\], \[data-route-inactive\]'\)/g) ?? []).length >= 2);
});
