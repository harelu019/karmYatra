import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { APP_LAYERS, findLayerOrderViolations } from '../src/lib/layerRegistry';
import {
  clearDiagnostics,
  formatDiagnosticsReport,
  getDiagnosticEntries,
  getLegacyUsageSnapshot,
  reportLegacyUsage,
  reportNonFatal,
} from '../src/lib/diagnostics';
import {
  readStorageJson,
  readStorageText,
  safeJsonParse,
  writeStorageJson,
  writeStorageText,
} from '../src/lib/safeJson';

test('APP_LAYERS maintains strict ascending order and matches live component z-index values', () => {
  assert.deepEqual(findLayerOrderViolations(APP_LAYERS), []);

  const reminder = readFileSync('src/components/today/UntrackedTimeReminder.tsx', 'utf8');
  const assign = readFileSync('src/components/today/AssignUntrackedModal.tsx', 'utf8');
  const syntaxGuide = readFileSync('src/components/ui/FloatingSyntaxGuide.tsx', 'utf8');
  const immersion = readFileSync('src/components/focus/ImmersionDialog.tsx', 'utf8');
  const alarm = readFileSync('src/components/alerts/AlarmPanel.tsx', 'utf8');
  const command = readFileSync('src/components/ui/command.tsx', 'utf8');
  const focusPicker = readFileSync('src/components/focus/FocusTaskPicker.tsx', 'utf8');

  assert.match(immersion, new RegExp(`z-\\[${APP_LAYERS.immersionBlackout}\\]`));
  assert.match(reminder, new RegExp(`z-\\[${APP_LAYERS.untrackedReminder}\\]`));
  assert.match(assign, new RegExp(`overlayClassName="z-\\[${APP_LAYERS.assignUntrackedOverlay}\\]`));
  assert.match(assign, new RegExp(`className="z-\\[${APP_LAYERS.assignUntrackedContent}\\]`));
  assert.match(syntaxGuide, new RegExp(`z-\\[${APP_LAYERS.floatingSyntaxGuide}\\]`));
  assert.match(alarm, new RegExp(`z-\\[${APP_LAYERS.alarmCenteredOverlay}\\]`));
  assert.match(command, new RegExp(`z-\\[${APP_LAYERS.commandPaletteOverlay}\\]`));
  assert.match(command, new RegExp(`z-\\[${APP_LAYERS.commandPaletteContent}\\]`));
  assert.match(focusPicker, new RegExp(`z-\\[${APP_LAYERS.focusTaskPickerOverlay}\\]`));
  assert.match(focusPicker, new RegExp(`z-\\[${APP_LAYERS.focusTaskPickerContent}\\]`));
});

test('every high-tier z-index (>=1000) in src components is registered in APP_LAYERS', () => {
  const registeredValues = new Set<number>(Object.values(APP_LAYERS));

  function getTsxFiles(dir: string): string[] {
    const entries = readdirSync(dir);
    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        files.push(...getTsxFiles(fullPath));
      } else if (fullPath.endsWith('.tsx')) {
        files.push(fullPath);
      }
    }
    return files;
  }

  const tsxFiles = getTsxFiles('src');
  const unregistered: Array<{ file: string; match: string; zValue: number }> = [];

  for (const file of tsxFiles) {
    const content = readFileSync(file, 'utf8');
    const matches = content.matchAll(/z-\[(\d{4,})\]/g);
    for (const match of matches) {
      const zValue = Number.parseInt(match[1], 10);
      if (zValue >= 1000 && !registeredValues.has(zValue)) {
        unregistered.push({ file, match: match[0], zValue });
      }
    }
  }

  assert.deepEqual(unregistered, [], 'All component z-[>=1000] classes must be defined in APP_LAYERS');
});

test('safeJson and storage helpers recover cleanly from corrupt payloads and quota errors without leaking data', () => {
  clearDiagnostics();
  assert.deepEqual(safeJsonParse(null, { fallback: { ok: false } }), { ok: false });
  assert.deepEqual(safeJsonParse('   ', { fallback: [] }), []);
  assert.deepEqual(
    safeJsonParse('{secret-title:"private"}', { fallback: null, scope: 'test.corruptJson' }),
    null,
  );
  const corruptEntry = getDiagnosticEntries().at(-1);
  assert.equal(corruptEntry?.scope, 'test.corruptJson');
  assert.doesNotMatch(corruptEntry?.message ?? '', /secret-title/);

  // Shape validator rejects unexpected valid JSON cleanly.
  const isUserObj = (value: unknown): value is { id: string } =>
    typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string';
  assert.deepEqual(safeJsonParse('{"id":123}', { fallback: { id: 'default' }, validate: isUserObj, scope: 'test.shape' }), { id: 'default' });
  assert.deepEqual(safeJsonParse('{"id":"ok"}', { fallback: { id: 'default' }, validate: isUserObj }), { id: 'ok' });

  const throwingStorage = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError'); },
  };
  assert.deepEqual(readStorageJson('k', { fallback: { a: 1 }, scope: 'test.readFail' }, throwingStorage), { a: 1 });
  assert.equal(writeStorageJson('k', { a: 1 }, 'test.writeFail', throwingStorage), false);
  assert.equal(readStorageText('k', 'fallback', 'test.textReadFail', throwingStorage), 'fallback');
  assert.equal(writeStorageText('k', 'v', 'test.textWriteFail', throwingStorage), false);
});

test('reportLegacyUsage tracks non-PII counters separately from error entries and clears cleanly', () => {
  clearDiagnostics();
  reportLegacyUsage('segmentTasks.recurringLegacy', 3);
  reportLegacyUsage('segmentTasks.recurringLegacy', 2);
  reportLegacyUsage('route:/kaalchakra');

  assert.equal(getDiagnosticEntries().length, 0, 'legacy telemetry must not consume error ring-buffer slots');
  const snapshot = getLegacyUsageSnapshot();
  assert.equal(snapshot['segmentTasks.recurringLegacy']?.count, 5);
  assert.equal(snapshot['route:/kaalchakra']?.count, 1);

  reportNonFatal('test.scope', new Error('user email test@example.com failed'));
  const report = formatDiagnosticsReport('1.19.40');
  assert.match(report, /Legacy paths observed:/);
  assert.match(report, /segmentTasks\.recurringLegacy: 5/);
  assert.match(report, /route:\/kaalchakra: 1/);
  assert.doesNotMatch(report, /test@example\.com/);

  clearDiagnostics();
  assert.deepEqual(getLegacyUsageSnapshot(), {});
  assert.equal(getDiagnosticEntries().length, 0);
});
