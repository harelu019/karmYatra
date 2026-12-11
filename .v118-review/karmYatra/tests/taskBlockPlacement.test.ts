import assert from 'node:assert/strict';
import test from 'node:test';
import type { TimeSegment } from '../src/types/habits';
import { taskBlockPlacement } from '../src/utils/taskBlockPlacement';

const block = (id: string, startTime: string, endTime: string, other: Partial<TimeSegment> = {}) =>
  ({ id, name: id, startTime, endTime, habits: [], goalIds: [], ...other }) as TimeSegment;
const first = block('Morning', '08:00', '11:35');
const second = block('Revision', '10:00', '11:00');

test('placing a task attaches the block covering its start, with the latest start taking precedence', () => {
  assert.deepEqual(taskBlockPlacement([first, second], '10:30'), { segmentId: 'Revision', segmentName: 'Revision' });
  assert.deepEqual(taskBlockPlacement([second, first], '11:00'), { segmentId: 'Morning', segmentName: 'Morning' });
});

test('dragging past the end or removing scheduled time clears the association and template links', () => {
  for (const time of ['11:35', '14:00', null]) {
    const placement = taskBlockPlacement([first], time, 'Morning');
    assert.deepEqual(placement, { segmentId: '', segmentName: '', linkedTemplateId: undefined, linkedTemplateName: undefined, resolved: undefined });
  }
  assert.deepEqual(taskBlockPlacement([first], '08:10', 'Morning'), { segmentId: 'Morning', segmentName: 'Morning' });
});

test('logged and sleep blocks cannot auto-link a task, and overnight blocks attach on the starting date only', () => {
  const overnight = block('Night', '22:00', '02:00', { endsNextDay: true });
  assert.equal(taskBlockPlacement([overnight], '23:59').segmentId, 'Night');
  assert.equal(taskBlockPlacement([overnight], '00:15').segmentId, '');
  assert.equal(taskBlockPlacement([block('Sleep', '06:00', '09:00', { isDefaultSleep: true }),
    block('Logged', '07:00', '09:00', { isLogged: true })], '08:00').segmentId, '');
});
