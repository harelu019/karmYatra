import { FEATURES } from '@/lib/features';
import { REMAPPABLE_SHORTCUTS, shortcutBinding, shortcutMatches, shortcutPermitted } from '@/hooks/useKeyboardShortcuts';
import { splitBinding } from '@/utils/keyboardPolicy';

export type PracticeTrackId = 'navigation' | 'tasks' | 'focus' | 'schedule';

export interface PracticeTrackMeta {
  id: PracticeTrackId;
  label: string;
  shortLabel: string;
  description: string;
}

export interface PracticeShortcutMeta {
  id: string;
  track: PracticeTrackId;
  guided: boolean;
  order: number;
  prompt: string;
  outcome: string;
  hint?: string;
}

export const PRACTICE_TRACKS: PracticeTrackMeta[] = [
  {
    id: 'navigation',
    label: 'Global & Navigation',
    shortLabel: 'Global & Nav',
    description: 'Jump between screens with two-key chords, open quick capture, and summon command search.',
  },
  {
    id: 'tasks',
    label: 'Tasks & Lists',
    shortLabel: 'Tasks',
    description: 'Move row focus, complete tasks, reorder items, select ranges, and undo actions without touching the mouse.',
  },
  {
    id: 'focus',
    label: 'Focus Timer',
    shortLabel: 'Focus',
    description: 'Control timer state, cycle modes, step through your focus queue, and toggle zen mode.',
  },
  {
    id: 'schedule',
    label: 'Schedule',
    shortLabel: 'Schedule',
    description: 'Switch calendar views, jump to now, add blocks, and shift or resize scheduled items.',
  },
];

const METADATA_LIST: PracticeShortcutMeta[] = [
  // Global & Navigation (Guided drills first, in logical learning order)
  { id: 'commandPalette', track: 'navigation', guided: true, order: 1, prompt: 'Open the command palette to jump to any page or action.', outcome: 'Command palette opens inside the workspace.' },
  { id: 'quickAdd', track: 'navigation', guided: true, order: 2, prompt: 'Open Quick Add to capture a task from anywhere.', outcome: 'Quick Add composer is ready for input.' },
  { id: 'quickSchedule', track: 'navigation', guided: true, order: 3, prompt: 'Toggle Today’s quick schedule drawer.', outcome: 'Quick schedule panel toggled.' },
  { id: 'nav:t', track: 'navigation', guided: true, order: 4, prompt: 'Press the first key, then the destination key to jump to Today.', outcome: 'Navigated to Today.', hint: 'Press the keys sequentially, not at the same time.' },
  { id: 'nav:k', track: 'navigation', guided: true, order: 5, prompt: 'Use a two-key chord to jump to your Tasks List.', outcome: 'Navigated to Tasks List.', hint: 'First press arms the sequence; second key jumps.' },
  { id: 'nav:calendar', track: 'navigation', guided: true, order: 6, prompt: 'Use the chord to open the Schedule view.', outcome: 'Navigated to Schedule.' },
  { id: 'focus', track: 'navigation', guided: true, order: 7, prompt: 'Toggle the Focus workspace immediately.', outcome: 'Entered Focus workspace.' },
  { id: 'nav:list', track: 'navigation', guided: true, order: 8, prompt: 'Focus the primary task list or grid on the active screen.', outcome: 'Primary list focused for keyboard navigation.' },
  { id: 'help', track: 'navigation', guided: true, order: 9, prompt: 'Summon this keyboard shortcuts guide from any screen.', outcome: 'Keyboard shortcuts reference summoned.' },

  // Global & Navigation (Additional shortcuts launched via row click)
  { id: 'pomodoro', track: 'navigation', guided: false, order: 20, prompt: 'Switch Focus directly to Pomodoro mode.', outcome: 'Selected Pomodoro focus mode.' },
  { id: 'ultradian', track: 'navigation', guided: false, order: 21, prompt: 'Switch Focus directly to Ultradian rhythm mode.', outcome: 'Selected Ultradian focus mode.' },
  { id: 'flow', track: 'navigation', guided: false, order: 22, prompt: 'Switch Focus directly to open-ended Flow mode.', outcome: 'Selected Flow focus mode.' },
  { id: 'tab:previous', track: 'navigation', guided: false, order: 23, prompt: 'Move to the previous workspace sub-tab.', outcome: 'Switched to previous sub-tab.' },
  { id: 'tab:next', track: 'navigation', guided: false, order: 24, prompt: 'Move to the next workspace sub-tab.', outcome: 'Switched to next sub-tab.' },
  { id: 'sidebar:collapse', track: 'navigation', guided: false, order: 25, prompt: 'Collapse the navigation sidebar for more canvas room.', outcome: 'Sidebar collapsed.' },
  { id: 'sidebar:expand', track: 'navigation', guided: false, order: 26, prompt: 'Expand the navigation sidebar.', outcome: 'Sidebar expanded.' },
  { id: 'nav:blocks', track: 'navigation', guided: false, order: 27, prompt: 'Use the chord to open Daily Blocks.', outcome: 'Navigated to Daily Blocks.' },
  { id: 'nav:o', track: 'navigation', guided: false, order: 28, prompt: 'Use the chord to navigate to Focus.', outcome: 'Navigated to Focus.' },
  { id: 'nav:g', track: 'navigation', guided: false, order: 29, prompt: 'Use the chord to open Goals.', outcome: 'Navigated to Goals.' },
  { id: 'nav:l', track: 'navigation', guided: false, order: 30, prompt: 'Use the chord to open Goals calendar.', outcome: 'Navigated to Goals calendar.' },
  { id: 'nav:p', track: 'navigation', guided: false, order: 31, prompt: 'Use the chord to open Promises.', outcome: 'Navigated to Promises.' },
  { id: 'nav:h', track: 'navigation', guided: false, order: 32, prompt: 'Use the chord to open Habit Tracker.', outcome: 'Navigated to Habit Tracker.' },
  { id: 'nav:n', track: 'navigation', guided: false, order: 33, prompt: 'Use the chord to open Analysis.', outcome: 'Navigated to Analysis.' },
  { id: 'nav:c', track: 'navigation', guided: false, order: 34, prompt: 'Use the chord to open Archive.', outcome: 'Navigated to Archive.' },
  { id: 'nav:f', track: 'navigation', guided: false, order: 35, prompt: 'Use the chord to open Flashback.', outcome: 'Navigated to Flashback.' },
  { id: 'nav:y', track: 'navigation', guided: false, order: 36, prompt: 'Use the chord to open Trophies.', outcome: 'Navigated to Trophies.' },
  { id: 'nav:b', track: 'navigation', guided: false, order: 37, prompt: 'Use the chord to open Task Matrix.', outcome: 'Navigated to Task Matrix.' },
  { id: 'nav:goal-calendar', track: 'navigation', guided: false, order: 38, prompt: 'Use the chord to open Goal Calendar.', outcome: 'Navigated to Goal Calendar.' },
  { id: 'nav:,', track: 'navigation', guided: false, order: 39, prompt: 'Use the chord to open Settings.', outcome: 'Navigated to Settings.' },
  { id: 'nav:challenges', track: 'navigation', guided: false, order: 40, prompt: 'Use the chord to open Today’s Challenges.', outcome: 'Opened Today’s Challenges.' },
  { id: 'nav:start-day', track: 'navigation', guided: false, order: 41, prompt: 'Use the chord to open Start Day planning.', outcome: 'Opened Start Day.' },
  { id: 'nav:close-day', track: 'navigation', guided: false, order: 42, prompt: 'Use the chord to open Day Closure review.', outcome: 'Opened Day Closure.' },
  { id: 'analysis:digest', track: 'navigation', guided: false, order: 43, prompt: 'Save an Analysis digest snapshot.', outcome: 'Analysis digest saved.' },

  // Tasks & Lists (Guided drills first)
  { id: 'list:next', track: 'tasks', guided: true, order: 1, prompt: 'Move focus down to the next task in the sample list.', outcome: 'Focus stepped to next task.' },
  { id: 'list:previous', track: 'tasks', guided: true, order: 2, prompt: 'Move focus back up to the previous task.', outcome: 'Focus stepped to previous task.' },
  { id: 'list:complete', track: 'tasks', guided: true, order: 3, prompt: 'Toggle completion on the currently focused task.', outcome: 'Focused task toggled done/active.' },
  { id: 'list:moveDown', track: 'tasks', guided: true, order: 4, prompt: 'Move the focused task down one slot in order.', outcome: 'Task shifted down in list order.' },
  { id: 'list:moveUp', track: 'tasks', guided: true, order: 5, prompt: 'Move the focused task back up one slot.', outcome: 'Task shifted up in list order.' },
  { id: 'list:selectNext', track: 'tasks', guided: true, order: 6, prompt: 'Extend multi-selection downward to include the next task.', outcome: 'Extended task selection downward.' },
  { id: 'list:actions', track: 'tasks', guided: true, order: 7, prompt: 'Open the actions menu for the focused task.', outcome: 'Task actions menu opened.' },
  { id: 'list:startFocus', track: 'tasks', guided: true, order: 8, prompt: 'Start a Focus session directly on the focused task.', outcome: 'Started Focus on selected task.' },
  { id: 'task:undo', track: 'tasks', guided: true, order: 9, prompt: 'Undo the last task change in your workspace.', outcome: 'Last task action undone.' },

  // Tasks & Lists (Additional row-click items)
  { id: 'list:selectPrevious', track: 'tasks', guided: false, order: 20, prompt: 'Extend multi-selection upward to include the previous task.', outcome: 'Extended task selection upward.' },
  { id: 'task:redo', track: 'tasks', guided: false, order: 21, prompt: 'Redo a task change that was just undone.', outcome: 'Task action redone.' },
  { id: 'tasks:search', track: 'tasks', guided: false, order: 22, prompt: 'Jump directly into the Tasks search box.', outcome: 'Tasks search input focused.' },
  { id: 'tasks:filter', track: 'tasks', guided: false, order: 23, prompt: 'Open or focus the filter controls on the current screen.', outcome: 'Screen filters toggled or focused.' },
  { id: 'tasks:bulkEdit', track: 'tasks', guided: false, order: 24, prompt: 'Toggle multi-select mode to bulk edit tasks at the bottom dock.', outcome: 'Tasks bulk selection toggled.' },
  { id: 'list:delete', track: 'tasks', guided: false, order: 26, prompt: 'Open the delete confirmation for a focused item.', outcome: 'Delete confirmation opened.' },
  { id: 'list:assignUntracked', track: 'tasks', guided: false, order: 27, prompt: 'Allocate untracked time directly to the focused task.', outcome: 'Untracked time assignment opened for task.' },
  { id: 'view:clearFilters', track: 'tasks', guided: false, order: 25, prompt: 'Clear active filters or search on the open screen.', outcome: 'Active filters cleared.' },
  { id: 'archive:search', track: 'tasks', guided: false, order: 25, prompt: 'Jump directly into the Archive search box.', outcome: 'Archive search input focused.' },
  { id: 'view:search', track: 'navigation', guided: false, order: 44, prompt: 'Focus the search bar on any searchable tab.', outcome: 'Tab search box focused.' },
  { id: 'view:new', track: 'navigation', guided: false, order: 45, prompt: 'Open the new-item composer on Goals, Habits, Promises, or Tasks.', outcome: 'New item composer opened.' },

  // Focus Timer (Guided drills)
  { id: 'focus:toggle', track: 'focus', guided: true, order: 1, prompt: 'Start or pause the active focus timer.', outcome: 'Timer state toggled.' },
  { id: 'focus:mode', track: 'focus', guided: true, order: 2, prompt: 'Cycle between Pomodoro, Ultradian, and Flow modes.', outcome: 'Cycled to next focus mode.' },
  { id: 'focus:skip', track: 'focus', guided: true, order: 3, prompt: 'Skip the current timer phase cleanly.', outcome: 'Advanced to next timer phase.' },
  { id: 'focus:zen', track: 'focus', guided: true, order: 4, prompt: 'Toggle distraction-free zen focus display.', outcome: 'Zen display toggled.' },
  { id: 'focus:queue', track: 'focus', guided: true, order: 5, prompt: 'Open the queued tasks drawer during Focus.', outcome: 'Focus tasks queue toggled.' },
  { id: 'focus:nextTask', track: 'focus', guided: true, order: 6, prompt: 'Advance to the next task in your Focus queue.', outcome: 'Switched to next queued task.' },
  { id: 'focus:prevTask', track: 'focus', guided: true, order: 7, prompt: 'Step back to the previous task in your Focus queue.', outcome: 'Switched to previous queued task.' },
  { id: 'focus:markDone', track: 'focus', guided: true, order: 8, prompt: 'Mark your current Focus task complete without leaving the timer.', outcome: 'Current Focus task marked done.' },
  { id: 'focus:end', track: 'focus', guided: true, order: 9, prompt: 'End the current Focus session early and log recorded time.', outcome: 'Focus session ended and recorded.' },
  { id: 'focus:ambient', track: 'focus', guided: false, order: 10, prompt: 'Open ambient sound options in the visible Focus or Break view.', outcome: 'Ambient sound options opened.' },
  { id: 'focus:notes', track: 'focus', guided: false, order: 11, prompt: 'Open session notes and focus the writing field.', outcome: 'Session notes opened.' },
  { id: 'focus:distraction', track: 'focus', guided: false, order: 12, prompt: 'Open the distraction parking field in the visible Focus session.', outcome: 'Distraction parking field focused.' },

  { id: 'focus:saveQueue', track: 'focus', guided: false, order: 14, prompt: 'Save the current Focus task queue changes inside the queue modal.', outcome: 'Focus task queue saved.' },

  { id: 'inspiration', track: 'focus', guided: false, order: 13, prompt: 'Open Break inspiration, or toggle the panel during Zen mode.', outcome: 'Break inspiration toggled.' },

  // Schedule (Guided drills first)
  { id: 'schedule:week', track: 'schedule', guided: true, order: 1, prompt: 'Switch the schedule grid to Week view.', outcome: 'Switched to Week view.' },
  { id: 'schedule:day', track: 'schedule', guided: true, order: 2, prompt: 'Switch the schedule grid to Day view.', outcome: 'Switched to Day view.' },
  { id: 'schedule:month', track: 'schedule', guided: true, order: 3, prompt: 'Switch the schedule grid to Month overview.', outcome: 'Switched to Month view.' },
  { id: 'schedule:next', track: 'schedule', guided: true, order: 4, prompt: 'Step forward to the next schedule range.', outcome: 'Moved to next date range.' },
  { id: 'schedule:previous', track: 'schedule', guided: true, order: 5, prompt: 'Step back to the previous schedule range.', outcome: 'Moved to previous date range.' },
  { id: 'day:today', track: 'schedule', guided: true, order: 6, prompt: 'Jump the schedule cursor back to Today.', outcome: 'Returned to Today.' },
  { id: 'schedule:now', track: 'schedule', guided: true, order: 7, prompt: 'Scroll the day timeline straight to the current time.', outcome: 'Scrolled timeline to Now.' },
  { id: 'schedule:newEvent', track: 'schedule', guided: true, order: 8, prompt: 'Open a new calendar event draft.', outcome: 'New schedule event drafted.' },
  { id: 'schedule:earlier', track: 'schedule', guided: true, order: 9, prompt: 'Nudge the selected calendar block earlier.', outcome: 'Calendar item moved earlier.' },
  { id: 'schedule:later', track: 'schedule', guided: true, order: 10, prompt: 'Nudge the selected calendar block later.', outcome: 'Calendar item moved later.' },
  { id: 'schedule:longer', track: 'schedule', guided: true, order: 11, prompt: 'Extend the duration of the selected calendar block.', outcome: 'Calendar item lengthened.' },
  { id: 'schedule:shorter', track: 'schedule', guided: true, order: 12, prompt: 'Shorten the duration of the selected calendar block.', outcome: 'Calendar item shortened.' },

  // Schedule (Additional row-click items)
  { id: 'schedule:add', track: 'schedule', guided: false, order: 26, prompt: 'Open the Schedule Add menu.', outcome: 'Add menu opened.' },
  { id: 'schedule:tasks', track: 'schedule', guided: false, order: 27, prompt: 'Toggle Day’s Tasks below the calendar header.', outcome: 'Day’s Tasks toggled.' },
  { id: 'schedule:plans', track: 'schedule', guided: false, order: 28, prompt: 'Toggle Reusable Plans.', outcome: 'Reusable Plans toggled.' },
  { id: 'schedule:dock', track: 'schedule', guided: false, order: 29, prompt: 'Switch the open Day’s Tasks or Reusable Plans panel between the row above the timeline and the right column in Day view.', outcome: 'Panel row / column layout switched.' },
  { id: 'schedule:dayEarlier', track: 'schedule', guided: false, order: 20, prompt: 'Move the selected calendar item one day earlier.', outcome: 'Moved item one day earlier.' },
  { id: 'schedule:dayLater', track: 'schedule', guided: false, order: 21, prompt: 'Move the selected calendar item one day later.', outcome: 'Moved item one day later.' },
  { id: 'day:previous', track: 'schedule', guided: false, order: 22, prompt: 'Move to the previous day in Schedule or Daily blocks.', outcome: 'Selected previous day.' },
  { id: 'day:next', track: 'schedule', guided: false, order: 23, prompt: 'Move to the next day in Schedule or Daily blocks.', outcome: 'Selected next day.' },
];

export const PRACTICE_SHORTCUT_CATALOG: Record<string, PracticeShortcutMeta> = Object.fromEntries(
  METADATA_LIST.map(item => [item.id, item]),
);

export function getPracticeMeta(id: string): PracticeShortcutMeta {
  const canonicalId = id === 'nav:kaalchakra' ? 'nav:goal-calendar' : id;
  return (
    PRACTICE_SHORTCUT_CATALOG[canonicalId] ?? {
      id: canonicalId,
      track: id.startsWith('focus:')
        ? 'focus'
        : id.startsWith('schedule:') || id.startsWith('day:')
          ? 'schedule'
          : id.startsWith('list:') || id.startsWith('task:') || id.startsWith('tasks:') || id.startsWith('archive:')
            ? 'tasks'
            : 'navigation',
      guided: false,
      order: 99,
      prompt: 'Press the highlighted shortcut keys below to practice.',
      outcome: 'Shortcut practiced.',
    }
  );
}

export function getGuidedStepsForTrack(
  track: PracticeTrackId,
  includeTaskBoards: boolean = FEATURES.taskBoards,
  includeTrophies: boolean = false,
): PracticeShortcutMeta[] {
  return METADATA_LIST.filter(
    item =>
      item.track === track &&
      item.guided &&
      (item.id !== 'nav:b' || includeTaskBoards) &&
      (item.id !== 'nav:y' || includeTrophies),
  ).sort((a, b) => a.order - b.order);
}

export interface PracticeMatchEvaluation {
  status: 'matched' | 'armed' | 'wrong-second-key' | 'ignored';
  armedKey?: string;
}

export function evaluatePracticeKeystroke(
  event: KeyboardEvent,
  binding: string,
  currentArmedKey: string,
  characterShortcutsEnabled: boolean,
): PracticeMatchEvaluation {
  if (!binding || !shortcutPermitted(binding, characterShortcutsEnabled)) {
    return { status: 'ignored' };
  }
  const parts = splitBinding(binding);
  if (parts.length >= 2) {
    const [first, second] = parts;
    if (currentArmedKey) {
      if (shortcutMatches(event, second)) {
        return { status: 'matched' };
      }
      if (shortcutMatches(event, first)) {
        return { status: 'armed', armedKey: first };
      }
      return { status: 'wrong-second-key' };
    }
    if (shortcutMatches(event, first)) {
      return { status: 'armed', armedKey: first };
    }
    return { status: 'ignored' };
  }
  if (shortcutMatches(event, parts[0])) {
    return { status: 'matched' };
  }
  return { status: 'ignored' };
}

export function listAllPracticeTrackIds(): PracticeTrackId[] {
  return PRACTICE_TRACKS.map(track => track.id);
}

export function findShortcutLabel(id: string): string {
  return REMAPPABLE_SHORTCUTS.find(item => item.id === id)?.label ?? id;
}

export function resolvePracticeBinding(bindings: Record<string, string>, id: string): string {
  return shortcutBinding(bindings, id);
}
