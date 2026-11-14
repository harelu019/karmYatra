import test from 'node:test';
import assert from 'node:assert/strict';
import { toast } from '../src/lib/toast';
import { toast as sonnerToast } from 'sonner';

// Sonner schedules dismissal on the next animation frame in a browser.
globalThis.requestAnimationFrame = callback => { callback(0); return 0; };
globalThis.cancelAnimationFrame = () => {};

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

test('quiet completion dismisses an existing progress notice instead of leaving it spinning', () => {
  toast.loading('Saving focus session', { id: 'test-progress' });
  assert.ok(sonnerToast.getToasts().some(item => item.id === 'test-progress'));
  toast.success('Saved', { id: 'test-progress' });
  assert.equal(sonnerToast.getToasts().some(item => item.id === 'test-progress'), false);
});

test('loading notices retain their spinner and expose the standard dismiss button', () => {
  toast.loading('Waiting to sync', { id: 'test-dismissible', dismissible: false, closeButton: false });
  const notice = sonnerToast.getToasts().find(item => item.id === 'test-dismissible')!;
  assert.ok(!('dismiss' in notice));
  assert.notEqual(notice.type, 'loading', 'the built-in loading type suppresses close buttons');
  assert.equal(notice.dismissible, true);
  assert.equal(notice.closeButton, true);
  assert.ok(notice.icon);
  toast.dismiss('test-dismissible');
  assert.equal(sonnerToast.getToasts().some(item => item.id === 'test-dismissible'), false);
});
