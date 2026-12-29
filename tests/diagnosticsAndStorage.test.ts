import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearDiagnostics, formatDiagnosticsReport, getDiagnosticEntries, reportNonFatal } from '../src/lib/diagnostics';
import { commitLocalMutations } from '../src/lib/storage/localDatabase';

test('diagnostics ring buffer caps entries at 50 and redacts emails and user paths', () => {
  clearDiagnostics();
  reportNonFatal('useTasks.sync', new Error('Failed for alice@example.com on users/secret-uid-123/tasks/t1'));
  const entries = getDiagnosticEntries();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].scope, 'useTasks.sync');
  assert.doesNotMatch(entries[0].message, /alice@example\.com/);
  assert.doesNotMatch(entries[0].message, /secret-uid-123/);
  assert.match(entries[0].message, /\[redacted-email\]/);
  assert.match(entries[0].message, /users\/\[redacted\]/);

  for (let i = 0; i < 65; i += 1) {
    reportNonFatal(`scope-${i}`, new Error(`err-${i}`));
  }
  const capped = getDiagnosticEntries();
  assert.equal(capped.length, 50);
  assert.equal(capped[0].scope, 'scope-15');
  assert.equal(capped[49].scope, 'scope-64');

  const formatted = formatDiagnosticsReport('1.19.35');
  assert.match(formatted, /Version: 1\.19\.35/);
  assert.match(formatted, /Entries: 50/);
  clearDiagnostics();
  assert.match(formatDiagnosticsReport(), /No non-fatal errors recorded/);
});

test('commitLocalMutations rejects with the underlying error when a mutation throws', async () => {
  const quotaErr = Object.assign(new Error('Storage quota exceeded'), { name: 'QuotaExceededError' });
  await assert.rejects(
    commitLocalMutations([
      {
        path: 'users/test-quota/segmentTasks/t1',
        apply: () => {
          throw quotaErr;
        },
      },
    ]),
    (err: unknown) => err instanceof Error && err.message === 'Storage quota exceeded' && err.name === 'QuotaExceededError',
  );
});
