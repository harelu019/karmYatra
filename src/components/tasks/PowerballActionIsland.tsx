// Bottom-floating curved action island revealed during unified Powerball task drags.

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarPlus, Pause, Play, Plus, Star, Tag, X, XCircle } from 'lucide-react';
import { CssPresence } from '@/components/ui/css-motion';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import type { Category } from '@/types/categories';
import type { TaskPriority } from '@/types/tasks';
import type { PowerballActionIslandZone } from '@/utils/taskPowerballDrag';

const DRAWER_OPEN_DELAY_MS = 190;
const DRAWER_CLOSE_LINGER_MS = 1150;

export interface PowerballActionIslandProps {
  open: boolean;
  activeTaskId?: string;
  categories: readonly Category[];
  hoveredAction: PowerballActionIslandZone | null;
  isTodayPriority?: boolean;
  isSubtask?: boolean;
  currentPriority?: TaskPriority;
  currentCategoryId?: string;
}

const PRIORITY_OPTIONS: Array<{
  level: 1 | 2 | 3 | 'clear';
  label: string;
  toneClass: string;
}> = [
  { level: 1, label: 'P1 High', toneClass: 'text-rose-700 dark:text-rose-300 border-rose-500/35 bg-rose-500/10' },
  { level: 2, label: 'P2 Med', toneClass: 'text-amber-800 dark:text-amber-300 border-amber-500/35 bg-amber-500/10' },
  { level: 3, label: 'P3 Low', toneClass: 'text-sky-800 dark:text-sky-300 border-sky-500/35 bg-sky-500/10' },
  { level: 'clear', label: 'Clear', toneClass: 'text-muted-foreground border-border/70 bg-muted/40' },
];

/**
 * Hit-tests the portaled bottom action island and any open hover sub-drawer
 * using the browser hit-test tree while the Powerball visual clone ignores pointer events.
 */
export function hitTestPowerballIsland(x: number, y: number): PowerballActionIslandZone | null {
  const el = document.elementFromPoint(x, y);
  if (!(el instanceof Element)) return null;

  const priorityChip = el.closest<HTMLElement>('[data-action-island-priority]');
  if (priorityChip) {
    const raw = priorityChip.dataset.actionIslandPriority;
    if (raw === 'clear') return { zone: 'priority', level: raw };
    if (raw === '1' || raw === '2' || raw === '3') {
      return { zone: 'priority', level: Number(raw) as TaskPriority };
    }
  }

  const categoryChip = el.closest<HTMLElement>('[data-action-island-category]');
  if (categoryChip) {
    const raw = categoryChip.dataset.actionIslandCategory ?? '';
    if (raw === '__new__') return { zone: 'category', createNew: true };
    return { zone: 'category', categoryId: raw === '__none__' ? null : raw };
  }

  const drawer = el.closest<HTMLElement>('[data-powerball-island-drawer]');
  if (drawer) {
    const kind = drawer.dataset.powerballIslandDrawer;
    if (kind === 'priority') return { zone: 'priority' };
    if (kind === 'category') return { zone: 'category' };
  }

  const zoneEl = el.closest<HTMLElement>('[data-action-island-zone]');
  if (!zoneEl) return null;
  const zone = zoneEl.dataset.actionIslandZone;
  if (zone === 'drop' || zone === 'tomorrow' || zone === 'priority' || zone === 'focus' || zone === 'category') {
    return { zone };
  }
  return null;
}

export function PowerballActionIsland({
  open,
  activeTaskId,
  categories,
  hoveredAction,
  isSubtask = false,
  currentPriority,
  currentCategoryId,
}: PowerballActionIslandProps) {
  const { activeSession } = useFocusTimer();
  const [expandedDrawer, setExpandedDrawer] = useState<'priority' | 'category' | null>(null);
  const [renderedDrawer, setRenderedDrawer] = useState<'priority' | 'category' | null>(null);

  useEffect(() => {
    if (expandedDrawer) setRenderedDrawer(expandedDrawer);
  }, [expandedDrawer]);

  const isFocusing = Boolean(
    activeTaskId
    && activeSession?.taskId === activeTaskId
    && activeSession?.phase === 'focus'
    && activeSession?.status === 'running',
  );
  const isFocusPaused = Boolean(
    activeTaskId
    && activeSession?.taskId === activeTaskId
    && activeSession?.phase === 'focus'
    && activeSession?.status === 'paused'
    && (activeSession.elapsedSeconds > 0 || Boolean(activeSession.hasStarted)),
  );

  const hoveredZone = hoveredAction?.zone;
  const hoveredLevel = hoveredAction && 'level' in hoveredAction ? hoveredAction.level : undefined;
  const hoveredCategoryId = hoveredAction && 'categoryId' in hoveredAction ? hoveredAction.categoryId : undefined;
  const hoveredCreateNew = hoveredAction && 'createNew' in hoveredAction ? hoveredAction.createNew : undefined;

  useEffect(() => {
    if (!open || isSubtask) {
      setExpandedDrawer(null);
      return;
    }
    if (hoveredZone === 'priority') {
      if (hoveredLevel !== undefined || expandedDrawer === 'priority') {
        setExpandedDrawer('priority');
        return;
      }
      const timer = window.setTimeout(() => setExpandedDrawer('priority'), DRAWER_OPEN_DELAY_MS);
      return () => window.clearTimeout(timer);
    }
    if (hoveredZone === 'category') {
      if (hoveredCategoryId !== undefined || hoveredCreateNew || expandedDrawer === 'category') {
        setExpandedDrawer('category');
        return;
      }
      const timer = window.setTimeout(() => setExpandedDrawer('category'), DRAWER_OPEN_DELAY_MS);
      return () => window.clearTimeout(timer);
    }
    if (expandedDrawer !== null) {
      // Linger briefly before closing so the user can move steadily from the island pill into the popup chips.
      const timer = window.setTimeout(() => setExpandedDrawer(null), DRAWER_CLOSE_LINGER_MS);
      return () => window.clearTimeout(timer);
    }
  }, [open, isSubtask, expandedDrawer, hoveredZone, hoveredLevel, hoveredCategoryId, hoveredCreateNew]);

  const portalTarget = typeof document === 'undefined'
    ? null
    : document.querySelector('.lumina-app-frame') ?? document.body;

  if (!portalTarget) return null;

  const activeZone = hoveredAction?.zone ?? null;

  return createPortal(
    <CssPresence open={open} durationMs={220}>
      {(state) => (
        <div
          data-state={state}
          data-powerball-island
          aria-hidden="true"
          className="powerball-action-island-shell"
        >
          <div className="powerball-action-island-stack">
            <CssPresence open={open && !isSubtask && expandedDrawer === 'priority'} durationMs={160}>
              {(drawerState) => renderedDrawer === 'priority' && (
                <div
                  data-state={drawerState}
                  data-powerball-island-drawer="priority"
                  className={`powerball-island-drawer app-popup-surface transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none ${
                    drawerState === 'open'
                      ? 'translate-y-0 scale-100 opacity-100'
                      : 'pointer-events-none translate-y-2 scale-95 opacity-0'
                  }`}
                >
                  <span className="powerball-island-drawer-label">Set priority</span>
                  <div className="powerball-island-chip-row">
                    {PRIORITY_OPTIONS.map((option) => {
                      const isHovered =
                        hoveredAction?.zone === 'priority' && hoveredAction.level === option.level;
                      const isCurrent =
                        typeof option.level === 'number' && currentPriority === option.level;
                      return (
                        <div
                          key={String(option.level)}
                          data-action-island-priority={String(option.level)}
                          data-active={isHovered || undefined}
                          data-selected={isCurrent || undefined}
                          className={`powerball-island-chip ${option.toneClass}`}
                        >
                          {option.level === 'clear' && <X className="size-3" />}
                          <span>{option.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </CssPresence>

            <CssPresence open={open && !isSubtask && expandedDrawer === 'category'} durationMs={160}>
              {(drawerState) => renderedDrawer === 'category' && (
                <div
                  data-state={drawerState}
                  data-powerball-island-drawer="category"
                  className={`powerball-island-drawer app-popup-surface transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none ${
                    drawerState === 'open'
                      ? 'translate-y-0 scale-100 opacity-100'
                      : 'pointer-events-none translate-y-2 scale-95 opacity-0'
                  }`}
                >
                  <span className="powerball-island-drawer-label">Assign category</span>
                  <div className="powerball-island-chip-row">
                    <div
                      data-action-island-category="__none__"
                      data-active={
                        (hoveredAction?.zone === 'category' && hoveredAction.categoryId === null) || undefined
                      }
                      data-selected={!currentCategoryId || undefined}
                      className="powerball-island-chip border-border/70 bg-muted/40 text-muted-foreground"
                    >
                      <span>None</span>
                    </div>
                    {categories.map((category) => {
                      const isHovered =
                        hoveredAction?.zone === 'category' && hoveredAction.categoryId === category.id;
                      const isCurrent = currentCategoryId === category.id;
                      return (
                        <div
                          key={category.id}
                          data-action-island-category={category.id}
                          data-active={isHovered || undefined}
                          data-selected={isCurrent || undefined}
                          className="powerball-island-chip border-border/70 bg-background/70 text-foreground"
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: category.color || '#6366f1' }}
                          />
                          <span className="max-w-[8.5rem] truncate">{category.name}</span>
                        </div>
                      );
                    })}
                    <div
                      data-action-island-category="__new__"
                      data-active={
                        (hoveredAction?.zone === 'category' && hoveredAction.createNew) || undefined
                      }
                      className="powerball-island-chip border-dashed border-primary/45 bg-primary/10 text-primary"
                    >
                      <Plus className="size-3 shrink-0" />
                      <span>New category</span>
                    </div>
                  </div>
                </div>
              )}
            </CssPresence>

            <div className="powerball-action-island app-popup-surface">
              {!isSubtask && (
                <>
                  <div
                    data-action-island-zone="priority"
                    data-active={activeZone === 'priority' || undefined}
                    className="powerball-island-zone"
                  >
                    <Star className="size-4 shrink-0" />
                    <span>Priority</span>
                  </div>

                  <div
                    data-action-island-zone="category"
                    data-active={activeZone === 'category' || undefined}
                    className="powerball-island-zone"
                  >
                    <Tag className="size-4 shrink-0" />
                    <span>Category</span>
                  </div>
                </>
              )}

              <div
                data-action-island-zone="tomorrow"
                data-active={activeZone === 'tomorrow' || undefined}
                className="powerball-island-zone"
              >
                <CalendarPlus className="size-4 shrink-0" />
                <span>Tomorrow</span>
              </div>

              <div
                data-action-island-zone="drop"
                data-active={activeZone === 'drop' || undefined}
                className="powerball-island-zone powerball-island-zone--drop"
              >
                <XCircle className="size-4 shrink-0" />
                <span>Drop</span>
              </div>

              <div
                data-action-island-zone="focus"
                data-active={activeZone === 'focus' || undefined}
                data-focus-running={isFocusing || undefined}
                className={`powerball-island-zone ${
                  isFocusing ? 'powerball-island-zone--focus-pause' : 'powerball-island-zone--focus'
                }`}
              >
                {isFocusing ? (
                  <>
                    <Pause className="size-4 shrink-0 fill-current" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="size-4 shrink-0 fill-current" />
                    <span>{isFocusPaused ? 'Resume' : 'Focus'}</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </CssPresence>,
    portalTarget,
  );
}
