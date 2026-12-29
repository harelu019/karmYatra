/**
 * Pure policy for deciding when pinned header goals and habits render inline
 * versus collapsing atomically into compact header popover triggers.
 *
 * Keeping this pure lets AppHeader avoid feedback loops and lets unit tests
 * verify title protection, atomic habit collapse, and hysteresis stability.
 */

export const HEADER_MOBILE_HEIGHT_PX = 56;
export const HEADER_DESKTOP_HEIGHT_PX = 64;

/** Hysteresis prevents rapid inline/collapsed flicker right on a breakpoint edge. */
export const HEADER_COLLAPSE_HYSTERESIS_PX = 16;

export interface HeaderCollapseInput {
  /** Total inner width of the `<header>` element in CSS pixels. */
  headerWidth: number;
  /** Unshrunk width of the left cluster (mobile menu button + icon + route title). */
  unshrunkTitleWidth: number;
  /** Rendered width of the utility cluster (Alerts, LateNight, PWAInstall, TodayAgenda). */
  utilityWidth: number;
  /** Number of pinned header habits. */
  habitCount: number;
  /** Titles of pinned header goals. */
  goalTitles: readonly string[];
  /** Previous layout decision, used to apply hysteresis cleanly. */
  previous?: {
    showGoalsInline: boolean;
    showHabitsInline: boolean;
  };
}

export interface HeaderCollapseResult {
  showGoalsInline: boolean;
  showHabitsInline: boolean;
}

export function resolveHeaderCollapseLayout(input: HeaderCollapseInput): HeaderCollapseResult {
  const {
    headerWidth,
    unshrunkTitleWidth,
    utilityWidth,
    habitCount,
    goalTitles,
    previous,
  } = input;

  const goalCount = goalTitles.length;
  const isWide = headerWidth >= 640;
  const isDesktop = headerWidth >= 1024;

  // Horizontal bar padding (px-3 / sm:px-6) + guaranteed title-to-controls gutter.
  const horizontalPadding = isWide ? 48 : 24;
  const middleGutter = isWide ? 48 : 32;
  const dividerReserve = habitCount > 0 || goalCount > 0 ? (isWide ? 17 : 8) : 0;

  // Protect short and medium route titles completely on >= 400px viewports.
  // Only ultra-narrow viewports cap the title reserve so controls stay reachable.
  const titleReserve = headerWidth >= 400
    ? unshrunkTitleWidth
    : Math.min(unshrunkTitleWidth, 168);

  let available = headerWidth - titleReserve - utilityWidth - horizontalPadding - middleGutter - dividerReserve;

  // Compact popover trigger button widths (32px desktop + 6px gap, 40px mobile + 6px gap).
  const compactButtonWidth = isWide ? 38 : 46;
  const habitStepWidth = isWide ? 38 : 46;

  let showHabitsInline = habitCount > 0;
  if (habitCount > 0) {
    const neededInlineHabits = habitCount * habitStepWidth + 4;
    // Reserve space for the compact Goals button while habits are being evaluated.
    const goalsCompactReserve = goalCount > 0 ? compactButtonWidth : 0;
    const habitHysteresis = previous && !previous.showHabitsInline ? HEADER_COLLAPSE_HYSTERESIS_PX : 0;

    if (available - goalsCompactReserve >= neededInlineHabits + habitHysteresis) {
      showHabitsInline = true;
      available -= neededInlineHabits;
    } else {
      showHabitsInline = false;
      available -= compactButtonWidth;
    }
  }

  let showGoalsInline = false;
  if (goalCount > 0) {
    const estimatedGoalsWidth = goalTitles.reduce(
      (sum, title) => sum + Math.min(176, Math.max(88, title.length * 7.1 + 38)) + 6,
      0,
    );
    const goalHysteresis = previous && !previous.showGoalsInline ? HEADER_COLLAPSE_HYSTERESIS_PX : 0;
    showGoalsInline = isDesktop && available >= estimatedGoalsWidth + goalHysteresis;
  }

  return { showGoalsInline, showHabitsInline };
}
