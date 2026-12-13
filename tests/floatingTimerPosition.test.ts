import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clampFloatingPosition } from '../src/utils/viewportPosition';

test('clampFloatingPosition allows full 2D movement up and left from bottom-right anchor', () => {
  const opts = { anchorOffset: 20, edgePadding: 20 };
  // 1280x720 viewport, 288x72 pill -> max negative X = -(1280 - 288 - 40) = -952, Y = -(720 - 72 - 40) = -608
  assert.deepEqual(
    clampFloatingPosition({ x: -320, y: -260 }, 1280, 720, 288, 72, opts),
    { x: -320, y: -260 },
  );
  assert.deepEqual(
    clampFloatingPosition({ x: -2000, y: -2000 }, 1280, 720, 288, 72, opts),
    { x: -952, y: -608 },
  );
  // Legacy positive Y or positive X clamps cleanly back to corner rest position (0, 0) without -0.
  const clampedCorner = clampFloatingPosition({ x: 45, y: 90 }, 1280, 720, 288, 72, opts);
  assert.equal(Object.is(clampedCorner.x, 0), true);
  assert.equal(Object.is(clampedCorner.y, 0), true);
});

test('clampFloatingPosition handles resize shrinkage, NaN, and undersized viewports safely', () => {
  const opts = { anchorOffset: 20, edgePadding: 20 };
  // After shrinking viewport from 1280x720 to 600x400, an elevated top-left offset re-clamps inside bounds.
  assert.deepEqual(
    clampFloatingPosition({ x: -900, y: -550 }, 600, 400, 288, 72, opts),
    { x: -272, y: -288 },
  );
  // Expanding from minimized bubble (160x44) to full pill (288x72) keeps left/top inside viewport.
  assert.deepEqual(
    clampFloatingPosition({ x: -1080, y: -636 }, 1280, 720, 288, 72, opts),
    { x: -952, y: -608 },
  );
  // Undersized viewport smaller than widget never inverts to positive offsets.
  assert.deepEqual(
    clampFloatingPosition({ x: -100, y: -120 }, 240, 90, 288, 72, opts),
    { x: 0, y: 0 },
  );
  // Non-finite numbers reset cleanly to corner origin.
  assert.deepEqual(
    clampFloatingPosition({ x: Number.POSITIVE_INFINITY, y: -100 }, 1280, 720, 288, 72, opts),
    { x: 0, y: 0 },
  );
  assert.deepEqual(
    clampFloatingPosition({ x: -0, y: -0 }, 1280, 720, 288, 72, opts),
    { x: 0, y: 0 },
  );
});

test('GlobalFloatingTimer supports dragging the pill surface, deferred pointer capture, resize re-clamping, and hamburger menu', () => {
  const source = readFileSync('src/components/focus/GlobalFloatingTimer.tsx', 'utf8');
  assert.match(source, /anchorOffset:\s*20,\s*edgePadding:\s*20/);
  assert.match(source, /setPointerCapture/);
  assert.match(source, /window\.addEventListener\('resize',\s*clampCurrent\)/);
  assert.match(source, /onPointerDown=\{startDrag\}[\s\S]*running=\{isRunning\}/);
  assert.match(source, /data-floating-drag-handle="true"/);
  assert.match(source, /aria-haspopup="menu"/);
  assert.match(source, /Open Focus Workspace/);
  assert.match(source, /Hide floating timer/);

  const overlayHtml = readFileSync('public/focus-overlay.html', 'utf8');
  const overlayJs = readFileSync('public/focus-overlay.js', 'utf8');
  assert.match(overlayHtml, /id="menu-btn"/);
  assert.match(overlayHtml, /id="open-workspace"/);
  assert.match(overlayJs, /set_focus_overlay_expanded/);
  assert.match(overlayJs, /open_focus_workspace_from_overlay/);
});
