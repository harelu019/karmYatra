import { FEATURES } from '@/lib/features';
import { shortcutBinding, shortcutPermitted } from '@/hooks/useKeyboardShortcuts';

export interface ShortcutHintItem {
  id: string;
  label: string;
  binding: string;
}

export interface ShortcutHintGroup {
  id: 'screen' | 'focused' | 'global';
  title: string;
  items: ShortcutHintItem[];
}

export interface ContextualHintsOptions {
  route: string;
  subTab?: string;
  hasFocusedItem: boolean;
  bindings: Record<string, string>;
  enableCharacterShortcuts: boolean;
  includeTaskBoards?: boolean;
  includeTrophies?: boolean;
}

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Today',
  '/tasks': 'Tasks',
  '/boards': 'Matrix & Boards',
  '/schedule': 'Schedule',
  '/daily-blocks': 'Daily Blocks',
  '/focus': 'Focus',
  '/goals': 'Goals',
  '/promises': 'Promises',
  '/habit-tracker': 'Habit Tracker',
  '/accomplishments': 'Archive',
  '/analysis': 'Analysis',
  '/flashback': 'Flashback',
  '/trophies': 'Trophies',
  '/settings': 'Settings',
  '/guide': 'Guide',
};

export function routeHintTitle(route: string, subTab?: string): string {
  const clean = route.split('?')[0] || '/';
  const base = ROUTE_TITLES[clean] ?? 'This screen';
  return subTab ? `${base} · ${subTab}` : base;
}

export function buildContextualHintsChart(options: ContextualHintsOptions): ShortcutHintGroup[] {
  const {
    route,
    subTab,
    hasFocusedItem,
    bindings,
    enableCharacterShortcuts,
    includeTaskBoards = FEATURES.taskBoards,
    includeTrophies = false,
  } = options;
  const cleanRoute = route.split('?')[0] || '/';
  const normalizedSubTab = subTab?.trim().toLowerCase() ?? '';

  const resolve = (id: string, label: string): ShortcutHintItem | null => {
    if (id === 'nav:b' && !includeTaskBoards) return null;
    if (id === 'nav:y' && !includeTrophies) return null;
    const binding = shortcutBinding(bindings, id);
    if (!binding || !shortcutPermitted(binding, enableCharacterShortcuts)) return null;
    return { id, label, binding };
  };

  const compact = (entries: Array<ShortcutHintItem | null>): ShortcutHintItem[] =>
    entries.filter((entry): entry is ShortcutHintItem => Boolean(entry));

  let screenItems: ShortcutHintItem[] = [];
  let focusedItems: ShortcutHintItem[] = [];

  if (cleanRoute === '/') {
    screenItems = compact([
      resolve('nav:list', 'Today tasks list'),
      resolve('list:delete', 'Trash focused task'),
      resolve('tasks:filter', 'Category filters'),
      resolve('view:clearFilters', 'Clear filter'),
      resolve('quickSchedule', 'Quick schedule'),
      resolve('nav:challenges', 'Today’s Challenges'),
      resolve('nav:start-day', 'Start Day'),
      resolve('nav:close-day', 'Day Closure'),
    ]);
  } else if (cleanRoute === '/tasks') {
    screenItems = compact([
      resolve('nav:list', 'Focus Today tasks list'),
      resolve('list:delete', 'Trash focused task'),
      resolve('tasks:search', 'Toggle search (// for /)'),
      resolve('tasks:filter', 'Toggle filters'),
      resolve('tasks:bulkEdit', 'Toggle bulk edit'),
      resolve('view:clearFilters', 'Clear filters'),
      resolve('view:new', 'New task'),
      { id: 'tabs:arrows', label: 'Switch sub-tab', binding: 'ArrowLeft / ArrowRight' },
      resolve('tab:previous', 'Previous view'),
      resolve('tab:next', 'Next view'),
      resolve('task:undo', 'Undo'),
      resolve('task:redo', 'Redo'),
    ]);
  } else if (cleanRoute === '/boards') {
    screenItems = compact([
      resolve('nav:list', 'Focus board'),
      resolve('tasks:filter', 'Range & filters'),
      resolve('view:clearFilters', 'Reset filters'),
      resolve('view:new', 'Add task'),
      resolve('list:delete', 'Trash focused task'),
      resolve('tab:previous', 'Previous view / range'),
      resolve('tab:next', 'Next view / range'),
      { id: 'boards:arrows', label: 'Move across cards', binding: 'Arrow keys' },
    ]);
  } else if (cleanRoute === '/schedule') {
    screenItems = compact([
      resolve('schedule:day', 'Day view'),
      resolve('schedule:week', 'Week view'),
      resolve('schedule:month', 'Month view'),
      resolve('day:today', 'Jump to Today'),
      resolve('day:previous', 'Previous day'),
      resolve('day:next', 'Next day'),
      resolve('schedule:now', 'Scroll to Now'),
      resolve('schedule:previous', 'Previous range'),
      resolve('schedule:next', 'Next range'),
      resolve('schedule:newEvent', 'New event'),
      resolve('schedule:add', 'Open Add menu'),
      resolve('schedule:tasks', 'Day’s Tasks'),
      resolve('view:search', 'Search day’s tasks (// for /)'),
      resolve('schedule:plans', 'Reusable Plans'),
      resolve('schedule:dock', 'Panel row / column'),
      resolve('list:delete', 'Delete focused item'),
      resolve('tasks:filter', 'Display options'),
    ]);
  } else if (cleanRoute === '/daily-blocks') {
    screenItems = compact([
      resolve('day:today', 'Today'),
      resolve('day:previous', 'Previous day'),
      resolve('day:next', 'Next day'),
      resolve('view:new', 'Add block'),
      resolve('nav:list', 'Focus blocks'),
      resolve('list:delete', 'Delete focused block'),
    ]);
  } else if (cleanRoute === '/focus') {
    if (normalizedSubTab.startsWith('break')) {
      screenItems = compact([
        resolve('focus:toggle', 'Start / end break'),
        resolve('focus:end', 'End break'),
        resolve('focus:zen', 'Zen break display'),
        resolve('inspiration', 'Break inspiration'),
        resolve('focus:ambient', 'Ambient sound'),
        resolve('focus:notes', 'Break notes'),
        resolve('list:delete', 'Delete focused break'),
        { id: 'tabs:arrows', label: 'Switch sub-tab', binding: 'ArrowLeft / ArrowRight' },
        resolve('tab:previous', 'Previous Focus view'),
        resolve('tab:next', 'Next Focus view'),
      ]);
    } else if (normalizedSubTab.startsWith('stats')) {
      screenItems = compact([
        resolve('view:search', 'Search history (// for /)'),
        resolve('list:delete', 'Delete focused session'),
        resolve('nav:list', 'Focus history list'),
        { id: 'tabs:arrows', label: 'Switch sub-tab', binding: 'ArrowLeft / ArrowRight' },
        resolve('tab:previous', 'Previous Focus view'),
        resolve('tab:next', 'Next Focus view'),
      ]);
    } else if (normalizedSubTab.startsWith('notes')) {
      screenItems = compact([
        resolve('view:search', 'Search notes (// for /)'),
        resolve('nav:list', 'Focus notes list'),
        { id: 'tabs:arrows', label: 'Switch sub-tab', binding: 'ArrowLeft / ArrowRight' },
        resolve('tab:previous', 'Previous Focus view'),
        resolve('tab:next', 'Next Focus view'),
      ]);
    } else {
      screenItems = compact([
        resolve('focus:toggle', 'Start / pause'),
        resolve('focus:mode', 'Cycle mode'),
        resolve('focus:skip', 'Skip phase'),
        resolve('focus:queue', 'Focus queue'),
        resolve('focus:saveQueue', 'Save focus queue'),
        resolve('focus:prevTask', 'Prev queue task'),
        resolve('focus:nextTask', 'Next queue task'),
        resolve('focus:markDone', 'Mark task done'),
        resolve('focus:zen', 'Zen display'),
        resolve('focus:end', 'End session'),
        resolve('inspiration', 'Break inspiration'),
        resolve('focus:ambient', 'Ambient sound'),
        resolve('focus:notes', 'Session notes'),
        resolve('focus:distraction', 'Park distraction'),
        { id: 'tabs:arrows', label: 'Switch sub-tab', binding: 'ArrowLeft / ArrowRight' },
        resolve('tab:previous', 'Previous Focus view'),
        resolve('tab:next', 'Next Focus view'),
      ]);
    }
  } else if (cleanRoute === '/goals') {
    screenItems = compact([
      resolve('view:new', 'New goal'),
      resolve('nav:list', 'Focus goal wall'),
      resolve('list:delete', 'Delete focused goal'),
      { id: 'tabs:arrows', label: 'Switch sub-tab', binding: 'ArrowLeft / ArrowRight' },
      resolve('tab:previous', 'Wall / Calendar'),
    ]);
  } else if (cleanRoute === '/promises') {
    screenItems = compact([
      resolve('view:new', 'Add promise'),
      resolve('nav:list', 'Focus promise wall'),
      resolve('list:delete', 'Delete focused promise'),
      { id: 'tabs:arrows', label: 'Switch sub-tab', binding: 'ArrowLeft / ArrowRight' },
      resolve('tab:previous', 'Active / Archived'),
    ]);
  } else if (cleanRoute === '/habit-tracker') {
    screenItems = compact([
      resolve('view:search', 'Toggle search (// for /)'),
      resolve('view:new', 'New habit'),
      resolve('tasks:filter', 'Archived / filters'),
      resolve('view:clearFilters', 'Clear search'),
      resolve('nav:list', 'Focus habit list'),
    ]);
  } else if (cleanRoute === '/accomplishments') {
    screenItems = compact([
      resolve('archive:search', 'Toggle search (// for /)'),
      resolve('tasks:filter', 'Focus filters'),
      resolve('view:clearFilters', 'Clear filters'),
      resolve('nav:list', 'Focus entries'),
    ]);
  } else if (cleanRoute === '/analysis') {
    screenItems = compact([
      resolve('tasks:filter', 'Time range filters'),
      resolve('view:clearFilters', 'Reset range'),
      { id: 'tabs:arrows', label: 'Switch sub-tab', binding: 'ArrowLeft / ArrowRight' },
      resolve('tab:next', 'Next tab'),
      resolve('analysis:digest', 'Save digest'),
    ]);
  } else if (cleanRoute === '/settings') {
    screenItems = compact([
      resolve('view:search', 'Toggle search (// for /)'),
      resolve('view:clearFilters', 'Clear search'),
      { id: 'tabs:arrows', label: 'Switch category', binding: 'ArrowLeft / ArrowRight' },
      resolve('tab:previous', 'Previous category'),
      resolve('tab:next', 'Next category'),
    ]);
  } else {
    screenItems = compact([
      resolve('nav:list', 'Focus main area'),
    ]);
  }

  if (hasFocusedItem) {
    if (cleanRoute === '/schedule') {
      focusedItems = compact([
        resolve('schedule:earlier', 'Move earlier'),
        resolve('schedule:later', 'Move later'),
        resolve('schedule:shorter', 'Shorten'),
        resolve('schedule:longer', 'Lengthen'),
        resolve('schedule:dayEarlier', 'Previous day'),
        resolve('schedule:dayLater', 'Next day'),
      ]);
    } else if (cleanRoute === '/' || cleanRoute === '/tasks' || cleanRoute === '/boards') {
      focusedItems = compact([
        resolve('list:complete', 'Toggle done'),
        resolve('list:startFocus', 'Start Focus'),
        resolve('list:assignUntracked', 'Assign untracked time'),
        ...(cleanRoute === '/boards'
          ? []
          : [
              resolve('list:moveUp', 'Move up'),
              resolve('list:moveDown', 'Move down'),
              { id: 'task:details', label: 'Task details', binding: 'ArrowRight' },
              { id: 'task:select', label: 'Select task', binding: 'Shift' },
              ...(cleanRoute === '/tasks' ? [{ id: 'task:subtask', label: 'Nest / un-nest subtask', binding: 'ArrowLeft' }] : []),
              resolve('list:actions', 'Actions menu'),
            ]),
        resolve('list:previous', 'Previous item'),
        resolve('list:next', 'Next item'),
      ]);
    }
  }

  const globalItems = compact([
    resolve('commandPalette', 'Command palette'),
    resolve('quickAdd', 'Quick add task'),
    resolve('focus', 'Toggle Focus'),
    ...(cleanRoute === '/focus' ? [] : [resolve('inspiration', 'Break inspiration')]),
    resolve('nav:t', 'Go to Today'),
    resolve('nav:k', 'Go to Tasks'),
    resolve('nav:calendar', 'Go to Schedule'),
    resolve('help', 'All shortcuts'),
  ]);

  const groups: ShortcutHintGroup[] = [];
  if (screenItems.length) {
    groups.push({ id: 'screen', title: routeHintTitle(cleanRoute, subTab), items: screenItems });
  }
  if (focusedItems.length) {
    groups.push({ id: 'focused', title: 'Focused item', items: focusedItems });
  }
  if (globalItems.length) {
    groups.push({ id: 'global', title: 'Global', items: globalItems });
  }
  return groups;
}
