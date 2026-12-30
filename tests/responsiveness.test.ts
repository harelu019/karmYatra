import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resolveHeaderCollapseLayout, HEADER_MOBILE_HEIGHT_PX, HEADER_DESKTOP_HEIGHT_PX } from '../src/utils/headerLayoutPolicy';

const read = (path: string) => readFileSync(path, 'utf8');

test('Header layout policy collapses inline pins on mobile widths (320px–412px) to preserve page titles', () => {
  assert.equal(HEADER_MOBILE_HEIGHT_PX, 56);
  assert.equal(HEADER_DESKTOP_HEIGHT_PX, 64);

  for (const width of [320, 360, 390, 412]) {
    const layout = resolveHeaderCollapseLayout({
      headerWidth: width,
      unshrunkTitleWidth: 165,
      utilityWidth: 80,
      habitCount: 9,
      goalTitles: ['Exam Prep', 'Daily Reading'],
      previous: { showGoalsInline: true, showHabitsInline: true },
    });
    assert.equal(layout.showGoalsInline, false, `goals should collapse at ${width}px`);
    assert.equal(layout.showHabitsInline, false, `habits should collapse at ${width}px`);
  }
});

test('AppHeader isolates secondary controls inside a mobile overflow popover on < sm screens', () => {
  const header = read('src/components/layout/AppHeader.tsx');

  assert.match(header, /data-mobile-header-menu/);
  assert.match(header, /renderGoalMenuItems/);
  assert.match(header, /renderHabitMenuItems/);
  assert.match(header, /className="hidden sm:flex sm:items-center sm:gap-1\.5"/);
  assert.match(header, /className="hidden items-center gap-1\.5 py-1 sm:flex"/);
  assert.match(header, /h-\[56px\][\s\S]*md:h-\[64px\]/);
});

test('Mobile navigation drawer renders an opaque surface, dialog semantics, and clean inset active state', () => {
  const sidebar = read('src/components/layout/AppSidebar.tsx');
  const indexCss = read('src/index.css');

  assert.match(sidebar, /role="dialog" aria-modal="true" aria-label="Navigation menu"/);
  assert.match(sidebar, /sidebar-mobile-drawer/);
  assert.match(sidebar, /\{!isMobileDrawer && <SidebarSelectionMarker/);
  assert.match(sidebar, /w-\[min\(84vw,272px\)\]/);

  assert.match(indexCss, /\.sidebar-mobile-drawer \.sidebar-glass[\s\S]*background:\s*hsl\(var\(--card\)\)/);
  assert.match(indexCss, /\.sidebar-mobile-drawer \.sidebar-glass[\s\S]*animation:\s*none/);
  assert.match(indexCss, /\.sidebar-mobile-drawer \.sidebar-link\[aria-current="page"\][\s\S]*box-shadow:\s*inset 3px 0 0 hsl\(var\(--primary\)\)/);
});

test('Task rows and subtasks use responsive mobile grids with single-line badges and natural word wrapping', () => {
  const rowBody = read('src/components/tasks/TaskRowBody.tsx');
  const taskCss = read('src/components/tasks/task-lists.css');

  assert.match(rowBody, /grid-cols-\[auto_minmax\(0,1fr\)_auto\]/);
  assert.match(rowBody, /sm:grid-cols-\[auto_minmax\(0,1fr\)_auto_auto\]/);
  assert.match(rowBody, /\[&>\*\]:whitespace-nowrap/);
  assert.match(rowBody, /whitespace-nowrap rounded-full border border-primary\/25[\s\S]*Today priority/);
  assert.match(rowBody, /mt-2 ml-0 mr-0 rounded-xl[\s\S]*sm:ml-10/);
  assert.match(rowBody, /grid-cols-\[auto_auto_minmax\(0,1fr\)_auto\]/);
  assert.doesNotMatch(taskCss, /\.tasks-row-title\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(taskCss, /\.tasks-row-title\s*\{[^}]*overflow-wrap:\s*break-word/);
});

test('Focus workspace keeps all tabs visible, presets scrollable, side rails desktop-only, and mobile page scrollable', () => {
  const mainLayout = read('src/components/layout/MainLayout.tsx');
  const focusPage = read('src/pages/focus.tsx');
  const timerView = read('src/components/focus/FocusTimerView.tsx');
  const stage = read('src/components/focus/FocusStage.tsx');
  const indexCss = read('src/index.css');

  assert.match(mainLayout, /location\.startsWith\('\/focus'\) \? 'overflow-y-auto[^']*md:\[@media\(min-height:560px\)\]:overflow-hidden/);
  assert.match(focusPage, /data-focus-view-tabs[\s\S]*flex-1 items-center justify-center gap-1 whitespace-nowrap/);
  assert.match(timerView, /overflow-x-auto text-xs/);
  assert.match(timerView, /flex-nowrap items-center gap-1\.5 sm:flex-wrap/);
  assert.match(stage, /grid-cols-1 overflow-hidden sm:grid-cols-\[64px_minmax\(0,1fr\)_64px\]/);
  assert.match(stage, /<aside className="relative hidden min-h-0[\s\S]*sm:flex"/);
  assert.match(stage, /flex w-full items-center justify-between[\s\S]*sm:hidden/);
  assert.match(indexCss, /\.workspace-page\s*\{\s*width:\s*100%;\s*max-width:\s*1440px;\s*margin-inline:\s*auto;\s*padding:\s*12px 10px;/);
});

test('Schedule uses compact mobile date heading and single-row action bar with More menu', () => {
  const schedule = read('src/pages/schedule.tsx');
  const scheduleCss = read('src/pages/schedule.css');

  assert.match(schedule, /const mobileHeaderLabel =/);
  assert.match(schedule, /aria-label="More schedule actions"/);
  assert.match(schedule, /sm:hidden[\s\S]*mobileHeaderLabel/);
  assert.match(scheduleCss, /@media \(max-width: 600px\)[\s\S]*\.schedule-actions\s*\{[^}]*flex-wrap:\s*nowrap/);
});

test('TaskInspectorDrawer places Start Focus and Duplicate side-by-side and uses compact mobile padding', () => {
  const inspector = read('src/components/today/TaskInspectorDrawer.tsx');
  assert.match(inspector, /className="flex items-center gap-1\.5 sm:gap-2"[\s\S]*Start Focus[\s\S]*Duplicate/);
  assert.match(inspector, /className="h-8 min-w-0 text-xs sm:h-9 sm:text-sm"/);
  assert.match(inspector, /rows=\{3\} className="min-h-\[4\.5rem\] text-xs sm:min-h-\[6rem\] sm:text-sm"/);
});

test('Mobile bottom navigation is solid opaque and Today banners stay compact without double gaps', () => {
  const mainLayout = read('src/components/layout/MainLayout.tsx');
  const forgotten = read('src/components/day/ForgottenDayBanner.tsx');
  const yesterday = read('src/components/today/YesterdayReflectionBanner.tsx');
  const challenges = read('src/components/today/TodayChallenges.tsx');

  assert.match(mainLayout, /border-t border-border bg-card px-1/);
  assert.doesNotMatch(mainLayout, /bg-card\/95[^"]*md:hidden/);
  assert.doesNotMatch(yesterday, /className="[^"]*\bmb-6\b/);
  assert.match(yesterday, /whitespace-nowrap/);
  assert.match(forgotten, /px-3 py-2 sm:gap-3 sm:px-4 sm:py-3/);
  assert.match(challenges, /p-2\.5 [^"]*sm:p-4/);
});

test('Tasks SmartCapture uses full width on mobile so tokens never overlap action buttons', () => {
  const taskCss = read('src/components/tasks/task-lists.css');
  assert.match(taskCss, /\.tasks-capture\.capture-inline\s*\{[^}]*width:\s*100%/);
  assert.match(taskCss, /@media \(min-width: 640px\)\s*\{[\s\S]*\.tasks-capture\.capture-inline\s*\{[^}]*width:\s*50%/);
});

test('Landscape phone Focus, Break, Stats, Notes, and UntrackedTimeReminder stay scrollable and compact', () => {
  const focusPage = read('src/pages/focus.tsx');
  const indexCss = read('src/index.css');
  const reminder = read('src/components/today/UntrackedTimeReminder.tsx');
  const stats = read('src/components/focus/FocusStatsView.tsx');
  const notes = read('src/components/focus/FocusNotesHistory.tsx');
  const chill = read('src/components/chill/ChillTimerView.tsx');

  assert.match(focusPage, /\[@media\(max-height:559px\)\]:h-auto/);
  assert.match(focusPage, /\[@media\(max-height:559px\)\]:overflow-visible/);
  assert.match(indexCss, /@media \(max-height: 559px\)[\s\S]*\.focus-stage\s*\{[^}]*min-height:\s*13\.5rem/);
  assert.match(reminder, /\[@media\(max-height:540px\)\]/);
  assert.match(stats, /flex max-w-full overflow-x-auto items-center gap-1/);
  assert.match(stats, /grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2\.5 sm:gap-4 shrink-0/);
  assert.match(stats, /containerClassName="w-full sm:w-56"/);
  assert.match(notes, /containerClassName="w-full sm:w-56"/);
  assert.match(chill, /\[@media\(max-height:559px\)\]:overflow-visible/);
});

test('Workspace pages apply compact mobile-first base spacing while preserving sm+ desktop rhythm', () => {
  const pageChecks: Array<[string, RegExp]> = [
    ['src/pages/promises.tsx', /gap-3 sm:gap-7/],
    ['src/pages/accomplishments.tsx', /gap-3\.5 sm:gap-6/],
    ['src/pages/habit-tracker.tsx', /gap-3 sm:gap-6/],
    ['src/pages/habits.tsx', /gap-3 sm:gap-6/],
    ['src/pages/habit-templates.tsx', /p-3 shadow-sm sm:p-5/],
    ['src/pages/settings.tsx', /p-3 sm:p-5/],
    ['src/pages/flashback.tsx', /p-3\.5 sm:p-7/],
    ['src/pages/analysis.tsx', /p-2\.5 sm:p-4 min-w-0/],
    ['src/pages/trophies.tsx', /gap-3\.5 sm:gap-7/],
    ['src/pages/guide.tsx', /p-3 sm:p-5/],
    ['src/pages/boards.tsx', /min-h-\[200px\] sm:min-h-\[280px\]/],
    ['src/pages/goals.tsx', /mb-3 sm:mb-5/],
  ];

  for (const [file, pattern] of pageChecks) {
    assert.match(read(file), pattern, `${file} should use compact mobile-first spacing`);
  }
});

test('OverdueTasksCard and popups stay opaque when transparency is turned off', () => {
  const overdue = read('src/components/day/OverdueTasksCard.tsx');
  const surfaces = read('src/styles/surfaces.css');

  assert.match(overdue, /overdue-tasks-card/);
  assert.doesNotMatch(overdue, /bg-rose-500\/\[0\.04\]/);
  assert.match(surfaces, /--app-popup-alpha:\s*1;/);
  assert.match(surfaces, /\.overdue-tasks-card\s*\{/);
  assert.match(surfaces, /\[data-transparent-surfaces="true"\]\s+\.overdue-tasks-card/);
});

test('Schedule exposes a mobile Planned/Recorded toggle reusing exclusive full-width lane visibility', () => {
  const rules = read('src/utils/scheduleViewRules.ts');
  const schedule = read('src/pages/schedule.tsx');
  const scheduleCss = read('src/pages/schedule.css');

  assert.match(rules, /mobileLane\?:\s*'planned'\s*\|\s*'recorded'/);
  assert.match(schedule, /schedule-mobile-lane-toggle/);
  assert.match(schedule, /aria-label="Schedule timeline view"/);
  assert.match(schedule, /Planned/);
  assert.match(schedule, /Recorded/);
  assert.match(scheduleCss, /\.schedule-mobile-lane-toggle/);
});

test('Focus alert, ambient mixer, and notes popovers stay compact and opaque on mobile', () => {
  const timerView = read('src/components/focus/FocusTimerView.tsx');
  const alertControl = read('src/components/alerts/AlertControl.tsx');
  const soundController = read('src/components/focus/FocusSoundController.tsx');
  const panel = read('src/components/ui/anchored-tool-panel.tsx');
  const focusNotes = read('src/components/focus/FocusNotesPill.tsx');
  const chillNotes = read('src/components/chill/ChillNotesPill.tsx');

  assert.match(timerView, /flex min-h-8 flex-col items-center justify-center[\s\S]*sm:flex-row/);
  assert.match(alertControl, /min-h-9 cursor-pointer[\s\S]*sm:min-h-12/);
  assert.match(soundController, /bg-popover/);
  assert.doesNotMatch(soundController, /bg-card\/70/);
  assert.match(panel, /unpadded \? 'p-0' : 'p-3 sm:p-5'/);
  assert.match(focusNotes, /rows=\{3\}[\s\S]*text-xs text-foreground[\s\S]*sm:text-sm/);
  assert.match(chillNotes, /rows=\{3\}[\s\S]*text-xs text-foreground[\s\S]*sm:text-sm/);
});

test('Header bell and overflow menu plus Challenges modal stay compact on mobile', () => {
  const header = read('src/components/layout/AppHeader.tsx');
  const alertCenter = read('src/components/alerts/AlertCenter.tsx');
  const challenges = read('src/components/today/TodayChallenges.tsx');
  const outcome = read('src/components/challenges/ChallengeOutcome.tsx');

  assert.match(header, /h-8 w-8 shrink-0 items-center justify-center rounded-\[9px\]/);
  assert.match(header, /min-h-8 w-full items-center gap-2 rounded-lg px-1\.5 py-1 text-left text-\[11\.5px\]/);
  assert.match(alertCenter, /size-8 shrink-0 rounded-\[9px\]/);
  assert.match(challenges, /px-3 pb-2\.5 pt-3 sm:space-y-2\.5 sm:px-5 sm:pb-3 sm:pt-4/);
  assert.match(challenges, /size-7 shrink-0 items-center justify-center rounded-lg/);
  assert.match(outcome, /h-7 px-2 text-\[11px\] sm:min-h-8 sm:px-2\.5 sm:text-xs/);
});

test('Journal text, journal modals, and Today/Tasks rows use compact mobile sizing', () => {
  const indexCss = read('src/index.css');
  const todayJournal = read('src/components/today/TodayJournalModal.tsx');
  const pastJournals = read('src/components/day/PastJournalsModal.tsx');
  const rowBody = read('src/components/tasks/TaskRowBody.tsx');
  const todayItem = read('src/components/today/TodayTaskItem.tsx');
  const taskCss = read('src/components/tasks/task-lists.css');

  assert.match(indexCss, /\.journal-answer\s*\{/);
  assert.match(todayJournal, /min-h-8 shrink-0 items-center gap-1\.5/);
  assert.match(pastJournals, /h-8 w-8 shrink-0 items-center justify-center rounded-xl/);
  assert.match(rowBody, /min-h-\[1\.75rem\][\s\S]*sm:min-h-\[2\.25rem\]/);
  assert.match(todayItem, /gap-2 app-row px-2\.5 py-2 sm:gap-3 sm:p-3 sm:px-4/);
  assert.match(taskCss, /\.tasks-row\s*\{\s*min-height:\s*2\.75rem;/);
});

test('Day Closure modal and expanded sections stay compact on mobile without orphan header dots', () => {
  const endDay = read('src/components/day/EndDayModal.tsx');
  const section = read('src/components/day/DayReviewSection.tsx');
  const item = read('src/components/day/DayReviewItem.tsx');
  const habit = read('src/components/day/DayReviewHabitCard.tsx');
  const commitment = read('src/components/day/DayReviewCommitmentCard.tsx');
  const priorities = read('src/components/day/TomorrowPrioritiesPicker.tsx');
  const indexCss = read('src/index.css');

  assert.match(endDay, /rounded-2xl border border-border\/80 bg-card shadow-2xl overflow-hidden select-none sm:rounded-3xl/);
  assert.match(endDay, /<span aria-hidden="true" className="hidden sm:inline">·<\/span>/);
  assert.match(endDay, /grid w-full grid-cols-2 gap-1\.5 sm:flex sm:w-auto/);
  assert.match(endDay, /min-h-7 items-center gap-1 rounded-lg border px-2 py-1 text-\[11px\]/);
  assert.match(endDay, /h-8 w-8 shrink-0 items-center justify-center rounded-xl[\s\S]*sm:h-10 sm:w-10/);
  assert.match(section, /min-h-\[44px\][\s\S]*sm:min-h-\[52px\]/);
  assert.match(item, /flex min-w-0 flex-1 items-start gap-1\.5 sm:gap-2/);
  assert.doesNotMatch(item, /flex-\[1_1_11rem\]/);
  assert.match(habit, /h-7 rounded-full px-2 text-\[11px\] sm:h-8 sm:px-2\.5 sm:text-xs/);
  assert.match(commitment, /min-h-7 items-center gap-1 rounded-lg border border-border\/60 px-2 py-1 text-\[11px\]/);
  assert.match(priorities, /min-h-8 w-full items-center justify-between gap-2 rounded-xl/);
  assert.match(indexCss, /\.day-review-bento\s*\{[\s\S]*--day-review-gap:\s*\.45rem;/);
  assert.match(indexCss, /@container \(min-width: 520px\)\s*\{\s*\.day-review-bento\s*\{\s*--day-review-gap:\s*\.65rem;/);
});

test('Navigation frame hides reserved sidebar cutout when sidebar is hidden in mobile/hamburger mode', () => {
  const surfaces = read('src/styles/surfaces.css');
  const sidebar = read('src/components/layout/AppSidebar.tsx');
  const indexCss = read('src/index.css');

  assert.match(surfaces, /@media \(min-width: 48rem\)/);
  assert.doesNotMatch(surfaces, /@media \(min-width: 768px\)/);
  assert.match(surfaces, /\.connected-navigation\[data-sidebar-docked="false"\]\s*\{\s*--navigation-sidebar-width:\s*0px;/);
  assert.match(surfaces, /\.connected-navigation:not\(\[data-sidebar-docked="false"\]\) \.navigation-frame-sidebar/);
  assert.match(sidebar, /frame\.dataset\.sidebarDocked = isDocked \? 'true' : 'false'/);
  assert.match(sidebar, /window\.addEventListener\('resize', onResize\)/);
  assert.match(indexCss, /@media \(min-width: 48rem\)/);
});

