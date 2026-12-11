import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalSize, packGoalWall, WALL_COLUMNS, type WallItem } from '../src/utils/goalWall';
import { MAX_IMAGE_DATA_LENGTH, normalizeCommitmentImages, validateCommitmentImages } from '../src/utils/commitmentImages';
import { commitmentStatusUpdate } from '../src/utils/commitmentStatus';
import { immersivePhaseKey } from '../src/utils/immersivePhase';
import { validateBackup } from '../src/utils/backupValidation';
import type { ActiveFocusSession } from '../src/types/focus';

const image = { id: 'image-1', src: 'data:image/webp;base64,UklGRg==', alt: 'My inspiration' };
const item = (id: string, extra: Partial<WallItem> = {}): WallItem => ({ id, title: id, type: 'committed', status: 'active', health: 'on-track', ...extra });

test('mixed goals and promises pack within the board without overlap and remain supported', () => {
  const items = Array.from({ length: 80 }, (_, i) => item(`block-${i}`, {
    ...(i % 3 === 0 ? { term: 'long' as const } : {}),
    status: i % 4 === 0 ? 'completed' : i % 7 === 0 ? 'broken' : 'active',
    images: i % 2 ? [image] : [], wallColumn: [undefined, -8, 500, NaN, 3.7][i % 5],
  }));
  const layout = packGoalWall(items);
  assert.equal(layout.blocks.length, items.length);
  for (const block of layout.blocks) {
    assert.ok(block.x >= 0 && block.x + block.width <= WALL_COLUMNS);
    assert.ok(block.y >= 0 && block.y + block.height <= layout.rows);
    assert.ok(block.y + block.height === layout.rows || layout.blocks.some(other => other.id !== block.id && other.y === block.y + block.height && other.x < block.x + block.width && other.x + other.width > block.x), `unsupported ${block.id}`);
    for (const other of layout.blocks) {
      if (other.id === block.id) continue;
      assert.ok(block.x + block.width <= other.x || other.x + other.width <= block.x || block.y + block.height <= other.y || other.y + other.height <= block.y, `overlap ${block.id} and ${other.id}`);
    }
  }
  assert.deepEqual(packGoalWall(items), layout);
});
test('completed commitments form the floor and image cards have room for images and text', () => {
  const goal = item('active', { term: 'short', images: [image], wallColumn: 0 });
  const complete = item('foundation', { status: 'completed', wallColumn: 0 });
  const size = goalSize(goal);
  assert.ok(size.width >= 3 && size.height >= 4);
  assert.deepEqual(goalSize(goal), size);
  const layout = packGoalWall([goal, complete], { id: 'active', column: -30 });
  const activeBlock = layout.blocks.find(block => block.id === 'active')!;
  const foundation = layout.blocks.find(block => block.id === 'foundation')!;
  assert.equal(activeBlock.x, 0);
  assert.ok(activeBlock.y + activeBlock.height <= foundation.y);
});
test('broken and restored states clear completion/archive metadata consistently', () => {
  assert.deepEqual(commitmentStatusUpdate('broken', 'today'), { status: 'broken', health: 'on-track', completedAt: null, archivedAt: null });
  assert.deepEqual(commitmentStatusUpdate('active', 'today'), { status: 'active', health: 'on-track', completedAt: null, archivedAt: null });
  assert.equal(commitmentStatusUpdate('completed', 'today').completedAt, 'today');
  assert.equal(commitmentStatusUpdate('completed').health, 'completed');
});
test('image boundary rejects executable URLs, duplicates, excessive count and oversized payloads', () => {
  assert.deepEqual(normalizeCommitmentImages(undefined), []);
  assert.deepEqual(validateCommitmentImages([image]), [image]);
  for (const images of [[{ ...image, src: 'javascript:alert(1)' }], [{ ...image, src: 'https://external/image.jpg' }], [{ ...image, src: 'data:image/svg+xml;base64,UklG' }], [image, image], Array.from({ length: 4 }, (_, i) => ({ ...image, id: `img-${i}` })), [{ ...image, src: `data:image/webp;base64,${'A'.repeat(MAX_IMAGE_DATA_LENGTH)}` }]]) assert.throws(() => validateCommitmentImages(images));
  assert.deepEqual(normalizeCommitmentImages([{ ...image, src: 'bad' }, image]), [image]);
});
test('backup round trips preserve image descriptions and broken commitments; invalid attachments fail before restore', () => {
  const backup = JSON.parse(JSON.stringify({ schemaVersion: 2, data: { goals: [{ ...item('goal', { status: 'broken' }), images: [image] }], promises: [{ ...item('promise'), images: [image] }] } }));
  const restored = validateBackup(backup);
  assert.deepEqual(restored.goals?.[0].images, [image]);
  assert.equal(restored.goals?.[0].status, 'broken');
  assert.deepEqual(restored.promises?.[0].images, [image]);
  backup.data.goals[0].images[0].src = 'javascript:alert(1)';
  assert.throws(() => validateBackup(backup));
});
test('break dismissal survives pause/resume and distinguishes repeated cycles and phases', () => {
  const phase = { sessionId: 'session', phase: 'shortBreak', startedAt: 1000, phaseStartedAt: 1000 } as ActiveFocusSession;
  assert.equal(immersivePhaseKey(phase), immersivePhaseKey({ ...phase, startedAt: 2000, status: 'running' }));
  assert.notEqual(immersivePhaseKey(phase), immersivePhaseKey({ ...phase, phaseStartedAt: 3000 }));
  assert.notEqual(immersivePhaseKey(phase), immersivePhaseKey({ ...phase, phase: 'focus' }));
  assert.equal(immersivePhaseKey(null), '');
  assert.equal(immersivePhaseKey({ ...phase, phaseStartedAt: undefined }), 'session:shortBreak:1000');
});

test('restoration retains the focus queue and time allocation without corrupting legacy timers', async () => {
  const { readActiveSession } = await import('../src/utils/activeFocusSession');
  const base = { schemaVersion: 1, sessionId: 'queue', mode: 'pomodoro', phase: 'focus', status: 'paused', startedAt: 1000, elapsedSeconds: 90, lastTickAt: 2000, targetDurationSeconds: 1500, round: 1, notes: '', distractions: [], focusQueue: [{ taskId: 'a', taskTitle: 'Algebra' }, { taskId: 'a', taskTitle: 'Duplicate' }, { taskId: 'b', taskTitle: 'Biology' }], taskWork: [{ taskId: 'a', taskTitle: 'Algebra', durationSeconds: 30 }], taskElapsedAtLink: 30 };
  const restored = readActiveSession(JSON.stringify(base))!;
  assert.deepEqual(restored.focusQueue?.map(task => task.taskId), ['a', 'b']);
  assert.equal(restored.taskWork?.[0].durationSeconds, 30);
  const corruptOptional = readActiveSession(JSON.stringify({ ...base, focusQueue: 'bad', taskWork: [{ durationSeconds: -30 }], taskElapsedAtLink: 'bad' }))!;
  assert.equal(corruptOptional.sessionId, 'queue');
  assert.deepEqual(corruptOptional.focusQueue, []);
  assert.deepEqual(corruptOptional.taskWork, []);
  assert.equal(corruptOptional.taskElapsedAtLink, 0);
});
