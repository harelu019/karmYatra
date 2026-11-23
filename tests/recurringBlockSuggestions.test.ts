import test from 'node:test';
import assert from 'node:assert/strict';
import { recurringBlockSuggestions } from '../src/utils/recurringBlockSuggestions';
import type { SegmentTask } from '../src/types/tasks';
import type { TimeSegment } from '../src/types/habits';

const date = '2026-11-03';
const prior: SegmentTask = {
  id: 'study', title: 'Study', dateId: '2026-11-02', status: 'finished',
  segmentId: 'previous', segmentName: 'Study Block', createdAt: '2026-11-02T00:00:00Z',
  recurrence: { type: 'daily' },
};
const current: SegmentTask = { ...prior, id: 'rec_study_2026-11-03', dateId: date, status: 'pending',
  segmentId: '', segmentName: '', recurrenceSeriesId: prior.id };
const block: TimeSegment = {
  id: 'today', sourceTemplateId: 'study-template', name: 'Renamed study block', startTime: '10:00', endTime: '11:00',
  createdAt: '2026-11-03T00:00:00Z', habits: [],
};

test('matches a renamed block by template identity before looking up the old name', () => {
  const decoy = { ...block, id: 'decoy', sourceTemplateId: 'different-template', name: prior.segmentName };
  assert.deepEqual(recurringBlockSuggestions([{ ...prior, segmentTemplateId: block.sourceTemplateId }, current], [decoy, block], date),
    [{ taskIds: [current.id], blocks: [block] }]);
});

test('legacy names offer a choice instead of auto-selecting duplicate names', () => {
  const first = { ...block, name: '  STUDY Block ' };
  const second = { ...first, id: 'other', startTime: '12:00', endTime: '13:00' };
  assert.deepEqual(recurringBlockSuggestions([prior, current, current], [first, second], date),
    [{ taskIds: [current.id], blocks: [first, second] }]);
});

test('skips tasks already linked, finished, dropped, or from another recurring series', () => {
  const variations: SegmentTask[] = [
    { ...current, id: 'assigned', segmentId: 'other' }, { ...current, id: 'finished', status: 'finished' },
    { ...current, id: 'dropped', status: 'dropped' }, { ...current, id: 'other-series', recurrenceSeriesId: 'different' },
    { ...current, id: 'deleted', deletedAt: '2026-11-03T00:00:00Z' },
  ];
  assert.deepEqual(recurringBlockSuggestions([prior, ...variations], [{ ...block, name: prior.segmentName }], date), []);
});
