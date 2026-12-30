import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

  assert.match(immersion, new RegExp(`z-\\[${APP_LAYERS.immersionBlackout}\\]`));
  assert.match(reminder, new RegExp(`z-\\[${APP_LAYERS.untrackedReminder}\\]`));
  assert.match(assign, new RegExp(`overlayClassName="z-\\[${APP_LAYERS.assignUntrackedOverlay}\\]`));
  assert.match(assign, new RegExp(`className="z-\\[${APP_LAYERS.assignUntrackedContent}\\]`));
  assert.match(syntaxGuide, new RegExp(`z-\\[${APP_LAYERS.floatingSyntaxGuide}\\]`));
  assert.match(alarm, new RegExp(`z-\\[${APP_LAYERS.alarmCenteredOverlay}\\]`));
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
