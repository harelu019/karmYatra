import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(path, 'utf8');

test('Planner route is retired from navigation and consolidated into Tasks List Grid sub-tab', () => {
  const sidebar = read('src/components/layout/AppSidebar.tsx');
  const mainLayout = read('src/components/layout/MainLayout.tsx');
  const workspaceApp = read('src/WorkspaceApp.tsx');
  const planner = read('src/pages/planner.tsx');
  const tasks = read('src/pages/tasks.tsx');
  const toolbar = read('src/components/tasks/TaskListToolbar.tsx');

  assert.doesNotMatch(sidebar, /href:\s*'\/planner'/);
  assert.doesNotMatch(mainLayout, /href:\s*'\/planner'/);
  assert.match(workspaceApp, /<Route path="\/planner"><Redirect to="\/tasks\?view=grid" \/><\/Route>/);
  assert.match(planner, /Redirect to="\/tasks\?view=grid"/);
  assert.match(toolbar, /\{\s*id:\s*'all',\s*title:\s*'All'\s*\},\s*\{\s*id:\s*'today',\s*title:\s*'Today'\s*\},\s*\{\s*id:\s*'tomorrow',\s*title:\s*'Tomorrow'\s*\},\s*\{\s*id:\s*'grid',\s*title:\s*'Grid'\s*\}/);
  assert.match(tasks, /TaskWeeklyGrid/);
  assert.match(tasks, /TaskWeekNavigation/);
});

test('Today task rows pass top-priority state and show assigned priority badges', () => {
  const todayItem = read('src/components/today/TodayTaskItem.tsx');
  const rowBody = read('src/components/tasks/TaskRowBody.tsx');

  assert.match(todayItem, /<TaskRowBody[\s\S]*todayPriority=\{todayPriority\}/);
  assert.match(rowBody, /todayPriority &&[\s\S]*Today priority/);
  assert.match(rowBody, /task\.priority === 1[\s\S]*P1 High/);
  assert.match(rowBody, /task\.priority === 2[\s\S]*P2 Med/);
  assert.match(rowBody, /task\.priority === 3[\s\S]*P3 Low/);
});

test('All tasks has a one-tap filter for tasks with any assigned priority', () => {
  const toolbar = read('src/components/tasks/TaskListToolbar.tsx');
  assert.match(toolbar, /aria-label="Filter tasks by assigned priority"/);
  assert.match(toolbar, /priorities: allPrioritiesSelected \? \[\] : \[1, 2, 3\]/);
  assert.match(toolbar, /aria-pressed=\{allPrioritiesSelected\}/);
});

test('Promises and Goals headers remove redundant hero titles/descriptions and align actions on one row', () => {
  const promises = read('src/pages/promises.tsx');
  const goalsPage = read('src/pages/goals.tsx');
  const goalPyramid = read('src/components/GoalPyramid.tsx');

  assert.doesNotMatch(promises, /Promises and commitments you make to yourself\./);
  assert.doesNotMatch(promises, /While offline, promise status changes and healing are saved locally/);
  assert.doesNotMatch(promises, />\s*Commitments\s*</);
  assert.match(promises, /Remove PIN[\s\S]*Change PIN[\s\S]*Add Promise/);

  assert.doesNotMatch(goalPyramid, /The Goals Wall/);
  assert.doesNotMatch(goalPyramid, /Arrange the blocks your way\./);
  assert.doesNotMatch(goalPyramid, />\s*Short goal\s*</);
  assert.doesNotMatch(goalPyramid, />\s*Long goal\s*</);
  assert.match(goalsPage, /<TabsList[\s\S]*Add goal/);
});

test('Header utility triggers match geometry and Quick Schedule omits full-schedule link and duplicate headers', () => {
  const alertCenter = read('src/components/alerts/AlertCenter.tsx');
  const todayAgenda = read('src/components/layout/TodayAgenda.tsx');

  assert.match(alertCenter, /size-8 shrink-0 rounded-\[9px\] border border-border\/70 bg-muted\/40[\s\S]*sm:rounded-\[10px\]/);
  assert.match(todayAgenda, /size-9 shrink-0 .*rounded-\[10px\] border border-border\/70 bg-muted\/40[\s\S]*sm:size-8/);
  assert.doesNotMatch(todayAgenda, /Open full schedule/);
  assert.doesNotMatch(todayAgenda, /format\(new Date\(/);
});

test('All workspace search bars use WorkspaceSearchInput with no raw search inputs or duplicate inline Kbd strips', () => {
  const searchBarFiles = [
    'src/components/tasks/TaskListToolbar.tsx',
    'src/pages/schedule.tsx',
    'src/pages/accomplishments.tsx',
    'src/components/LoopHabitTracker.tsx',
    'src/pages/settings.tsx',
    'src/components/focus/FocusNotesHistory.tsx',
    'src/components/focus/FocusStatsView.tsx',
    'src/components/focus/FocusTaskPicker.tsx',
    'src/components/KeyboardShortcutsModal.tsx',
    'src/components/day/PastJournalsModal.tsx',
  ];

  for (const file of searchBarFiles) {
    const src = read(file);
    assert.match(src, /<WorkspaceSearchInput/, `${file} must use WorkspaceSearchInput`);
    assert.doesNotMatch(src, /<input[^>]*type=["']search["']/i, `${file} must not use raw <input type="search">`);
    assert.doesNotMatch(src, /<Input[^>]*type=["']search["']/i, `${file} must not use raw <Input type="search">`);
  }
});

test('FocusTaskPicker renders independent floating Active Queue side-car only when items are queued and handles Backspace deletion', () => {
  const picker = read('src/components/focus/FocusTaskPicker.tsx');
  assert.match(picker, /<CssPresence open=\{draft\.length > 0\}>/);
  assert.match(picker, /ui-presence-slide-right/);
  assert.match(picker, /shortcutBinding\(settings\.keyboardBindings,\s*'list:delete'\)/);
});

test('GlobalShortcuts removes the G-then prefix popup modal while retaining silent G-chord routing', () => {
  const gs = read('src/components/GlobalShortcuts.tsx');
  assert.doesNotMatch(gs, /karmyatra-keyboard-prefix/);
  assert.doesNotMatch(gs, /then…/);
  assert.match(gs, /armed\.current = start\.first/);
});

test('HomePage keeps the closed-day surface until configured start time, then shows StartDayCard while keeping metrics', () => {
  const home = read('src/pages/home.tsx');
  const startCard = read('src/components/day/StartDayCard.tsx');
  const pastModal = read('src/components/day/PastJournalsModal.tsx');

  assert.match(home, /\{!isNotStartedView && !isTodayClosedView && <YesterdayReflectionBanner todayId=\{displayDateId\} \/>\}/);
  assert.match(home, /const shouldShowStartDayCard = phase === 'not_started_ready'/);
  assert.match(home, /\{shouldShowStartDayCard \? \(\s*<div key="start-day-card"[\s\S]*<StartDayCard/);
  assert.doesNotMatch(home, /key="start-day-banner"/);
  assert.match(home, /if \(shouldShowStartDayCard\) return;/);

  assert.match(startCard, /togglePriorityFamily/);
  assert.match(startCard, /startDay\(\{ topPriorities: priorities \}\)/);
  assert.match(startCard, /<CssCollapse open=\{!briefCollapsed\}>/);
  assert.match(startCard, /<PastJournalsModal/);
  assert.match(pastModal, /loadOlderEntries/);
});

test('TodayJournalModal auto-saves with debouncing without a manual Save button while historical drilldown preserves explicit Save', () => {
  const todayModal = read('src/components/today/TodayJournalModal.tsx');
  const unifiedJournal = read('src/hooks/useUnifiedJournal.ts');
  const drilldown = read('src/components/analysis/DayDrilldownModal.tsx');

  assert.doesNotMatch(todayModal, /type="submit"/);
  assert.doesNotMatch(todayModal, /Save journal/);
  assert.doesNotMatch(todayModal, /Save changes/);
  assert.match(todayModal, /AUTO_SAVE_DELAY_MS/);
  assert.match(todayModal, /useUnifiedJournal/);
  assert.match(unifiedJournal, /scheduleAutoSave/);
  assert.match(todayModal, /flushAutoSave/);
  assert.match(todayModal, /visibilitychange/);
  assert.match(drilldown, /handleSaveJournal/);
});

test('EndDayModal runs hooks unconditionally above early returns, renders sections sequentially, and Goal Calendar compact view uses side-by-side columns', () => {
  const endDay = read('src/components/day/EndDayModal.tsx');
  const goalCalendar = read('src/components/goal-calendar/GoalCalendarExperience.tsx');
  const firstReturnIndex = endDay.indexOf('if (!isOpen) return null');
  assert.ok(firstReturnIndex > 0);
  const afterEarlyReturn = endDay.slice(firstReturnIndex);
  assert.doesNotMatch(afterEarlyReturn, /\buseMemo\(/);
  assert.doesNotMatch(afterEarlyReturn, /\buseEffect\(/);
  assert.match(endDay, /settings\.dayReviewSections\.filter/);
  assert.doesNotMatch(endDay, /partitionDayReviewSections/);
  assert.match(goalCalendar, /<aside className="kc-aside"[\s\S]*<GoalOverview[\s\S]*kc-compact-details/);
});

test('Goal Calendar uses rounded-square cells without inline event text inside day tiles', () => {
  const calendar = read('src/components/goal-calendar/ContinuousCalendar.tsx');
  const css = read('src/index.css');
  assert.doesNotMatch(calendar, /kc-day-event/);
  assert.match(css, /\.kc-day[\s\S]*border-radius:\s*11px/);
  assert.match(css, /\.kc-day[\s\S]*aspect-ratio:\s*1/);
});

test('Goal Calendar route keeps the old bookmark path as a redirect alias', () => {
  const workspace = read('src/WorkspaceApp.tsx');
  assert.match(workspace, /<Route path="\/goal-calendar"\s+component={GoalCalendar} \/>/);
  assert.match(workspace, /<Route path="\/kaalchakra"><(?:LegacyRouteRedirect from="\/kaalchakra"|Redirect) to="\/goal-calendar" \/><\/Route>/);
});

test('Global W is context-aware across Today, active Tasks views, and other routes; Shift toggles/inverts bulk selection, ArrowRight inspects, and ArrowLeft reassigns subtasks', () => {
  const gs = read('src/components/GlobalShortcuts.tsx');
  const home = read('src/pages/home.tsx');
  const tasks = read('src/pages/tasks.tsx');
  const todayItem = read('src/components/today/TodayTaskItem.tsx');
  const listRows = read('src/components/tasks/TaskListRows.tsx');
  const rowBody = read('src/components/tasks/TaskRowBody.tsx');

  assert.match(gs, /resolveFocusTasksTarget\(location\)/);
  assert.match(gs, /requestFocusTodayTasks\(target\.scope\)/);
  assert.match(gs, /if \(target\.navigateTo\)/);
  assert.match(gs, /karmyatra:toggle-selection/);
  assert.match(gs, /\[data-subtask-open\]/);

  for (const src of [todayItem, listRows]) {
    assert.match(src, /event\.key === 'Enter'[\s\S]*event\.preventDefault\(\)/);
    assert.match(src, /event\.key === 'ArrowRight'[\s\S]*onInspect/);
  }
  assert.match(rowBody, /onFocusCapture/);
  assert.match(rowBody, /onUnnestChildTask/);

  for (const page of [home, tasks]) {
    assert.match(page, /<TaskBulkDrawer/);
    assert.match(page, /invertTaskSelectionStep/);
    assert.match(page, /toggleSingleTaskSelection/);
    assert.match(page, /<PowerballActionIsland[\s\S]*open=\{!selecting &&/);
  }
  assert.match(tasks, /FOCUS_TODAY_TASKS_EVENT/);
  assert.match(tasks, /scope === 'today-tasks' && route\.view !== 'today'/);
  assert.match(tasks, /scheduleBoundedTaskFocus/);
  assert.match(tasks, /useSubtaskPick/);
  assert.match(tasks, /handleUnnestChildTask/);
  assert.match(home, /FOCUS_TODAY_TASKS_EVENT/);
  assert.match(home, /scheduleBoundedTaskFocus/);
  assert.match(home, /useSubtaskPick/);
  assert.match(home, /handleUnnestChildTask/);
  assert.match(todayItem, /onArrowLeftTask/);
  assert.match(gs, /data-subtask-pick-mode/);
});

test('Tasks sub-tabs keep All, Today, Grid visible with a 4th MoreVertical overflow menu skipped by tab cycling', () => {
  const toolbar = read('src/components/tasks/TaskListToolbar.tsx');
  const gs = read('src/components/GlobalShortcuts.tsx');

  assert.match(toolbar, /MoreVertical/);
  assert.match(toolbar, /data-keyboard-tab-skip/);
  assert.match(toolbar, /overflowViews\s*=\s*\[[\s\S]*upcoming[\s\S]*overdue[\s\S]*recurring[\s\S]*history/);
  assert.match(gs, /:not\(\[data-keyboard-tab-skip\]\)/);
});

test('Powerball drop line, Action Island layout/Drop/Pause state, keyboard reorder scroll, and 404 wording stay aligned', () => {
  const gesture = read('src/hooks/useTaskReorderGesture.ts');
  const island = read('src/components/tasks/PowerballActionIsland.tsx');
  const islandActions = read('src/hooks/usePowerballTaskActions.ts');
  const notFound = read('src/pages/not-found.tsx');

  assert.match(gesture, /pendingKeyboardScroll/);
  assert.match(gesture, /data-powerball-gap|dataset\.powerballGap/);
  assert.doesNotMatch(gesture, /computeGapOffsets/);

  assert.match(island, /DRAWER_CLOSE_LINGER_MS\s*=\s*1150/);
  assert.match(
    island,
    /data-action-island-zone="priority"[\s\S]*data-action-island-zone="category"[\s\S]*data-action-island-zone="tomorrow"[\s\S]*data-action-island-zone="drop"[\s\S]*data-action-island-zone="focus"/,
  );
  assert.match(island, /isFocusing[\s\S]*Pause/);
  assert.doesNotMatch(island, /data-action-island-zone="trash"/);
  assert.doesNotMatch(island, /Day priority/);
  assert.match(island, /data-action-island-category="__new__"/);
  assert.match(islandActions, /action\.zone === 'drop'/);

  assert.doesNotMatch(notFound, /Did you forget to add the page to the router\?/);
  assert.match(notFound, /Page not found/);

  const inspector = read('src/components/today/TaskInspectorDrawer.tsx');
  assert.match(inspector, /handleDrawerKeyDown/);
  assert.match(inspector, /event\.key !== 'ArrowRight'/);

  const rowBody = read('src/components/tasks/TaskRowBody.tsx');
  assert.match(rowBody, /\[subtasksOpen,\s*setSubtasksOpen\]\s*=\s*useState\(true\)/);
});

test('TodayJournal scrolling, Day Closure masonry/Keep All, unified HabitIcon tone, shared slash search, and visible focus rings stay wired', () => {
  const journal = read('src/components/today/TodayJournalModal.tsx');
  assert.match(journal, /<ResponsivePopup\.Body[\s\S]*className="today-journal-scroll"/);
  assert.match(journal, /<ResponsivePopup\.Header[\s\S]*flex items-start justify-between/);
  assert.doesNotMatch(journal, /fixed inset-0 z-\[100\] flex items-center justify-center overflow-y-auto/);

  const endDay = read('src/components/day/EndDayModal.tsx');
  assert.match(endDay, /Keep All on Today/);
  assert.match(endDay, /Carry All to Tomorrow/);
  assert.match(endDay, /buildBulkTaskTriage/);
  assert.doesNotMatch(endDay, /day-review-bento-break/);
  assert.match(endDay, /<DayReviewGrid>\{(?:rootPendingTasks|pendingTasks)\.map\(renderReviewTaskCard\)\}<\/DayReviewGrid>/);
  assert.match(endDay, /<DayReviewGrid>\{(?:rootCompletedTasks|completedTasks)\.map\(renderReviewTaskCard\)\}<\/DayReviewGrid>/);

  const habitIcon = read('src/components/habits/HabitIcon.tsx');
  assert.match(habitIcon, /const DEFAULT_HABIT_ICON_TONE = 'text-primary'/);
  assert.doesNotMatch(habitIcon, /dark:text-(violet|purple|fuchsia|pink)/);

  const searchInput = read('src/components/ui/workspace-search-input.tsx');
  assert.match(searchInput, /outcome === 'escaped'[\s\S]*event\.stopPropagation\(\)/);
  assert.match(searchInput, /pr-9 sm:pr-14/);

  for (const file of [
    'src/components/day/TomorrowPrioritiesPicker.tsx',
    'src/components/day/StartDayCard.tsx',
    'src/components/day/StartDayModal.tsx',
    'src/components/today/AssignUntrackedModal.tsx',
  ]) {
    assert.match(read(file), /<WorkspaceSearchInput/);
  }

  const indexCss = read('src/index.css');
  const taskListsCss = read('src/components/tasks/task-lists.css');
  const surfacesCss = read('src/styles/surfaces.css');
  assert.match(indexCss, /\.day-review-bento[\s\S]*display:\s*grid;/);
  assert.match(indexCss, /\.day-review-bento-item\[data-size="wide"\][\s\S]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(indexCss, /\[data-keyboard-item\]:is\(\[data-task-open\], \.task-detail-trigger\):is\(:focus-visible, \[data-keyboard-focused="true"\]\)[\s\S]*outline:\s*none;[\s\S]*color:\s*hsl\(var\(--primary\)\)/);
  assert.match(taskListsCss, /:is\(button, input\):not\(\[data-task-open\], \.task-detail-trigger\)/);
  assert.match(surfacesCss, /\[data-keyboard-focused="true"\]/);
});

test('Shared 30% scrim, subtask midpoint fill, overdue alpha parity, and transparent full-screen frames stay aligned', () => {
  const surfaces = read('src/styles/surfaces.css');
  const sidebar = read('src/components/layout/AppSidebar.tsx');
  const journal = read('src/components/today/TodayJournalModal.tsx');
  const rowBody = read('src/components/tasks/TaskRowBody.tsx');

  assert.match(surfaces, /--app-scrim-bg:\s*rgb\(0 0 0 \/ \.30\)/);
  assert.match(surfaces, /--app-subtask-fill:\s*hsl\(var\(--background\) \/ \.65\)/);
  assert.match(surfaces, /data-transparent-surfaces="true"[\s\S]*--app-subtask-fill:\s*hsl\(var\(--background\) \/ \.35\)/);
  assert.match(surfaces, /\.overdue-tasks-card\s*\{[\s\S]*hsl\(var\(--card\) \/ var\(--app-surface-alpha\)\)/);

  assert.match(sidebar, /data-popup-frame="true"[^>]*role="dialog"/);
  assert.match(sidebar, /bg-\[var\(--app-scrim-bg\)\]/);
  assert.match(journal, /bg-\[var\(--app-scrim-bg\)\]/);
  assert.match(rowBody, /data-subtask-drag-id[\s\S]*bg-\[var\(--app-subtask-fill\)\]/);
  assert.match(rowBody, /data-checklist-drag-id[\s\S]*bg-\[var\(--app-subtask-fill\)\]/);

  // Core modal primitives must use the shared scrim token instead of dark hardcoded overlays.
  for (const file of [
    'src/components/ui/dialog.tsx',
    'src/components/ui/sheet.tsx',
    'src/components/ui/alert-dialog.tsx',
    'src/components/ui/command.tsx',
    'src/components/capture/GlobalQuickAddModal.tsx',
    'src/components/PromiseEditModal.tsx',
    'src/components/SegmentModal.tsx',
    'src/components/HabitEditor.tsx',
    'src/components/GoalEditModal.tsx',
    'src/components/alerts/AlarmPanel.tsx',
    'src/pages/login.tsx',
  ]) {
    const src = read(file);
    assert.match(src, /bg-\[var\(--app-scrim-bg\)\]/, `${file} must use --app-scrim-bg`);
  }
});

test('Tasks List uses compact Add task button wired to Quick Task Capture with stale date reset and Inbox repeat visibility', () => {
  const tasks = read('src/pages/tasks.tsx');
  const workspace = read('src/WorkspaceApp.tsx');
  const capture = read('src/components/capture/SmartCaptureInput.tsx');
  const recurring = read('src/components/tasks/RecurringTaskList.tsx');
  const rowBody = read('src/components/tasks/TaskRowBody.tsx');
  const inspector = read('src/components/today/TaskInspectorDrawer.tsx');

  assert.doesNotMatch(tasks, /<SmartCaptureInput\b/);
  assert.match(tasks, /openQuickAddForView/);
  assert.match(tasks, /lumina_open_quick_add/);
  assert.match(tasks, /<span>Add task<\/span>/);
  assert.match(workspace, /const handleOpenQuickAdd[\s\S]*setQuickAddDateId\(undefined\)/);

  assert.doesNotMatch(capture, /recurrence:\s*isUnscheduled \? undefined : effectiveRecurrence/);
  assert.match(capture, /recurrence:\s*effectiveRecurrence/);
  assert.match(recurring, /Waiting for start date/);
  assert.match(recurring, /Start today/);
  assert.match(recurring, /Start tomorrow/);
  assert.match(rowBody, /No start date/);
  assert.match(inspector, /allowUnscheduled=\{!isRepeating \|\| !task\.recurrenceSeriesId \|\| task\.recurrenceSeriesId === task\.id\}/);
});

test('Immersion reminder, AssignUntrackedModal autofocus, TodayFocusNotes clamp, draggable Today metrics, and collapsible sidebar groups hold contracts', () => {
  const reminder = read('src/components/today/UntrackedTimeReminder.tsx');
  assert.match(reminder, /useWallClock\(1000,\s*enabled && !running && isDayActive,\s*0,\s*true\)/);
  assert.match(reminder, /useImmersiveActive\(\)/);
  assert.match(reminder, /data-compact=\{immersiveActive \? "true" : undefined\}/);

  const assignModal = read('src/components/today/AssignUntrackedModal.tsx');
  assert.match(assignModal, /onOpenAutoFocus=/);
  assert.match(assignModal, /contentRef\.current\?\.focus\(\{\s*preventScroll:\s*true\s*\}\)/);

  const focusNotes = read('src/components/today/TodayFocusNotes.tsx');
  assert.match(focusNotes, /line-clamp-2/);
  assert.match(focusNotes, /whitespace-nowrap/);

  const home = read('src/pages/home.tsx');
  assert.match(home, /xl:grid-cols-\[minmax\(0,72fr\)_minmax\(280px,28fr\)\]/);
  assert.match(home, /<TodayMetricsStrip/);

  const metricsStrip = read('src/components/today/TodayMetricsStrip.tsx');
  assert.match(metricsStrip, /MOUSE_DRAG_THRESHOLD_PX\s*=\s*6/);
  assert.match(metricsStrip, /TOUCH_HOLD_DELAY_MS\s*=\s*220/);
  assert.match(metricsStrip, /event\.altKey/);
  assert.match(metricsStrip, /aria-live="polite"/);

  const sidebar = read('src/components/layout/AppSidebar.tsx');
  assert.match(sidebar, /lumina_sidebar_work_open/);
  assert.match(sidebar, /lumina_sidebar_progress_open/);
  assert.match(sidebar, /lumina_sidebar_growth_open/);
  assert.match(sidebar, /aria-expanded=\{open\}/);
  assert.match(sidebar, /aria-controls=\{panelId\}/);
  assert.match(sidebar, /!open && hasActiveRoute/);
});

test('Shared CompletionControls and dual-gradient left-to-right strike/hover motion stay unified across task and habit views', () => {
  const indexCss = read('src/index.css');
  const smoothLib = read('src/lib/smoothCompletion.ts');
  const controls = read('src/components/ui/CompletionControls.tsx');

  assert.match(smoothLib, /COMPLETION_SETTLE_MS\s*=\s*1600/);
  assert.match(controls, /export function CompletionCheckbox/);
  assert.match(controls, /export const CompletionTitle/);

  // Use compositor opacity instead of filter: opacity() during settling.
  assert.doesNotMatch(indexCss, /\[data-completing="true"\]\s*\{\s*filter:\s*opacity/);
  assert.match(indexCss, /\[data-completing="true"\]\s*\{\s*opacity:\s*\.62;/);

  // Unified L->R bottom underline + purplish primary hover on both parent and subtask triggers.
  assert.match(indexCss, /\.task-detail-trigger\s*\{[\s\S]*background-position:\s*left bottom;[\s\S]*background-size:\s*0% 1px;/);
  assert.match(indexCss, /\.task-detail-trigger:hover,\s*\.task-detail-trigger:focus-visible\s*\{[\s\S]*color:\s*hsl\(var\(--primary\)\);[\s\S]*background-size:\s*100% 1px;/);

  // Dual-gradient combined rule keeps smooth L->R center strike and bottom hover underline without text-decoration snap.
  assert.match(indexCss, /\.task-detail-trigger\.completion-title\s*\{[\s\S]*background-position:\s*left 52%, left bottom;/);

  for (const file of [
    'src/components/today/TodayTaskItem.tsx',
    'src/components/tasks/TaskListRows.tsx',
    'src/components/tasks/TaskRowBody.tsx',
    'src/pages/boards.tsx',
    'src/pages/schedule.tsx',
    'src/components/HabitTrackingModal.tsx',
    'src/pages/home.tsx',
  ]) {
    assert.match(read(file), /from '@\/components\/ui\/CompletionControls'/, `${file} must reuse CompletionControls`);
  }
});


