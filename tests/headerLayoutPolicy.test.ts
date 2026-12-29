import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HEADER_COLLAPSE_HYSTERESIS_PX,
  resolveHeaderCollapseLayout,
} from '../src/utils/headerLayoutPolicy';

test('wide desktop viewport keeps pinned habits and goals inline when room allows', () => {
  const result = resolveHeaderCollapseLayout({
    headerWidth: 1280,
    unshrunkTitleWidth: 150,
    utilityWidth: 132,
    habitCount: 4,
    goalTitles: ['Ship v2', 'Daily walk'],
  });
  assert.deepEqual(result, { showGoalsInline: true, showHabitsInline: true });
});

test('all pinned habits collapse atomically when remaining width cannot fit every shortcut', () => {
  const tight = resolveHeaderCollapseLayout({
    headerWidth: 680,
    unshrunkTitleWidth: 180,
    utilityWidth: 160,
    habitCount: 8,
    goalTitles: ['Deep focus'],
  });
  assert.equal(tight.showHabitsInline, false);
  assert.equal(tight.showGoalsInline, false);
});

test('long unshrunk route titles force atomic habit collapse rather than crowding the title', () => {
  const result = resolveHeaderCollapseLayout({
    headerWidth: 640,
    unshrunkTitleWidth: 260,
    utilityWidth: 150,
    habitCount: 5,
    goalTitles: [],
  });
  assert.equal(result.showHabitsInline, false);
});

test('hysteresis prevents immediate flip-flop right on the collapse threshold', () => {
  // Exact width needed for 3 inline habits on >= 640px: 3*38+4 = 118.
  // overhead: horizontalPadding(48) + middleGutter(48) + dividerReserve(17) = 113.
  const baseHeaderWidth = 150 + 132 + 113 + 118;

  const fromInline = resolveHeaderCollapseLayout({
    headerWidth: baseHeaderWidth,
    unshrunkTitleWidth: 150,
    utilityWidth: 132,
    habitCount: 3,
    goalTitles: [],
    previous: { showGoalsInline: false, showHabitsInline: true },
  });
  assert.equal(fromInline.showHabitsInline, true);

  const fromCollapsed = resolveHeaderCollapseLayout({
    headerWidth: baseHeaderWidth,
    unshrunkTitleWidth: 150,
    utilityWidth: 132,
    habitCount: 3,
    goalTitles: [],
    previous: { showGoalsInline: false, showHabitsInline: false },
  });
  assert.equal(fromCollapsed.showHabitsInline, false);

  const pastHysteresis = resolveHeaderCollapseLayout({
    headerWidth: baseHeaderWidth + HEADER_COLLAPSE_HYSTERESIS_PX,
    unshrunkTitleWidth: 150,
    utilityWidth: 132,
    habitCount: 3,
    goalTitles: [],
    previous: { showGoalsInline: false, showHabitsInline: false },
  });
  assert.equal(pastHysteresis.showHabitsInline, true);
});

test('no pinned habits keeps showHabitsInline true so stale popovers close', () => {
  const result = resolveHeaderCollapseLayout({
    headerWidth: 360,
    unshrunkTitleWidth: 160,
    utilityWidth: 120,
    habitCount: 0,
    goalTitles: [],
  });
  assert.equal(result.showHabitsInline, true);
  assert.equal(result.showGoalsInline, false);
});
