import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { contextualPanelGeometry } from '../src/utils/contextualPanelGeometry';
import { untrackedWorkInterval } from '../src/utils/untrackedWorkInterval';
import { advanceUntrackedIdleSince, readUntrackedIdleSince } from '../src/utils/untrackedIdleSince';

test('contextualPanelGeometry centers safely when anchor is missing, zero-sized, or off-screen', () => {
  const viewport = { left: 0, top: 0, width: 1280, height: 720 };
  const panel = { width: 580, height: 460 };

  const nullAnchor = contextualPanelGeometry(null, viewport, panel, 'top');
  assert.equal(nullAnchor.side, null);
  assert.equal(nullAnchor.left, (1280 - 580) / 2);
  assert.equal(nullAnchor.top, (720 - 460) / 2);

  const hiddenZeroAnchor = contextualPanelGeometry(
    { left: 200, top: 200, right: 200, bottom: 200, width: 0, height: 0 },
    viewport,
    panel,
    'top',
  );
  assert.equal(hiddenZeroAnchor.side, null);
  assert.equal(hiddenZeroAnchor.left, (1280 - 580) / 2);

  const offscreenAnchor = contextualPanelGeometry(
    { left: 2000, top: 900, right: 2100, bottom: 940, width: 100, height: 40 },
    viewport,
    panel,
    'top',
  );
  assert.equal(offscreenAnchor.side, null);
});

function extractZIndex(source: string, pattern: RegExp, label: string): number {
  const match = pattern.exec(source);
  assert.ok(match && match[1], `Missing z-index for ${label}`);
  return Number(match[1]);
}

test('UntrackedTimeReminder stays portaled, interactive, and visible above all pages, drawers, and dialogs', () => {
  const modal = readFileSync('src/components/today/AssignUntrackedModal.tsx', 'utf8');
  const reminder = readFileSync('src/components/today/UntrackedTimeReminder.tsx', 'utf8');
  const workspaceApp = readFileSync('src/WorkspaceApp.tsx', 'utf8');
  const immersion = readFileSync('src/components/focus/ImmersionDialog.tsx', 'utf8');
  const syntaxGuide = readFileSync('src/components/ui/FloatingSyntaxGuide.tsx', 'utf8');
  const alarmPanel = readFileSync('src/components/alerts/AlarmPanel.tsx', 'utf8');
  const contextual = readFileSync('src/components/ui/contextual-dialog.ts', 'utf8');
  const popup = readFileSync('src/components/ui/ResponsivePopup.tsx', 'utf8');
  const dialog = readFileSync('src/components/ui/dialog.tsx', 'utf8');
  const sheet = readFileSync('src/components/ui/sheet.tsx', 'utf8');
  const overlayCss = readFileSync('src/components/ui/overlay-motion.css', 'utf8');

  // Strict modal & reminder wiring: never hidden behind unrelated dialogs or trapped in z-40.
  assert.doesNotMatch(reminder, /useHasOpenDialog|hasOpenDialog/);
  assert.doesNotMatch(reminder, /immersiveActive \? "z-\[10020\]" : "z-40"/);
  assert.doesNotMatch(reminder, /\bz-40\b/);
  assert.match(reminder, /createPortal\(reminderCard,\s*document\.body\)/);
  assert.match(reminder, /data-floating-layer="true"/);
  assert.match(reminder, /assignment \? "pointer-events-none invisible" : "pointer-events-auto"/);
  assert.match(reminder, /z-\[10020\]/);

  // WorkspaceApp must always mount UntrackedTimeReminder so Alt+S works even when passive reminders are off.
  assert.doesNotMatch(workspaceApp, /settings\.untrackedReminderEnabled\s*&&\s*\(\s*<Suspense[\s\S]*?<LazyUntrackedTimeReminder/);
  assert.match(workspaceApp, /<LazyUntrackedTimeReminder\s*\/>/);

  // Clicking Assign time or Dismiss while a dialog/sheet/popup is open must not dismiss the underlying overlay.
  for (const [label, source] of [['ResponsivePopup', popup], ['dialog', dialog], ['sheet', sheet]] as const) {
    assert.match(source, /onPointerDownOutside[\s\S]{0,160}keepFloatingLayersInside\(event\)/, `${label} missing onPointerDownOutside floating-layer guard`);
    assert.match(source, /onFocusOutside[\s\S]{0,160}keepFloatingLayersInside\(event\)/, `${label} missing onFocusOutside floating-layer guard`);
  }

  // AssignUntrackedModal unconditional stacking & hidden-anchor fallback.
  assert.match(modal, /overlayClassName="z-\[10030\] bg-\[var\(--app-scrim-bg\)\]"/);
  assert.match(modal, /className="z-\[10031\] /);
  assert.doesNotMatch(modal, /immersiveActive \? "z-\[10031\]" : "z-\[52\]"/);

  // Strict global stacking ladder across all floating layers.
  const zImmersion = extractZIndex(immersion, /z-\[(\d+)\]/, 'ImmersionDialog');
  const zReminder = extractZIndex(reminder, /z-\[(\d+)\]/, 'UntrackedTimeReminder');
  const zAssignOverlay = extractZIndex(modal, /overlayClassName="z-\[(\d+)\]/, 'AssignUntrackedModal overlay');
  const zAssignContent = extractZIndex(modal, /className="z-\[(\d+)\]/, 'AssignUntrackedModal content');
  const zSyntaxGuide = extractZIndex(syntaxGuide, /z-\[(\d+)\]/, 'FloatingSyntaxGuide');
  const zAlarmCentered = extractZIndex(alarmPanel, /z-\[(\d+)\]/, 'AlarmPanel centered overlay');
  assert.ok(zImmersion < zReminder, `expected Immersion (${zImmersion}) < Reminder (${zReminder})`);
  assert.ok(zReminder < zAssignOverlay, `expected Reminder (${zReminder}) < AssignOverlay (${zAssignOverlay})`);
  assert.ok(zAssignOverlay < zAssignContent, `expected AssignOverlay (${zAssignOverlay}) < AssignContent (${zAssignContent})`);
  assert.ok(zAssignContent < zSyntaxGuide, `expected AssignContent (${zAssignContent}) < SyntaxGuide (${zSyntaxGuide})`);
  assert.ok(zSyntaxGuide < zAlarmCentered, `expected SyntaxGuide (${zSyntaxGuide}) < AlarmPanel (${zAlarmCentered})`);

  // Hidden anchors and frame-0 contextual dialogs fall back cleanly to viewport center.
  assert.match(contextual, /checkVisibility\?\.\(\{\s*visibilityProperty:\s*true\s*\}\)/);
  assert.match(contextual, /--contextual-translate',\s*'0px 0px'/);
  assert.match(popup, /checkVisibility\?\.\(\{\s*visibilityProperty:\s*true\s*\}\)/);
  assert.match(overlayCss, /left:\s*var\(--contextual-left,\s*50%\)/);
  assert.match(overlayCss, /top:\s*var\(--contextual-top,\s*50%\)/);
  assert.match(overlayCss, /translate:\s*var\(--contextual-translate,\s*-50% -50%\)/);
  assert.match(overlayCss, /--contextual-width,\s*calc\(100vw - 24px\)/);
  assert.match(overlayCss, /--contextual-height,\s*calc\(100dvh - 24px\)/);
});

test('untrackedWorkInterval and untrackedIdleSince stay visible on open days past expected bedtime and advance monotonically', () => {
  const startOfDay = new Date(2026, 11, 30, 8, 0, 0).getTime();
  const idleSince = new Date(2026, 11, 30, 10, 0, 0).getTime();
  const lateNightOpen = new Date(2026, 11, 30, 23, 45, 0).getTime();

  // While the day is open, untracked time keeps accruing past the 22:00 expected bedtime.
  const openInterval = untrackedWorkInterval(lateNightOpen, idleSince, '08:00', '22:00', startOfDay, null, true);
  assert.deepEqual(openInterval, { startedAt: idleSince, endedAt: lateNightOpen });

  // Closed past bedtime or past explicit actualEndTime yields null.
  assert.equal(untrackedWorkInterval(lateNightOpen, idleSince, '08:00', '22:00', startOfDay, null, false), null);
  assert.equal(
    untrackedWorkInterval(lateNightOpen, idleSince, '08:00', '22:00', startOfDay, new Date(2026, 11, 30, 23, 0, 0).getTime(), true),
    null,
  );

  // Storage boundary advances monotonically and ignores future/malformed timestamps.
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
  const baseNow = new Date(2026, 11, 30, 12, 0, 0).getTime();
  assert.equal(readUntrackedIdleSince('u-test', baseNow, storage), baseNow);
  assert.equal(advanceUntrackedIdleSince('u-test', baseNow - 60_000, baseNow + 120_000, storage), baseNow);
  assert.equal(advanceUntrackedIdleSince('u-test', baseNow + 60_000, baseNow + 120_000, storage), baseNow + 60_000);
  assert.equal(advanceUntrackedIdleSince('u-test', baseNow + 999_000, baseNow + 120_000, storage), baseNow + 60_000);
});
