import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adoptStartupWorkspace, beginStartupRun, getStartupProgress, reportStartupStep } from '../src/lib/loadingCoordinator.ts';

test('adopting a restored account preserves the active startup run and progress', () => {
  const runId = beginStartupRun('account');
  reportStartupStep('runtime', 'complete', 'Runtime ready', runId);
  reportStartupStep('identity', 'running', 'Restoring account', runId);
  const before = getStartupProgress();

  const adoptedRunId = adoptStartupWorkspace('account:user-123', runId);
  const after = getStartupProgress();

  assert.equal(adoptedRunId, runId);
  assert.equal(after.runId, before.runId);
  assert.equal(after.startedAt, before.startedAt);
  assert.equal(after.percent, before.percent);
  assert.deepEqual(after.steps, before.steps);
  assert.equal(after.workspaceKey, 'account:user-123');
});
