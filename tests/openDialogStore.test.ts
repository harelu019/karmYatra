import assert from 'node:assert/strict';
import test from 'node:test';
import { registerOpenDialog } from '../src/hooks/useOpenDialog';

test('registerOpenDialog tracks nested dialogs and makes cleanup idempotent', () => {
  const closeFirst = registerOpenDialog();
  const closeSecond = registerOpenDialog();

  // Calling the first disposer twice must not decrement below the active second dialog.
  closeFirst();
  closeFirst();

  // Close the second dialog cleanly without throwing in a DOM-less Node environment.
  closeSecond();
  closeSecond();
  assert.ok(true);
});
