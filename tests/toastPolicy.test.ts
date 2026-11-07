import test from 'node:test';
import assert from 'node:assert/strict';
import { toast } from '../src/lib/toast';

test('routine confirmations stay quiet while errors, warnings and scheduled alerts remain visible', () => {
  const before = toast.getHistory().length;
  toast.success('Task created');
  toast.info('Task linked');
  toast.message('Saved');
  assert.equal(toast.getHistory().length, before);
  toast.error('Cloud sync failed', { id: 'test-error' });
  toast.warning('Task focus target reached', { id: 'test-target' });
  toast('Task reminder', { id: 'test-reminder' });
  const history = toast.getHistory().slice(before);
  assert.deepEqual(history.map(item => item.id), ['test-error', 'test-target', 'test-reminder']);
});
