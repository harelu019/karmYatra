import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveTargetDayRecordSource } from '../src/utils/dayRecordCache';
import type { DayRecord } from '../src/types/dayCycle';

const records: DayRecord[] = [
  { dateId: '2026-12-24', status: 'open', topPriorities: ['t1'] } as unknown as DayRecord,
  { dateId: '2026-12-23', status: 'closed', topPriorities: [] } as unknown as DayRecord,
];

test('resolveTargetDayRecordSource reuses the hot-window record when present', () => {
  const result = resolveTargetDayRecordSource(records, '2026-12-24');
  assert.equal(result.source, 'hot-window');
  assert.strictEqual(result.record, records[0]);
});

test('resolveTargetDayRecordSource requests fetch when the date is outside the hot window', () => {
  const result = resolveTargetDayRecordSource(records, '2025-01-10');
  assert.deepEqual(result, { source: 'fetch', record: undefined });
});
