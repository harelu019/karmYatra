import { OPEN_INSPIRATION_EVENT } from '@/utils/breakInspiration';
import { FEATURES } from '@/lib/features';
import React from 'react';
import { useLocation } from 'wouter';
import { toast } from '@/lib/toast';
import { FocusedDelete } from "@/components/FocusedDelete";
import { useTasks } from '@/hooks/useTasks';
import { useSettings } from '@/context/SettingsContext';
const KeybindsHintsOverlay = React.lazy(() =>
  import('@/components/shortcuts/KeybindsHintsOverlay').then((m) => ({ default: m.KeybindsHintsOverlay })),
);
const KeyboardShortcutsModal = React.lazy(() =>
  import('@/components/KeyboardShortcutsModal').then((m) => ({ default: m.KeyboardShortcutsModal })),
);
import {
  NAV_SHORTCUTS, OPEN_SHORTCUTS_EVENT, SEQUENCE_TIMEOUT_MS, REMAPPABLE_SHORTCUTS, openKeyboardOverlay,
  isTypingTarget, shortcutMatches, shortcutBinding, shortcutPermitted, useShortcutHints,
} from '@/hooks/useKeyboardShortcuts';
import { nextWorkspaceTab, splitBinding } from '@/utils/keyboardPolicy';
import {
  activeKeyboardItems, FOCUS_TODAY_TASKS_EVENT, focusKeyboardElement, focusPrimaryWorkspace, focusWorkspaceShell,
  installKeyboardModalityTracker, isOrphanedKeyboardFocus, isTrappedKeyboardFocus, openWorkspaceAction,
  rememberKeyboardFocus, requestFocusTodayTasks, resolveFocusTasksTarget, visibleKeyboardElements,
} from '@/utils/workspaceKeyboardFocus';

const gridKey = (key: string) => ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key);
const ownsArrows = (target: HTMLElement) => target.closest('[role="listbox"], [role="tablist"], [role="radiogroup"], [role="menu"], [role="grid"], [role="tree"], select');
const MODIFIER_HOLD_DELAY_MS = 220;

function detectActiveSubTab(): string | undefined {
  const main = document.getElementById('workspace-main');
  if (!main) return undefined;
  const bar = visibleKeyboardElements(main, '[data-keyboard-tabs-primary]')[0];
  if (!bar) return undefined;
  const selected = visibleKeyboardElements(bar, 'button, [role="tab"], a[href]')
    .find(tab => tab.matches('[aria-selected="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"]), [data-state="active"]'));
  const text = selected?.textContent?.trim();
  return text || undefined;
}

interface HoldHintsState {
  key: 'Alt';
  modifierLabel: string;
  route: string;
  subTab?: string;
  hasFocusedItem: boolean;
}

export function GlobalShortcuts() {
  const [location, navigate] = useLocation();
  const { settings } = useSettings();
  const hints = useShortcutHints(settings);
  const { undoLastTaskAction, redoLastTaskAction, canUndoTaskAction, canRedoTaskAction } = useTasks();
  const [helpOpen, setHelpOpen] = React.useState(false);
  const [holdHints, setHoldHints] = React.useState<HoldHintsState | null>(null);
  const armed = React.useRef('');
  const timeout = React.useRef<ReturnType<typeof setTimeout>>();
  const holdTimer = React.useRef<ReturnType<typeof setTimeout>>();
  const opener = React.useRef<HTMLElement | null>(null);
  const previousRoute = React.useRef('/');
  const taskAnchor = React.useRef<HTMLElement | null>(null);
  const bindings = settings.keyboardBindings;
  const sequences = React.useMemo(() => REMAPPABLE_SHORTCUTS.filter(item => item.id.startsWith('nav:'))
    .flatMap(item => {
      if (item.id === 'nav:b' && (!FEATURES.taskBoards || !settings.showMatrixTab)) return [];
      if (item.id === 'nav:y' && !settings.showTrophiesTab) return [];
      const binding = shortcutBinding(bindings, item.id);
      const [first, second] = splitBinding(binding);
      return second && shortcutPermitted(binding, settings.enableCharacterShortcuts) ? [{ ...item, first, second }] : [];
    }), [bindings, settings.enableCharacterShortcuts, settings.showMatrixTab, settings.showTrophiesTab]);

  const disarm = React.useCallback(() => {
    if (timeout.current !== undefined) clearTimeout(timeout.current);
    timeout.current = undefined;
    if (!armed.current) return;
    armed.current = '';
  }, []);

  const clearHoldHints = React.useCallback(() => {
    if (holdTimer.current !== undefined) clearTimeout(holdTimer.current);
    holdTimer.current = undefined;
    setHoldHints(null);
  }, []);

  const showHelp = React.useCallback((anchor?: HTMLElement) => {
    clearHoldHints();
    opener.current = anchor ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setHelpOpen(true);
  }, [clearHoldHints]);

  React.useEffect(() => {
    const show = (event: Event) => showHelp((event as CustomEvent<HTMLElement>).detail);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, show);
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, show);
  }, [showHelp]);

  React.useEffect(() => {
    clearHoldHints();
    if (!hints || helpOpen) return;

    const handleHoldDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.getModifierState('AltGraph')) {
        clearHoldHints();
        return;
      }
      if (event.key === 'Alt' && !event.ctrlKey && !event.metaKey) {
        if (event.repeat || armed.current || openKeyboardOverlay()) return;
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (isTypingTarget(target)) return;
        if (holdTimer.current !== undefined) clearTimeout(holdTimer.current);
        holdTimer.current = setTimeout(() => {
          holdTimer.current = undefined;
          if (armed.current || openKeyboardOverlay() || document.visibilityState === 'hidden' || !document.hasFocus()) return;
          if (isTypingTarget(document.activeElement)) return;
          setHoldHints({
            key: 'Alt',
            modifierLabel: 'Alt',
            route: location,
            subTab: detectActiveSubTab(),
            hasFocusedItem: document.activeElement instanceof HTMLElement && document.activeElement.hasAttribute('data-keyboard-item'),
          });
        }, MODIFIER_HOLD_DELAY_MS);
        return;
      }
      // Dismiss immediately once user presses any companion or other key.
      if (event.key !== 'Shift') clearHoldHints();
    };

    const handleHoldUp = (event: KeyboardEvent) => {
      if (event.key === 'Alt') {
        clearHoldHints();
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (isTypingTarget(event.target) || openKeyboardOverlay()) clearHoldHints();
    };

    window.addEventListener('keydown', handleHoldDown, true);
    window.addEventListener('keyup', handleHoldUp, true);
    window.addEventListener('pointerdown', clearHoldHints, true);
    window.addEventListener('blur', clearHoldHints);
    document.addEventListener('visibilitychange', clearHoldHints);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      window.removeEventListener('keydown', handleHoldDown, true);
      window.removeEventListener('keyup', handleHoldUp, true);
      window.removeEventListener('pointerdown', clearHoldHints, true);
      window.removeEventListener('blur', clearHoldHints);
      document.removeEventListener('visibilitychange', clearHoldHints);
      document.removeEventListener('focusin', handleFocusIn);
      clearHoldHints();
    };
  }, [clearHoldHints, helpOpen, hints, location]);

  React.useEffect(() => {
    if (!settings.enableShortcuts) return;
    let shiftTap: { target: HTMLElement; taskId: string } | null = null;
    const clearShiftTap = () => { shiftTap = null; };
    const onShiftDown = (event: KeyboardEvent) => {
      if (event.key !== 'Shift') {
        shiftTap = null;
        return;
      }
      if (
        event.repeat ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.getModifierState('AltGraph') ||
        openKeyboardOverlay() ||
        isTypingTarget(event.target)
      ) {
        shiftTap = null;
        return;
      }
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!target?.matches('[data-keyboard-item][data-task-open]') || target.closest('[data-route-inactive], [inert]')) {
        shiftTap = null;
        return;
      }
      const taskId = target.dataset.taskId || target.dataset.focusedDeleteTask || target.dataset.keyboardItem || '';
      shiftTap = taskId ? { target, taskId } : null;
    };
    const onShiftUp = (event: KeyboardEvent) => {
      if (event.key !== 'Shift') return;
      window.dispatchEvent(new Event('karmyatra:selection-sweep-end'));
      const candidate = shiftTap;
      shiftTap = null;
      if (
        !candidate ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        openKeyboardOverlay() ||
        candidate.target !== document.activeElement ||
        !candidate.target.isConnected ||
        candidate.target.closest('[data-route-inactive], [inert]')
      ) {
        return;
      }
      event.preventDefault();
      candidate.target.dispatchEvent(new CustomEvent('karmyatra:toggle-selection', {
        bubbles: true,
        detail: candidate.taskId,
      }));
    };
    const onFocusIn = (event: FocusEvent) => {
      if (shiftTap && event.target !== shiftTap.target) shiftTap = null;
    };
    window.addEventListener('keydown', onShiftDown, true);
    window.addEventListener('keyup', onShiftUp, true);
    window.addEventListener('pointerdown', clearShiftTap, true);
    window.addEventListener('blur', clearShiftTap);
    document.addEventListener('visibilitychange', clearShiftTap);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      window.removeEventListener('keydown', onShiftDown, true);
      window.removeEventListener('keyup', onShiftUp, true);
      window.removeEventListener('pointerdown', clearShiftTap, true);
      window.removeEventListener('blur', clearShiftTap);
      document.removeEventListener('visibilitychange', clearShiftTap);
      document.removeEventListener('focusin', onFocusIn, true);
      shiftTap = null;
    };
  }, [settings.enableShortcuts]);

  React.useEffect(() => {
    installKeyboardModalityTracker();
    disarm();
    taskAnchor.current = null;
    const main = document.getElementById('workspace-main');
    const isMeaningfulTarget = (el: unknown): el is HTMLElement =>
      el instanceof HTMLElement && el !== document.body && el !== document.documentElement;
    let lastValidTarget: HTMLElement | null = isMeaningfulTarget(document.activeElement) ? document.activeElement : null;
    const remember = (event: FocusEvent) => {
      const element = event.target;
      if (isMeaningfulTarget(element)) {
        lastValidTarget = element;
      } else {
        lastValidTarget = null;
      }
      if (main && element instanceof HTMLElement && main.contains(element) && element.hasAttribute('data-keyboard-item')) {
        taskAnchor.current = element;
        rememberKeyboardFocus(location, main, element);
      } else if (element instanceof HTMLElement && !element.closest('[data-task-reorder-row]')) {
        taskAnchor.current = null;
      }
    };
    let restorationFrame = 0;
    const checkOrphanedFocus = () => {
      if (restorationFrame || document.visibilityState === 'hidden') return;
      const currentTarget = taskAnchor.current;
      const orphanedListItem = Boolean(currentTarget && !currentTarget.isConnected);
      const active = document.activeElement;
      const orphanedActive = !orphanedListItem && lastValidTarget !== null && isOrphanedKeyboardFocus(active);
      if (!orphanedListItem && !orphanedActive) return;
      const removed = currentTarget;
      restorationFrame = requestAnimationFrame(() => {
        restorationFrame = 0;
        if (document.visibilityState === 'hidden' || !document.hasFocus()) return;
        const overlay = openKeyboardOverlay();
        if (overlay && !overlay.hasAttribute('data-break-immersive-overlay')) return;
        if (orphanedListItem && taskAnchor.current === removed && removed && !removed.isConnected && document.activeElement === document.body) {
          taskAnchor.current = null;
          focusPrimaryWorkspace(location);
          return;
        }
        if (isOrphanedKeyboardFocus(document.activeElement)) {
          focusWorkspaceShell();
        }
      });
    };
    const mutations = new MutationObserver(checkOrphanedFocus);
    let observing = false;
    const ensureObserving = () => {
      if (observing) return;
      observing = true;
      if (main) {
        mutations.observe(main, { childList: true, subtree: true });
      } else {
        mutations.observe(document.body, { childList: true });
      }
    };
    const stopObservingIfIdle = () => {
      if (!observing) return;
      if (taskAnchor.current || lastValidTarget !== null) return;
      mutations.disconnect();
      observing = false;
    };
    const onFocusIn = (event: FocusEvent) => {
      remember(event);
      if (taskAnchor.current || lastValidTarget !== null) {
        ensureObserving();
      } else {
        stopObservingIfIdle();
      }
    };
    const onFocusOut = () => {
      // Delay briefly so moving focus between two controls keeps the observer alive.
      requestAnimationFrame(() => {
        if (taskAnchor.current && !taskAnchor.current.isConnected) {
          checkOrphanedFocus();
          return;
        }
        if (!isMeaningfulTarget(document.activeElement)) {
          lastValidTarget = null;
          stopObservingIfIdle();
        } else if (lastValidTarget && !lastValidTarget.isConnected) {
          lastValidTarget = isMeaningfulTarget(document.activeElement) ? document.activeElement : null;
          stopObservingIfIdle();
        }
      });
    };
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      mutations.disconnect();
      observing = false;
      cancelAnimationFrame(restorationFrame);
    };
  }, [location, disarm]);

  React.useEffect(() => {
    function jump(id: string) {
      if (id === 'nav:list') {
        const overlay = openKeyboardOverlay();
        if (overlay?.hasAttribute('data-keyboard-primary-overlay')) {
          focusPrimaryWorkspace(location, true, true);
          return;
        }
        const target = resolveFocusTasksTarget(location);
        requestFocusTodayTasks(target.scope);
        if (target.navigateTo) {
          navigate(target.navigateTo);
        }
        window.dispatchEvent(new CustomEvent(FOCUS_TODAY_TASKS_EVENT, { detail: { scope: target.scope } }));
        return;
      }
      const destination = NAV_SHORTCUTS.find(item => `nav:${item.key}` === id);
      if (destination) {
        navigate(destination.href);
        requestAnimationFrame(() => {
          if (!openKeyboardOverlay() && !(document.activeElement instanceof HTMLElement &&
            document.activeElement.closest('#workspace-main'))) document.getElementById('workspace-main')?.focus({ preventScroll: true });
        });
      } else openWorkspaceAction(navigate, id.slice(4));
    }

    // Capture navigation sequences before a second key can be claimed by a page command.
    function sequence(event: KeyboardEvent) {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const overlay = openKeyboardOverlay();
      const allowedOverlay = overlay?.hasAttribute('data-keyboard-primary-overlay');
      if (event.key === 'Escape' && !event.isComposing && !event.getModifierState('AltGraph') && (armed.current || holdTimer.current !== undefined)) {
        const hadArmed = Boolean(armed.current);
        disarm();
        clearHoldHints();
        if (hadArmed) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (!settings.enableShortcuts || event.defaultPrevented || event.isComposing || event.getModifierState('AltGraph') ||
        event.key === 'Escape' || isTypingTarget(target) || (overlay && !allowedOverlay)) {
        disarm();
        return;
      }
      if (event.repeat) return;
      const consume = () => { event.preventDefault(); event.stopPropagation(); };
      if (armed.current) {
        const match = sequences.find(entry => entry.first === armed.current && shortcutMatches(event, entry.second));
        disarm();
        if (match && (!allowedOverlay || match.id === 'nav:list')) { consume(); jump(match.id); }
        return;
      }
      const start = sequences.find(entry => (!allowedOverlay || entry.id === 'nav:list') && shortcutMatches(event, entry.first));
      if (!start || (target && gridKey(event.key) && ownsArrows(target))) return;
      consume();
      clearHoldHints();
      armed.current = start.first;
      timeout.current = setTimeout(disarm, settings.sequenceTimeoutMs || SEQUENCE_TIMEOUT_MS);
    }

    function onKey(event: KeyboardEvent) {
      if (event.isComposing || event.getModifierState('AltGraph')) return;
      if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.closest('[data-keyboard-recorder]')) return;
        const wasPrevented = event.defaultPrevented;
        requestAnimationFrame(() => {
          if (document.visibilityState === 'hidden' || !document.hasFocus()) return;
          const openOverlay = openKeyboardOverlay();
          if (openOverlay && !openOverlay.hasAttribute('data-break-immersive-overlay')) {
            if (isOrphanedKeyboardFocus(document.activeElement)) {
              focusKeyboardElement(openOverlay as HTMLElement);
            }
            return;
          }
          const active = document.activeElement;
          const main = document.getElementById('workspace-main');
          if (openOverlay?.hasAttribute('data-break-immersive-overlay')) {
            if (isOrphanedKeyboardFocus(active)) {
              focusKeyboardElement(openOverlay as HTMLElement);
            }
            return;
          }
          const orphaned = isOrphanedKeyboardFocus(active);
          const expandableOpen = Boolean(active instanceof HTMLElement && active.closest('[aria-expanded="true"]'));
          if (orphaned || ((!wasPrevented || !expandableOpen) && isTrappedKeyboardFocus(active, main))) {
            if (active instanceof HTMLElement && active !== document.body && active !== main) {
              active.blur();
            }
            focusWorkspaceShell();
          }
        });
        return;
      }
      if (event.defaultPrevented) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const overlay = openKeyboardOverlay();
      if (event.key === 'Tab' && overlay?.getAttribute('aria-modal') === 'true' && !overlay.hasAttribute('data-state')) {
        const stops = visibleKeyboardElements(overlay, 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]')
          .filter(element => element.tabIndex >= 0);
        const index = target ? stops.indexOf(target) : -1;
        if (index < 0 || (event.shiftKey ? index === 0 : index === stops.length - 1)) {
          event.preventDefault();
          focusKeyboardElement(stops[event.shiftKey ? stops.length - 1 : 0] ?? overlay as HTMLElement);
        }
        return;
      }
      const matches = (id: string) => {
        const binding = shortcutBinding(bindings, id);
        return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event, binding);
      };
      const trigger = (action: () => void) => {
        event.preventDefault();
        if (!event.repeat) action();
      };
      const inSearchOrFilterControl = Boolean(target?.closest(
        '[data-keyboard-search], [data-keyboard-archive-search], [data-keyboard-filter-bar], input[type="search"], [role="searchbox"]',
      ));
      const allowedFilterOverlay = Boolean(overlay && !overlay.hasAttribute('aria-modal'));
      if (settings.enableShortcuts && (!overlay || allowedFilterOverlay) && (!isTypingTarget(target) || inSearchOrFilterControl) && matches('view:clearFilters')) {
        return trigger(() => {
          window.dispatchEvent(new Event('karmyatra:clear-filters'));
        });
      }
      const isSearchShortcut =
        matches('view:search') ||
        (location.startsWith('/tasks') && matches('tasks:search')) ||
        (location.startsWith('/accomplishments') && matches('archive:search'));
      if (
        settings.enableShortcuts &&
        overlay &&
        !isTypingTarget(target) &&
        !target?.closest('[data-keyboard-recorder]') &&
        overlay.getAttribute('role') !== 'alertdialog' &&
        isSearchShortcut
      ) {
        const modalSearch = visibleKeyboardElements(overlay, '[data-keyboard-search]:not(:disabled)')[0] as HTMLInputElement | undefined;
        if (modalSearch) {
          return trigger(() => {
            modalSearch.focus();
            modalSearch.select();
          });
        }
      }
      if (!settings.enableShortcuts || isTypingTarget(target) || (overlay && !overlay.hasAttribute('data-keyboard-primary-overlay'))) return;

      const tabDirection = matches('tab:previous') ? -1 : matches('tab:next') ? 1 : 0;
      const inlineTabBar = target?.closest<HTMLElement>('[data-keyboard-tabs], [role="tablist"]');
      const arrowDir = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        ? event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
        : 0;
      const focusArrow = inlineTabBar && !inlineTabBar.hasAttribute('data-keyboard-radix-tabs') ? arrowDir : 0;
      const workspaceArrow = !inlineTabBar && arrowDir && !overlay &&
        !location.startsWith('/schedule') && !location.startsWith('/daily-blocks') &&
        !target?.closest('[data-keyboard-filter-bar], [data-keyboard-calendar], [data-keyboard-grid-2d], [data-keyboard-item], [data-subtask-open], [role="slider"], [role="spinbutton"], [role="separator"], [data-goal-id], [contenteditable]')
        ? arrowDir : 0;
      if (tabDirection || focusArrow || workspaceArrow) {
        const root = overlay ?? document.getElementById('workspace-main');
        const bar = inlineTabBar ?? (root
          ? visibleKeyboardElements(root, '[data-keyboard-tabs-primary]')[0]
            ?? (tabDirection ? visibleKeyboardElements(root, '[data-keyboard-tabs], [role="tablist"]')[0] : undefined)
          : undefined);
        if (bar) {
          const tabs = visibleKeyboardElements(
            bar,
            'button:not([data-keyboard-tab-skip]), [role="tab"]:not([data-keyboard-tab-skip]), a[href]:not([data-keyboard-tab-skip])',
          );
          const current = tabs.findIndex(tab => tab === target || tab.contains(target));
          const selected = tabs.findIndex(tab => tab.matches('[aria-selected="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"]), [data-state="active"]'));
          const index = nextWorkspaceTab(tabs.length, current, selected, tabDirection || focusArrow || workspaceArrow);
          const next = index === undefined ? undefined : tabs[index];
          if (next) return trigger(() => {
            const keepWorkspaceFocus = Boolean(tabDirection || workspaceArrow);
            if (keepWorkspaceFocus) {
              const previousNonTabFocus =
                target && !bar.contains(target) && target !== document.body ? target : null;
              if (next.matches('[role="tab"]') && bar.matches('[data-keyboard-radix-tabs]')) {
                // Radix tabs activate through Enter, including those using manual activation.
                next.focus({ preventScroll: true });
                next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
                next.click();
              } else {
                next.click();
              }
              requestAnimationFrame(() => {
                if (document.visibilityState === 'hidden' || !document.hasFocus()) return;
                if (openKeyboardOverlay() && !overlay?.hasAttribute('data-keyboard-primary-overlay')) return;
                const activeNow = document.activeElement;
                if (
                  activeNow === next ||
                  (activeNow instanceof HTMLElement && bar.contains(activeNow)) ||
                  isOrphanedKeyboardFocus(activeNow)
                ) {
                  if (
                    previousNonTabFocus &&
                    previousNonTabFocus.isConnected &&
                    previousNonTabFocus.getClientRects().length > 0 &&
                    !bar.contains(previousNonTabFocus) &&
                    !isOrphanedKeyboardFocus(previousNonTabFocus)
                  ) {
                    previousNonTabFocus.focus({ preventScroll: true });
                  } else {
                    if (activeNow instanceof HTMLElement && activeNow !== document.body) {
                      activeNow.blur();
                    }
                    focusWorkspaceShell();
                  }
                }
              });
            } else {
              next.click();
              next.focus({ preventScroll: true });
            }
          });
        }
      }

      const focusedItem = target?.hasAttribute('data-keyboard-item') ? target : null;
      if (focusedItem && !ownsArrows(focusedItem) && !focusedItem.closest('[data-keyboard-calendar], [data-keyboard-grid-2d]')) {
        const selectingStep = matches('list:selectNext') || matches('list:selectPrevious');
        const previous = matches('list:previous') || matches('list:selectPrevious');
        if (previous || matches('list:next') || matches('list:selectNext')) {
          const section = focusedItem.closest('[data-keyboard-primary]') ?? focusedItem.closest('[data-keyboard-list]') ?? overlay ?? document.getElementById('workspace-main');
          if (selectingStep && section) {
            // Bulk selection operates on root task rows; skip expanded child subtasks when sweeping Shift+Arrow.
            const selectableItems = visibleKeyboardElements(section, '[data-keyboard-item][data-task-open]');
            const parentRowItem = focusedItem.matches('[data-task-open]')
              ? focusedItem
              : focusedItem.closest('[data-task-reorder-content]')?.querySelector<HTMLElement>('[data-keyboard-item][data-task-open]') ?? null;
            const currentIndex = parentRowItem ? selectableItems.indexOf(parentRowItem) : -1;
            const nextSelectable = currentIndex >= 0 ? selectableItems[currentIndex + (previous ? -1 : 1)] : undefined;
            if (nextSelectable && parentRowItem) {
              event.preventDefault();
              nextSelectable.dispatchEvent(new CustomEvent('karmyatra:extend-selection', {
                bubbles: true,
                detail: parentRowItem.dataset.taskId || parentRowItem.dataset.focusedDeleteTask || parentRowItem.dataset.keyboardItem,
              }));
              focusKeyboardElement(nextSelectable);
            }
            return;
          }
          const inSubtaskPick = Boolean(focusedItem.closest('[data-subtask-pick-mode="true"]'));
          const items = section
            ? (inSubtaskPick
              ? visibleKeyboardElements(section, '[data-keyboard-item][data-task-open]').filter((el) => !el.closest('[data-subtask-pick-source="true"]'))
              : activeKeyboardItems(section))
            : [];
          const next = items[items.indexOf(focusedItem) + (previous ? -1 : 1)];
          if (next) {
            event.preventDefault();
            window.dispatchEvent(new Event('karmyatra:selection-sweep-end'));
            focusKeyboardElement(next);
          }
          return;
        }
        const row = focusedItem.closest('[data-task-reorder-content]');
        const complete = row?.querySelector<HTMLButtonElement>('[data-keyboard-complete]:not(:disabled), [data-selection-toggle]:not(:disabled)');
        const menu = row?.querySelector<HTMLButtonElement>('[data-keyboard-item-menu]:not(:disabled)');
        if (matches('list:complete') && complete) return trigger(() => complete.click());
        if (matches('list:actions') && menu) return trigger(() => menu.click());
        const focus = row?.querySelector<HTMLButtonElement>('[data-keyboard-start-focus]:not(:disabled)');
        if (matches('list:startFocus') && focus) return trigger(() => focus.click());
        if (matches('list:assignUntracked')) {
          const taskEl = focusedItem.matches('[data-task-id]')
            ? focusedItem
            : row?.querySelector<HTMLElement>('[data-task-open][data-task-id]') ?? null;
          const taskId = taskEl?.dataset.taskId || taskEl?.dataset.focusedDeleteTask;
          if (taskId) {
            return trigger(() => window.dispatchEvent(new CustomEvent('karmyatra:assign-untracked-task', {
              detail: { taskId, anchorElement: taskEl ?? focusedItem },
            })));
          }
        }
      }
      const focusListBinding = shortcutBinding(bindings, 'nav:list');
      if (splitBinding(focusListBinding).length === 1 && matches('nav:list')) {
        return trigger(() => jump('nav:list'));
      }
      if (overlay) return;
      if (!location.startsWith('/tasks') && matches('tasks:filter')) {
        const filterTrigger = visibleKeyboardElements(document, '[data-keyboard-filter-trigger]:not(:disabled)')[0];
        if (filterTrigger) {
          return trigger(() => filterTrigger.click());
        }
        const filterBar = visibleKeyboardElements(document, '[data-keyboard-filter-bar]')[0];
        if (filterBar) {
          return trigger(() => {
            if (target && filterBar.contains(target)) {
              focusPrimaryWorkspace(location, true, true);
              return;
            }
            const controls = visibleKeyboardElements(filterBar, 'button:not(:disabled), select:not(:disabled), input:not(:disabled)');
            const preferred = controls.find(control => control.getAttribute('data-active-filter') === 'true') ?? controls[0];
            if (preferred) focusKeyboardElement(preferred);
          });
        }
      }
      if (isSearchShortcut) {
        const search = (visibleKeyboardElements(document, '[data-keyboard-search]:not(:disabled)')[0] ??
          document.querySelector<HTMLInputElement>('[data-keyboard-search]:not(:disabled)')) as HTMLInputElement | undefined;
        if (search) {
          return trigger(() => {
            search.focus();
            search.select();
          });
        }
      }
      if (!location.startsWith('/schedule') && matches('view:new')) {
        return trigger(() => window.dispatchEvent(new Event('karmyatra:new-item')));
      }
      if (matches('analysis:digest') && location === '/analysis') return trigger(() => document.querySelector<HTMLButtonElement>('[data-keyboard-analysis-digest]:not(:disabled)')?.click());
      if (matches('focus')) return trigger(() => {
        if (location === '/focus') navigate(previousRoute.current);
        else { previousRoute.current = location; navigate('/focus'); }
      });
      if (!overlay && matches('inspiration')) return trigger(() => window.dispatchEvent(new CustomEvent(OPEN_INSPIRATION_EVENT, { detail: target })));
      if (matches('help')) return trigger(showHelp);
      if (matches('task:undo') || matches('task:redo')) {
        const redo = matches('task:redo');
        if (redo ? canRedoTaskAction : canUndoTaskAction) trigger(() => {
          void (redo ? redoLastTaskAction() : undoLastTaskAction()).catch(() => toast.error('Could not update task history'));
        });
        return;
      }
      if (matches('quickSchedule')) return trigger(() => window.dispatchEvent(new Event('karmyatra:toggle-today-agenda')));
      if (matches('pomodoro') || matches('ultradian') || matches('flow')) return trigger(() => {
        const mode = matches('pomodoro') ? 'pomodoro' : matches('ultradian') ? 'ultradian' : 'flow';
        sessionStorage.setItem('lumina:pending-focus-mode', mode);
        navigate('/focus');
        window.dispatchEvent(new CustomEvent('lumina:focus-mode', { detail: mode }));
      });
      if (matches('quickAdd')) trigger(() => window.dispatchEvent(new Event('lumina_open_quick_add')));
    }

    const onFocus = (event: FocusEvent) => { if (isTypingTarget(event.target) || openKeyboardOverlay()) disarm(); };
    document.addEventListener('keydown', sequence, true);
    window.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    window.addEventListener('blur', disarm);
    document.addEventListener('visibilitychange', disarm);
    return () => {
      document.removeEventListener('keydown', sequence, true);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
      window.removeEventListener('blur', disarm);
      document.removeEventListener('visibilitychange', disarm);
      disarm();
    };
  }, [bindings, canRedoTaskAction, canUndoTaskAction, clearHoldHints, disarm, location, navigate, redoLastTaskAction, sequences, settings, showHelp, undoLastTaskAction]);

  return <>
    <FocusedDelete />
    {holdHints && hints && !helpOpen && (
      <React.Suspense fallback={null}>
        <KeybindsHintsOverlay
          route={holdHints.route}
          subTab={holdHints.subTab}
          hasFocusedItem={holdHints.hasFocusedItem}
          modifierLabel={holdHints.modifierLabel}
          bindings={bindings}
          enableCharacterShortcuts={settings.enableCharacterShortcuts}
          showMatrixTab={settings.showMatrixTab}
          showTrophiesTab={settings.showTrophiesTab}
        />
      </React.Suspense>
    )}
    {helpOpen && (
      <React.Suspense fallback={null}>
        <KeyboardShortcutsModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} opener={opener.current} route={location} />
      </React.Suspense>
    )}
  </>;
}
