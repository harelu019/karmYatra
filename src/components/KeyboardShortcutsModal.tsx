import * as React from 'react';
import { Check, Keyboard, Play, RotateCcw } from 'lucide-react';
import { FEATURES } from '@/lib/features';
import { Kbd } from '@/components/ui/kbd';
import { Switch } from '@/components/ui/switch';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { REMAPPABLE_SHORTCUTS, shortcutBinding } from '@/hooks/useKeyboardShortcuts';
import { splitBinding } from '@/utils/keyboardPolicy';
import { DEFAULT_SETTINGS } from '@/lib/settingsRegistry';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { hasCustomShortcuts, isShortcutModified, resetSingleShortcutBinding } from '@/utils/shortcutCapture';
import type { PracticeTrackId } from '@/utils/shortcutPractice';
import {
  loadPracticeProgress,
  savePracticeProgress,
  type PracticeProgressState,
} from '@/utils/shortcutPracticeProgress';
const ShortcutRecorderDialog = React.lazy(() =>
  import('@/components/shortcuts/ShortcutRecorderDialog').then((m) => ({ default: m.ShortcutRecorderDialog })),
);
const ShortcutPracticeStudio = React.lazy(() =>
  import('@/components/shortcuts/ShortcutPracticeStudio').then((m) => ({ default: m.ShortcutPracticeStudio })),
);

const sections: Record<string, string> = {
  '/': 'list',
  '/tasks': 'tasks',
  '/schedule': 'schedule',
  '/focus': 'focus',
  '/daily-blocks': 'day',
  '/analysis': 'analysis',
  '/accomplishments': 'archive',
};

const tabs = ['This screen', 'All shortcuts', 'Practice'] as const;

function defaultTrackForRoute(route: string): PracticeTrackId {
  if (route === '/focus') return 'focus';
  if (route === '/schedule' || route === '/daily-blocks') return 'schedule';
  if (route === '/' || route === '/tasks') return 'tasks';
  return 'navigation';
}

export function KeyboardShortcutsModal({
  isOpen,
  onClose,
  opener,
  route,
}: {
  isOpen: boolean;
  onClose: () => void;
  opener?: HTMLElement | null;
  route: string;
}) {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { settings, updateSetting } = useSettings();
  const [view, setView] = React.useState<(typeof tabs)[number]>('This screen');
  const [query, setQuery] = React.useState('');
  const [practiceProgress, setPracticeProgress] = React.useState<PracticeProgressState>(() =>
    loadPracticeProgress(
      typeof window !== 'undefined' ? window.localStorage : null,
      uid || undefined,
      defaultTrackForRoute(route),
    ),
  );
  const practiceProgressRef = React.useRef<PracticeProgressState>(practiceProgress);
  const [targetShortcutId, setTargetShortcutId] = React.useState<string | null>(null);
  const [recordingId, setRecordingId] = React.useState<string | null>(null);
  const [actionAlert, setActionAlert] = React.useState('');

  const practiceStageRef = React.useRef<HTMLDivElement>(null);
  const recorderOpenerRef = React.useRef<HTMLElement | null>(null);

  const bindings = React.useMemo(() => settings.keyboardBindings ?? {}, [settings.keyboardBindings]);
  const keys = (id: string) => shortcutBinding(bindings, id);
  const scope = sections[route] ?? 'list';
  const anyModified = hasCustomShortcuts(bindings);
  const completedIds = React.useMemo(
    () => new Set(practiceProgress.completedIds),
    [practiceProgress.completedIds],
  );
  const practiceTrack = practiceProgress.lastTrack;
  const activeStepIndex = practiceProgress.stepByTrack[practiceTrack] ?? 0;

  const commitPracticeProgress = React.useCallback(
    (updater: (prev: PracticeProgressState) => PracticeProgressState) => {
      const next = updater(practiceProgressRef.current);
      practiceProgressRef.current = next;
      setPracticeProgress(next);
      if (typeof window !== 'undefined') {
        savePracticeProgress(window.localStorage, uid || undefined, next);
      }
    },
    [uid],
  );

  const routeRef = React.useRef(route);
  routeRef.current = route;

  // Reload saved progress once auth UID resolves or switches, and align idle default track with current route when nothing is saved yet
  React.useEffect(() => {
    const storage = typeof window !== 'undefined' ? window.localStorage : null;
    const loaded = loadPracticeProgress(storage, uid || undefined, defaultTrackForRoute(routeRef.current));
    practiceProgressRef.current = loaded;
    setPracticeProgress(loaded);
  }, [uid]);

  React.useEffect(() => {
    if (!isOpen) return;
    const current = practiceProgressRef.current;
    const hasProgress =
      current.completedIds.length > 0 ||
      Object.values(current.stepByTrack).some(step => typeof step === 'number' && step > 0);
    if (!hasProgress) {
      const routeTrack = defaultTrackForRoute(route);
      if (current.lastTrack !== routeTrack) {
        const aligned = { ...current, lastTrack: routeTrack };
        practiceProgressRef.current = aligned;
        setPracticeProgress(aligned);
      }
    }
  }, [isOpen, route]);

  const rows = React.useMemo(
    () =>
      REMAPPABLE_SHORTCUTS.filter(action => {
        if (action.id === 'nav:b' && (!FEATURES.taskBoards || !settings.showMatrixTab)) return false;
        if (action.id === 'nav:y' && !settings.showTrophiesTab) return false;
        const text = query.toLowerCase().trim();
        const boundKeys = shortcutBinding(bindings, action.id);
        if (text) return `${action.label} ${boundKeys}`.toLowerCase().includes(text);
        if (view === 'All shortcuts') return true;
        const hasFiltersOnRoute = ['/', '/tasks', '/boards', '/schedule', '/habit-tracker', '/accomplishments', '/analysis'].includes(route);
        const hasSearchOnRoute = ['/tasks', '/schedule', '/focus', '/habit-tracker', '/accomplishments', '/settings'].includes(route);
        const hasNewOnRoute = ['/tasks', '/boards', '/daily-blocks', '/goals', '/promises', '/habit-tracker'].includes(route);
        const isBoards = route === '/boards';
        const hasDeleteOnRoute = ['/', '/tasks', '/boards', '/schedule', '/daily-blocks', '/focus', '/goals', '/promises'].includes(route);
        return (
          ['nav:list', 'commandPalette', 'help', 'quickAdd', 'quickSchedule', 'tab:previous', 'tab:next'].includes(action.id) ||
          action.id.startsWith(`${scope}:`) ||
          ((scope === 'tasks' || isBoards) && action.id.startsWith('list:')) ||
          (hasDeleteOnRoute && action.id === 'list:delete') ||
          (hasFiltersOnRoute && (action.id === 'tasks:filter' || action.id === 'view:clearFilters')) ||
          (hasSearchOnRoute && (action.id === 'view:search' || (route === '/tasks' && action.id === 'tasks:search') || (route === '/accomplishments' && action.id === 'archive:search'))) ||
          (route === '/settings' && action.id === 'view:clearFilters') ||
          (hasNewOnRoute && action.id === 'view:new') ||
          (route === '/' && ['nav:challenges', 'nav:start-day', 'nav:close-day'].includes(action.id))
        );
      }),
    [bindings, query, route, scope, settings.showMatrixTab, settings.showTrophiesTab, view],
  );

  const resetSession = React.useCallback(() => {
    setView('This screen');
    setQuery('');
    setTargetShortcutId(null);
    setRecordingId(null);
    setActionAlert('');
  }, []);

  const launchPracticeFor = (id: string) => {
    setTargetShortcutId(id);
    setActionAlert('');
    setView('Practice');
    requestAnimationFrame(() => {
      practiceStageRef.current?.focus({ preventScroll: true });
    });
  };

  const handleSaveBinding = (id: string, value: string) => {
    setActionAlert('');
    void updateSetting('keyboardBindings', {
      ...bindings,
      [id]: value,
    });
  };

  const handleResetSingle = (id: string) => {
    setActionAlert('');
    const result = resetSingleShortcutBinding(id, bindings);
    if (!result.ok) {
      setActionAlert(`Cannot reset to ${result.defaultValue}: already used by “${result.conflict.label}”.`);
      return;
    }
    void updateSetting('keyboardBindings', result.nextBindings);
  };

  const handleResetAll = () => {
    setActionAlert('');
    void updateSetting('keyboardBindings', { ...DEFAULT_SETTINGS.keyboardBindings });
  };

  const openRemapDialog = (id: string, triggerEl: HTMLElement | null) => {
    recorderOpenerRef.current = triggerEl;
    setActionAlert('');
    setRecordingId(id);
  };

  return (
    <>
      <Dialog
        open={isOpen}
        onOpenChange={open => {
          if (!open) onClose();
        }}
      >
        <DialogContent
          data-shortcuts-help
          className="flex max-h-[88dvh] max-w-2xl flex-col overflow-hidden"
          onOpenAutoFocus={event => {
            const input = document.getElementById('shortcut-guide-search');
            if (input) {
              event.preventDefault();
              input.focus({ preventScroll: true });
            }
          }}
          onCloseAutoFocus={event => {
            resetSession();
            if (opener?.isConnected && opener.getClientRects().length) {
              event.preventDefault();
              opener.focus({ preventScroll: true });
            }
          }}
        >
          <DialogHeader className="pr-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <DialogTitle className="flex items-center gap-2">
                <Keyboard aria-hidden="true" className="size-5 text-primary" />
                Keyboard shortcuts
              </DialogTitle>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs font-medium text-foreground hover:bg-muted/60 whitespace-nowrap shrink-0">
                <span>Keybind hints</span>
                <Switch
                  checked={settings.showKeyboardHints}
                  onCheckedChange={checked => void updateSetting('showKeyboardHints', checked)}
                  aria-label="Show keybind hints"
                />
              </label>
            </div>
            <DialogDescription>
              Click any shortcut row to practice it live, customize keys inline, or hold Alt anywhere for a quick hints chart.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="Shortcut guide view">
            {tabs.map(tab => (
              <button
                type="button"
                key={tab}
                aria-pressed={view === tab}
                onClick={() => {
                  setQuery('');
                  setActionAlert('');
                  if (tab === 'Practice') {
                    setTargetShortcutId(null);
                    setView('Practice');
                    requestAnimationFrame(() => {
                      practiceStageRef.current?.focus({ preventScroll: true });
                    });
                  } else {
                    setView(tab);
                  }
                }}
                className="rounded-lg px-2 py-2 text-sm font-medium transition-colors aria-pressed:bg-background aria-pressed:text-primary whitespace-nowrap shrink-0"
              >
                {tab}
              </button>
            ))}
          </div>

          {view === 'Practice' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-0.5">
              <React.Suspense fallback={<div className="py-12 text-center text-xs text-muted-foreground">Loading practice studio…</div>}>
                <ShortcutPracticeStudio
                bindings={bindings}
                enableShortcuts={settings.enableShortcuts}
                enableCharacterShortcuts={settings.enableCharacterShortcuts}
                sequenceTimeoutMs={settings.sequenceTimeoutMs}
                track={practiceTrack}
                onSelectTrack={nextTrack => {
                  setTargetShortcutId(null);
                  setActionAlert('');
                  commitPracticeProgress(prev => ({
                    ...prev,
                    lastTrack: nextTrack,
                  }));
                }}
                stepIndex={activeStepIndex}
                onStepChange={(nextTrack, nextStepIndex) => {
                  commitPracticeProgress(prev => ({
                    ...prev,
                    lastTrack: nextTrack,
                    stepByTrack: {
                      ...prev.stepByTrack,
                      [nextTrack]: nextStepIndex,
                    },
                  }));
                }}
                targetShortcutId={targetShortcutId}
                onClearTargetShortcut={() => {
                  setTargetShortcutId(null);
                  setActionAlert('');
                  requestAnimationFrame(() => {
                    practiceStageRef.current?.focus({ preventScroll: true });
                  });
                }}
                completedIds={completedIds}
                onMarkCompleted={id => {
                  commitPracticeProgress(prev => {
                    if (prev.completedIds.includes(id)) return prev;
                    return {
                      ...prev,
                      completedIds: [...prev.completedIds, id],
                    };
                  });
                }}
                onResetTrackProgress={(resetTrack, trackStepIds) => {
                  const removeSet = new Set(trackStepIds);
                  commitPracticeProgress(prev => ({
                    ...prev,
                    lastTrack: resetTrack,
                    completedIds: prev.completedIds.filter(id => !removeSet.has(id)),
                    stepByTrack: {
                      ...prev.stepByTrack,
                      [resetTrack]: 0,
                    },
                  }));
                }}
                onRequestRemap={openRemapDialog}
                onRequestResetSingle={handleResetSingle}
                resetError={actionAlert}
                stageRef={practiceStageRef}
                includeTaskBoards={FEATURES.taskBoards && settings.showMatrixTab}
                includeTrophies={settings.showTrophiesTab}
              />
            </React.Suspense>
          </div>
        ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <WorkspaceSearchInput
                  id="shortcut-guide-search"
                  value={query}
                  onValueChange={setQuery}
                  placeholder="Search actions or keys"
                  aria-label="Search keyboard shortcuts"
                  containerClassName="min-w-0 flex-1"
                />
                {anyModified && (
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground whitespace-nowrap shrink-0"
                  >
                    <RotateCcw aria-hidden="true" className="size-3.5" />
                    Reset defaults
                  </button>
                )}
              </div>

              {actionAlert && (
                <p role="alert" className="rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {actionAlert}
                </p>
              )}

              <div
                className="min-h-0 max-h-[48dvh] divide-y divide-border/70 overflow-y-auto overscroll-contain pr-1"
                aria-label="Shortcut results"
              >
                {rows.map(({ id, label }) => {
                  const bound = keys(id);
                  const modified = isShortcutModified(id, bindings);
                  const practiced = completedIds.has(id);
                  return (
                    <div className="flex items-center gap-2 py-1" key={id}>
                      <button
                        type="button"
                        onClick={() => launchPracticeFor(id)}
                        aria-label={`Practice ${label}${bound ? ` (${bound})` : ''}`}
                        className="group flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="truncate text-sm text-foreground">{label}</span>
                          {practiced && (
                            <Check aria-label="Practiced" className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          )}
                          <span className="hidden items-center gap-1 text-[11px] font-medium text-primary opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 sm:inline-flex shrink-0">
                            <Play aria-hidden="true" className="size-2.5 fill-current" />
                            Practice
                          </span>
                        </span>
                        <span className="flex items-center gap-1 shrink-0">
                          {bound ? (
                            splitBinding(bound).map((keyPart, index) => (
                              <span className="flex items-center gap-1" key={`${keyPart}-${index}`}>
                                {index > 0 && <span className="text-[10px] text-muted-foreground">then</span>}
                                <Kbd>{keyPart}</Kbd>
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-muted-foreground">Unassigned</span>
                          )}
                        </span>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={event => openRemapDialog(id, event.currentTarget)}
                          aria-label={`Change keys for ${label}`}
                          className="rounded px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 whitespace-nowrap shrink-0"
                        >
                          Change
                        </button>
                        {modified && (
                          <button
                            type="button"
                            onClick={() => handleResetSingle(id)}
                            aria-label={`Reset ${label} to default`}
                            title="Reset to default"
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground shrink-0"
                          >
                            <RotateCcw aria-hidden="true" className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {!rows.length && (
                  <p className="py-6 text-center text-sm text-muted-foreground">No shortcuts match your search.</p>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {recordingId && (
        <React.Suspense fallback={null}>
          <ShortcutRecorderDialog
            recordingId={recordingId}
            bindings={bindings}
            onSave={handleSaveBinding}
            onClose={() => setRecordingId(null)}
            openerRef={recorderOpenerRef}
          />
        </React.Suspense>
      )}
    </>
  );
}
