import { bindingsConflict, shortcutScopesOverlap } from '@/utils/keyboardPolicy';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { openKeyboardHelp } from '@/hooks/useKeyboardShortcuts';
import { JournalMethodSetting } from '@/components/settings/JournalMethodSetting';
import { transitionTheme } from '@/utils/themeTransition';
import type { ThemePreference } from '@/lib/themes';
import { AudioAlertsSettings } from '@/components/settings/AudioAlertsSettings';
import { DayReviewSectionsEditor } from '@/components/settings/DayReviewSectionsEditor';
import * as React from "react";
import { useSettings } from "@/context/SettingsContext";
import {
  CATEGORY_METADATA,
  SETTINGS_REGISTRY,
} from "@/lib/settingsRegistry";
import { SettingDefinition, SettingsCategory } from "@/types/settings";
import { REMAPPABLE_SHORTCUTS, shortcutBinding } from "@/hooks/useKeyboardShortcuts";
import { DEFAULT_SETTINGS } from "@/lib/settingsRegistry";
import { requestFocusNotificationPermission } from '@/lib/platform/notifications';

function ShortcutRemapper({ bindings, onChange, target }: {
  bindings: Record<string, string>; onChange: (id: string, value: string) => void; target?: string | null;
}) {
  const [recording, setRecording] = React.useState<string | null>(null);
  const [firstKey, setFirstKey] = React.useState('');
  const [error, setError] = React.useState('');
  const [query, setQuery] = React.useState('');
  const opener = React.useRef<HTMLButtonElement | null>(null);
  const recordingLabel = REMAPPABLE_SHORTCUTS.find(item => item.id === recording)?.label;
  const close = () => { setRecording(null); setFirstKey(''); setError(''); };

  React.useEffect(() => {
    if (!target) return;
    setQuery('');
    const frame = requestAnimationFrame(() => {
      const button = document.getElementById(`binding-${target}`);
      button?.scrollIntoView({ block: 'center' });
      button?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);

  function capture(event: React.KeyboardEvent) {
    if (!recording || event.nativeEvent.isComposing || event.repeat || event.getModifierState('AltGraph') ||
        event.key === 'Tab' || event.key === 'Escape' || ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    if ((event.key === 'Enter' || event.code === 'Space') && event.target instanceof HTMLButtonElement) return;
    event.preventDefault();
    event.stopPropagation();
    const key = event.code === 'Space' ? 'Space' : event.key.length === 1 ? event.key.toUpperCase() : event.key;
    const combo = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.metaKey && 'Meta', event.shiftKey && 'Shift', key].filter(Boolean).join('+');
    setError('');
    if (recording.startsWith('nav:') && !firstKey) { setFirstKey(combo); return; }
    const value = firstKey ? `${firstKey} then ${combo}` : combo;
    const conflict = REMAPPABLE_SHORTCUTS.find(item => item.id !== recording && shortcutScopesOverlap(item.id, recording) &&
      bindingsConflict(value, shortcutBinding(bindings, item.id)));
    if (conflict) { setError(`${value} is already used by “${conflict.label}”.`); setFirstKey(''); return; }
    onChange(recording, value);
    close();
  }

  const visible = REMAPPABLE_SHORTCUTS.filter(item => `${item.label} ${shortcutBinding(bindings, item.id)}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="mb-4 space-y-3 border-b border-border/50 pb-4" aria-label="Remap shortcuts">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">Key bindings</h3>
      <div className="flex items-center gap-3">
        <button type="button" onClick={event => openKeyboardHelp(event.currentTarget)} className="text-xs text-primary hover:underline">Shortcut guide</button>
        <button type="button" onClick={() => onChange('__reset__', '')} className="text-xs text-primary hover:underline">Reset to new defaults</button>
      </div>
    </div>
    <input type="search" aria-label="Filter key bindings" placeholder="Filter by action or key" value={query}
      onChange={event => setQuery(event.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
    <div className="grid gap-x-5 lg:grid-cols-2">
      {visible.map(item => <div key={item.id} className="flex min-w-0 items-center justify-between gap-3 border-b border-border/50 py-2">
        <span className="text-xs">{item.label}</span>
        <button type="button" id={`binding-${item.id}`} aria-label={`Change keys for ${item.label}`}
          onClick={event => { opener.current = event.currentTarget; setFirstKey(''); setError(''); setRecording(item.id); }}
          className="shrink-0 rounded-lg border border-border px-2 py-1.5 text-xs transition-colors hover:border-primary">
          {shortcutBinding(bindings, item.id) || 'Unassigned'}
        </button>
      </div>)}
    </div>
    {!visible.length && <p className="text-xs text-muted-foreground">No matching shortcuts.</p>}
    <Dialog open={Boolean(recording)} onOpenChange={open => { if (!open) close(); }}>
      <DialogContent data-keyboard-recorder onKeyDownCapture={capture} onOpenAutoFocus={event => {
        event.preventDefault();
        document.getElementById('keyboard-recording-target')?.focus();
      }} onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus(); }}>
        <DialogHeader><DialogTitle>{recordingLabel}</DialogTitle>
          <DialogDescription>{recording?.startsWith('nav:') ? 'Press two keys in order.' : 'Press your new shortcut.'} Escape cancels.</DialogDescription>
        </DialogHeader>
        <div id="keyboard-recording-target" tabIndex={0} className="rounded-xl border border-primary/40 bg-primary/5 px-4 py-3 text-center font-mono text-sm">
          {firstKey ? `${firstKey} then …` : 'Listening for keys…'}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-between">
          <button type="button" className="text-sm text-destructive hover:underline" onClick={() => { if (recording) onChange(recording, ''); close(); }}>Clear binding</button>
          <button type="button" className="text-sm text-muted-foreground hover:underline" onClick={close}>Cancel</button>
        </div>
      </DialogContent>
    </Dialog>
  </section>;
}
import {
  Search,
  RotateCcw,
  Download,
  Upload,
  Trash2,
  Shield,
  Palette,
  Timer,
  CalendarCheck,
  BookOpen,
  Clock,
  Keyboard,
  Volume2,
  Database,
  Info,
  Plug,
  Check,
  AlertCircle,
  LogOut,
  ExternalLink,
  MonitorCog,
  Gauge,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { useAuth } from "@/context/AuthContext";
import { localCache } from "@/lib/localCache";
import { PINModal } from "@/components/PINModal";
import { Link, useSearch } from "wouter";
import { CategoryManager } from "@/components/settings/CategoryManager";
import { exportAllUserData, importUserData } from "@/utils/backupRestore";
import { readTextFileFromUser, saveTextFile } from "@/lib/platform/files";
import { OfflineDataHealthPanel } from "@/components/settings/OfflineDataHealthPanel";
import { PluginsSettings } from "@/components/settings/PluginsSettings";
import { startBackgroundActivity } from "@/lib/backgroundActivities";
import { getStartupProgress } from "@/lib/loadingCoordinator";
import { focusAudio } from '@/utils/focusSound';
import type { LuminaSettings } from "@/types/settings";

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  appearance: <Palette className="w-4 h-4" />,
  performance: <Gauge className="w-4 h-4" />,
  focus: <Timer className="w-4 h-4" />,
  plannerTasks: <CalendarCheck className="w-4 h-4" />,
  promises: <Shield className="w-4 h-4" />,
  journal: <BookOpen className="w-4 h-4" />,
  dayTime: <Clock className="w-4 h-4" />,
  keyboard: <Keyboard className="w-4 h-4" />,
  notificationsSound: <Volume2 className="w-4 h-4" />,
  data: <Database className="w-4 h-4" />,
  accountSecurity: <Shield className="w-4 h-4" />,
  about: <Info className="w-4 h-4" />,
  desktop: <MonitorCog className="w-4 h-4" />,
  plugins: <Plug className="w-4 h-4" />,
};

export default function SettingsPage() {
  const {
    settings,
    updateSetting,
    updateSettings,
    resetSetting,
    resetCategory,
    resetAllSettings,
    exportSettings,
    importSettings,
  } = useSettings();

  const { user, isLocalWorkspace, openDeviceWorkspace, switchToAccountWorkspace, signOut } = useAuth();
  const uid = user?.uid ?? "";

  const [activeCategory, setActiveCategory] = React.useState<SettingsCategory>(() => {
    const requested = new URLSearchParams(window.location.search).get('category');
    return requested && requested in CATEGORY_METADATA ? requested as SettingsCategory : 'appearance';
  });
  const locationSearch = useSearch();
  const [searchQuery, setSearchQuery] = React.useState("");
  const [pinModalOpen, setPinModalOpen] = React.useState(false);
  const [pinModalMode, setPinModalMode] = React.useState<"setup" | "change">("setup");
  const [cacheSize, setCacheSize] = React.useState<number>(0);
  const [lastBackupAt, setLastBackupAt] = React.useState<number | null>(null);
  const [importingBackup, setImportingBackup] = React.useState(false);

  const backupKey = `karmyatra:last-full-backup:${uid || "device"}`;

  React.useEffect(() => {
    if (uid) {
      setCacheSize(localCache.getCacheSize(uid));
    }
  }, [uid]);

  React.useEffect(() => {
    try {
      const value = Number(localStorage.getItem(backupKey));
      setLastBackupAt(Number.isFinite(value) && value > 0 ? value : null);
    } catch { setLastBackupAt(null); }
  }, [backupKey]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const searchParams = new URLSearchParams(window.location.search);
    const catParam = searchParams.get("category") || window.location.hash.replace("#", "");
    if (
      catParam &&
      (Object.keys(CATEGORY_METADATA) as SettingsCategory[]).includes(catParam as SettingsCategory)
    ) {
      setActiveCategory(catParam as SettingsCategory);
    }
    setSearchQuery("");
    const target = searchParams.get("setting");
    if (!target) return;
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      const row = document.getElementById(target === 'sleepBlockEnabled' ? 'sleep-block-settings' : `setting-${target}`);
      row?.scrollIntoView({ block: 'center' });
      row?.focus({ preventScroll: true });
    }));
    return () => cancelAnimationFrame(frame);
  }, [locationSearch]);

  React.useEffect(() => {
    if (typeof window === "undefined" || window.location.hash !== "#sleep-block-settings") return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("sleep-block-settings")?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeCategory]);

  const categories = Object.keys(CATEGORY_METADATA) as SettingsCategory[];

  const filteredDefinitions = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return SETTINGS_REGISTRY.filter((d) => d.category === activeCategory);
    }
    return SETTINGS_REGISTRY.filter(
      (d) =>
        d.label.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q)
    );
  }, [searchQuery, activeCategory]);

  const handleExportJson = async () => {
    try {
      const saved = await saveTextFile(`karmyatra_settings_${Date.now()}.json`, exportSettings(), { name: "karmyatra. settings", extensions: ["json"] });
      if (saved) toast.success("Settings exported as JSON");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export settings");
    }
  };

  const handleImportFile = async () => {
    try {
      const content = await readTextFileFromUser(".json,application/json", { name: "karmyatra. settings", extensions: ["json"] });
      if (content === null) return;
      const res = await importSettings(content);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read settings file");
    }
  };

  const handleClearCache = () => {
    if (!uid) return;
    localCache.clear(uid);
    setCacheSize(0);
    toast.success("Cached copies cleared. Saved workspace data is unchanged.");
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      toast.success("Signed out successfully");
    } catch {
      toast.error("Failed to sign out");
    }
  };

  const handleWorkspaceSwitch = async () => {
    try {
      if (isLocalWorkspace) {
        await switchToAccountWorkspace();
        toast.success("Returning to your signed-in account");
      } else {
        await openDeviceWorkspace();
        toast.success("On-device workspace is ready");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not switch workspaces");
    }
  };

  const handleExportAll = async () => {
    if (!uid) return;
    try {
      const result = await exportAllUserData(uid);
      if (result.saved) {
        const savedAt = Date.now();
        setLastBackupAt(savedAt);
        try { localStorage.setItem(backupKey, String(savedAt)); } catch { /* The backup file is already safely saved. */ }
        window.dispatchEvent(new Event('karmyatra:backup-saved'));
        toast.success(
          result.cachedOffline
            ? "Offline cached backup saved (from local device cache)"
            : "Full ecosystem backup saved",
        );
      }
    } catch (e: any) {
      toast.error(e?.message || "Failed to export data");
    }
  };

  React.useEffect(() => () => focusAudio.stopChimePreview(), []);

  const changeSetting = (id: string, value: unknown) => {
    if (id === 'theme') {
      transitionTheme(() => { void updateSetting('theme', value as ThemePreference); });
      return;
    }
    if ((id === 'chimePreset' || id === 'alarmPreset') && typeof value === 'string') focusAudio.previewChime(value, settings.soundEnabled && !settings.alertSoundPaused ? 100 : 0);
    if (id === 'alertChime' && value === true) focusAudio.previewChime(settings.chimePreset, settings.soundEnabled && !settings.alertSoundPaused ? 100 : 0);
    if (id === "closeToTray" && value === true) {
      void updateSettings({ showSystemTray: true, closeToTray: true });
      return;
    }
    if (id === "showSystemTray" && value === false) {
      void updateSettings({ showSystemTray: false, closeToTray: false });
      return;
    }
    if ([
      'notificationsEnabled', 'taskRemindersEnabled', 'alertSystemNotification',
      'breakOneMinuteWarning', 'routineRemindersEnabled', 'weeklyReviewEnabled',
      'syncAttentionNotifications', 'backupReminderEnabled',
    ].includes(id) && value === true) {
      void requestFocusNotificationPermission().catch(() => false);
    }
    void updateSetting(id as keyof LuminaSettings, value as never);
  };

  const handleImportAllFile = async () => {
    if (!uid || importingBackup) return;
    let activity: ReturnType<typeof startBackgroundActivity> | undefined;
    try {
      const text = await readTextFileFromUser(".json,application/json", { name: "karmyatra. backup", extensions: ["json"] });
      if (text === null) return;
      setImportingBackup(true);
      const runningActivity = startBackgroundActivity({
        title: 'Restoring workspace backup',
        detail: 'Validating backup before making changes.',
        workspaceKey: getStartupProgress().workspaceKey,
      });
      activity = runningActivity;
      const res = await importUserData(uid, text, (progress) => {
        if (progress.stage === 'validating') {
          runningActivity.update({ detail: 'Checking backup structure and records.' });
        } else {
          const collection = progress.collection ? ` · ${progress.collection}` : '';
          runningActivity.update({
            detail: `Restoring records${collection}`,
            progress: progress.total ? { current: progress.current, total: progress.total, unit: 'records' } : undefined,
          });
        }
      });
      runningActivity.complete(res.message);
      toast.success(res.message);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import failed";
      activity?.fail(message);
      toast.error(message);
    } finally {
      setImportingBackup(false);
    }
  };

  return (
    <div className="app-glass-canvas flex min-h-0 flex-col bg-background lumina-mesh-bg text-foreground">

      <main className="workspace-page relative flex flex-1">
        <div className="flex w-full flex-1 flex-col gap-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-2 border-b border-border/40">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="h-px w-5 rounded-full bg-primary/40" />
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                  karmyatra. · Workspace
                </p>
              </div>
              <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
                Shape your focus, planning, privacy, and daily rhythm.
              </p>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search settings..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-border/60 bg-muted/30 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/60"
              />
            </div>
          </div>

          {/* Main 2-Column Layout */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Category Sidebar Navigation */}
            <div className="md:col-span-4 lg:col-span-3 flex flex-row md:flex-col gap-1.5 overflow-x-auto pb-2 md:pb-0 scrollbar-none">
              {categories.map((catKey) => {
                const meta = CATEGORY_METADATA[catKey];
                const isActive = activeCategory === catKey && !searchQuery;
                return (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() => {
                      setActiveCategory(catKey);
                      setSearchQuery("");
                    }}
                    className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl text-xs font-semibold whitespace-nowrap transition text-left ${
                      isActive
                        ? "bg-card text-foreground shadow-sm border border-border/50"
                        : "text-muted-foreground hover:bg-muted/40 hover:text-foreground border border-transparent"
                    }`}
                  >
                    <span className={isActive ? "text-primary" : "text-muted-foreground"}>
                      {CATEGORY_ICONS[catKey]}
                    </span>
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Category Content Area */}
            <div className="md:col-span-8 lg:col-span-9 flex flex-col gap-5">
              {/* Category Header with Category Reset */}
              {!searchQuery && activeCategory !== "data" && activeCategory !== "accountSecurity" && activeCategory !== "about" && activeCategory !== "plugins" && (
                <div className="flex items-center justify-between pb-2 border-b border-border/30">
                  <div>
                    <h3 className="font-semibold text-base text-foreground">
                      {CATEGORY_METADATA[activeCategory].label}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {CATEGORY_METADATA[activeCategory].description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => resetCategory(activeCategory)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Category
                  </button>
                </div>
              )}

              {/* Visual Cycle & Break Rule Card for Focus category */}
              {!searchQuery && activeCategory === "focus" && (
                <div className="app-panel p-5 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-sm text-foreground flex items-center gap-2">
                      <Timer className="w-4 h-4 text-primary" />
                      Active Cycle & Break Schedule
                    </h4>
                    <span className="text-xs font-mono text-primary font-bold">
                      {settings.pomodoroRoundsBeforeLongBreak} Cycles Loop
                    </span>
                  </div>

                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Based on your preferences below: <strong className="text-foreground">{settings.pomodoroFocusDuration}m</strong> focus block ➔ <strong className="text-foreground">{settings.pomodoroShortBreakDuration}m</strong> short break (after each round) ➔ <strong className="text-foreground">{settings.pomodoroLongBreakDuration}m</strong> long break after <strong className="text-foreground">{settings.pomodoroRoundsBeforeLongBreak} rounds</strong>.
                  </p>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-[11px] font-mono">
                    {Array.from({ length: settings.pomodoroRoundsBeforeLongBreak }).map((_, idx) => {
                      const isLast = idx === settings.pomodoroRoundsBeforeLongBreak - 1;
                      return (
                        <React.Fragment key={idx}>
                          <div className="px-2.5 py-1 rounded-xl bg-primary/20 text-primary border border-primary/30 shrink-0 font-sans font-semibold">
                            Cycle #{idx + 1} ({settings.pomodoroFocusDuration}m)
                          </div>
                          {isLast ? (
                            <div className="px-2.5 py-1 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30 shrink-0 font-sans font-semibold">
                              Long Break ({settings.pomodoroLongBreakDuration}m)
                            </div>
                          ) : (
                            <div className="px-2.5 py-1 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0 font-sans font-semibold">
                              Short ({settings.pomodoroShortBreakDuration}m)
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Category Management */}
              {!searchQuery && activeCategory === "plannerTasks" && (
                <CategoryManager />
              )}

              {/* Special Categories: Plugins, Data & Storage, Account & Security, and About */}
              {!searchQuery && activeCategory === "plugins" ? (
                <PluginsSettings />
              ) : !searchQuery && activeCategory === "data" ? (
                <div className="flex flex-col gap-5">
                  <section className="app-panel p-5">
                    <h4 className="text-sm font-semibold">Task trash</h4>
                    <p className="my-2 text-xs text-muted-foreground">Review and restore deleted tasks, including their focus history and goal links.</p>
                    <button type="button" onClick={event => window.dispatchEvent(new CustomEvent('lumina_open_task_trash', { detail: event.currentTarget }))} className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-medium"><Trash2 className="h-3.5 w-3.5" />Open task trash</button>
                  </section>
                  <div className="app-panel p-5 flex flex-col gap-4">
                    <h4 className="font-semibold text-sm text-foreground flex items-center gap-2">
                      <Database className="w-4 h-4 text-primary" />
                      Full Ecosystem Backup & Restore
                    </h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Download a complete snapshot of all your tasks, categories, habits, focus sessions, day records, and reflections, or restore from a previous backup file.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleExportAll}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/95 transition shadow-sm"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export Full Ecosystem (JSON)
                      </button>

                      <button type="button" onClick={handleImportAllFile} disabled={importingBackup} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-muted/60 text-foreground text-xs font-semibold hover:bg-muted transition cursor-pointer border border-border/40 disabled:cursor-wait disabled:opacity-60">
                        <Upload className="w-3.5 h-3.5" />
                        {importingBackup ? 'Restoring…' : 'Restore Full Backup'}
                      </button>
                    </div>
                  </div>

                  <OfflineDataHealthPanel lastBackupAt={lastBackupAt} backupReminderEnabled={settings.backupReminderEnabled} />

                  <div className="app-panel flex items-center justify-between gap-4 p-4">
                    <div><p className="text-xs font-semibold">Backup reminder</p><p className="mt-1 text-[11px] text-muted-foreground">Show a quiet reminder here when no full backup has been recorded in the last 30 days.</p></div>
                    <label className="relative inline-flex shrink-0 cursor-pointer items-center" aria-label="Backup reminder">
                      <input type="checkbox" checked={settings.backupReminderEnabled} onChange={(event) => changeSetting('backupReminderEnabled', event.target.checked)} className="sr-only peer" />
                      <span className="h-6 w-11 rounded-full bg-muted after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-border after:bg-background after:transition-all peer-checked:bg-primary peer-checked:after:translate-x-full peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary" />
                    </label>
                  </div>

                  <div className="app-panel p-5 flex flex-col gap-4">
                    <h4 className="font-semibold text-sm text-foreground">Settings Only Backup</h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Export your configured karmyatra. preferences to a JSON file or restore them from a previous backup.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleExportJson}
                        className="flex items-center gap-2 app-button-secondary px-4 py-2 text-foreground text-xs font-semibold transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export Settings (JSON)
                      </button>

                      <button type="button" onClick={handleImportFile} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-muted/60 text-foreground text-xs font-semibold hover:bg-muted transition cursor-pointer border border-border/40">
                        <Upload className="w-3.5 h-3.5" />
                        Import Settings
                      </button>
                    </div>
                  </div>

                  <div className="app-panel p-5 flex flex-col gap-4">
                    <h4 className="font-semibold text-sm text-foreground">Local quick cache</h4>
                    <p className="text-xs leading-relaxed text-muted-foreground">This cache holds recently used account copies. Device workspace data is stored separately, so clearing this cache does not delete saved workspace data.</p>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Current account cache size:</span>
                      <span className="font-mono font-bold text-foreground">
                        {(cacheSize / 1024).toFixed(1)} KB / 5 MB quota
                      </span>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all"
                        style={{ width: `${Math.min(100, (cacheSize / (5 * 1024 * 1024)) * 100)}%` }}
                      />
                    </div>

                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={handleClearCache}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold hover:bg-destructive/20 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear Local Cache
                      </button>
                    </div>
                  </div>

                  <div className="p-5 rounded-3xl border border-rose-500/30 bg-rose-500/5 flex flex-col gap-3">
                    <h4 className="font-semibold text-sm text-rose-300">Danger Zone</h4>
                    <p className="text-xs text-rose-200/80 leading-relaxed">
                      Reset all settings across every category back to their factory defaults.
                    </p>
                    <div>
                      <button
                        type="button"
                        onClick={resetAllSettings}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset All Settings to Defaults
                      </button>
                    </div>
                  </div>
                </div>
              ) : !searchQuery && activeCategory === "accountSecurity" ? (
                /* Special Category: Account & Security */
                <div className="flex flex-col gap-5">
                  <div className="app-panel p-5 flex flex-col gap-4">
                    <h4 className="font-semibold text-sm text-foreground">{isLocalWorkspace ? "On-device workspace" : "Signed In Account"}</h4>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold">
                        {user?.displayName?.[0] || user?.email?.[0] || "U"}
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-foreground">
                          {user?.displayName || "karmyatra. User"}
                        </p>
                        <p className="text-xs text-muted-foreground">{isLocalWorkspace ? "Stored on this device" : user?.email}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => { void handleWorkspaceSwitch(); }}
                        className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/50 px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
                      >
                        {isLocalWorkspace ? "Use signed-in account" : "Switch to on-device workspace"}
                      </button>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold hover:bg-destructive/20 transition"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        {isLocalWorkspace ? "Leave device workspace" : "Sign Out"}
                      </button>
                    </div>
                  </div>

                  <div className="app-panel p-5 flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold text-sm text-foreground">Promises access PIN</h4>
                      <Shield className="w-4 h-4 text-primary" />
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Adds an in-app access prompt for Promises. It does not encrypt content stored in your signed-in cloud account or this device’s cache.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPinModalMode("setup");
                          setPinModalOpen(true);
                        }}
                        className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/95 transition shadow-sm"
                      >
                        Configure PIN
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPinModalMode("change");
                          setPinModalOpen(true);
                        }}
                        className="app-button-secondary px-4 py-2 text-foreground text-xs font-semibold transition"
                      >
                        Change PIN
                      </button>
                    </div>
                  </div>
                </div>
              ) : !searchQuery && activeCategory === "about" ? (
                /* Special Category: About */
                <div className="flex flex-col gap-5">
                  <div className="app-panel p-6 flex flex-col gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center font-bold">
                        L
                      </div>
                      <div>
                        <h4 className="font-serif text-lg font-bold text-foreground">karmyatra.</h4>
                        <p className="text-xs text-muted-foreground">Version {__APP_VERSION__} · Planner & Daily Review</p>
                      </div>
                    </div>

                    <p className="text-xs text-muted-foreground leading-relaxed">
                      karmyatra. is your distraction-free daily reflection journal, time segment planner, and deep focus workspace.
                    </p>

                    <div className="pt-2">
                      <Link
                        href="/guide"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Explore Full karmyatra. Guide
                      </Link>
                    </div>
                  </div>
                </div>
              ) : (
                /* Dynamic registry settings */
                <div className="app-panel flex flex-col px-5 py-2">
                  {activeCategory === 'notificationsSound' && !searchQuery && <AudioAlertsSettings />}
                  {activeCategory === 'keyboard' && <ShortcutRemapper target={new URLSearchParams(locationSearch).get('shortcut')} bindings={settings.keyboardBindings || {}} onChange={(id, value) => updateSetting('keyboardBindings', id === '__reset__' ? DEFAULT_SETTINGS.keyboardBindings : { ...(settings.keyboardBindings || {}), [id]: value })} />}
                  {filteredDefinitions.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-10">
                      No settings found matching "{searchQuery}".
                    </p>
                  ) : (
                    filteredDefinitions.map((def: SettingDefinition) => {
                      if (def.type === 'journal-method') {
                        return <section key={def.id} id={`setting-${def.id}`} tabIndex={-1} aria-label={def.label} className="app-row space-y-3">
                          <p className="text-sm text-muted-foreground">{def.description}</p>
                          <JournalMethodSetting value={settings.journalMethod} onApply={method => updateSetting('journalMethod', method)} />
                        </section>;
                      }
                      const val = (settings as any)[def.id];
                      const disabledByLowResource = def.id === "neumorphism" && settings.performanceMode;
                      return (
                        <div
                          key={def.id}
                          id={def.id === "sleepBlockEnabled" ? "sleep-block-settings" : `setting-${def.id}`}
                          tabIndex={-1}
                          className="app-row flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="space-y-0.5 max-w-md">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-foreground">
                                {def.label}
                              </span>
                              {def.badge && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] uppercase font-bold bg-primary/15 text-primary border border-primary/20">
                                  {def.badge}
                                </span>
                              )}
                              {def.isPerDevice && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] uppercase font-bold bg-muted text-muted-foreground">
                                  device
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground leading-relaxed">
                              {def.description}
                              {disabledByLowResource && <span id="neumorphism-low-resource" className="mt-1 block text-primary">Currently disabled by low resource mode.</span>}
                            </p>
                          </div>

                          {/* Control Input */}
                          <div className={def.type === "day-review-sections" ? "w-full min-w-0 sm:max-w-md" : "flex items-center gap-3 shrink-0 self-end sm:self-center"}>
                            {def.type === "day-review-sections" ? (
                              <DayReviewSectionsEditor value={settings.dayReviewSections} onChange={(sections) => { void updateSetting('dayReviewSections', sections); }} />
                            ) : def.type === "boolean" ? (
                              <label className="relative inline-flex items-center cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={def.id === "reduceMotion" ? !Boolean(val) : Boolean(val)}
                                  disabled={disabledByLowResource}
                                  aria-describedby={disabledByLowResource ? "neumorphism-low-resource" : undefined}
                                  onChange={(e) => changeSetting(def.id, def.id === "reduceMotion" ? !e.target.checked : e.target.checked)}
                                  aria-label={def.label}
                                  className="sr-only peer"
                                />
                                <div className="neu-track w-11 h-6 bg-muted peer-focus-visible:outline-2 peer-focus-visible:outline-ring peer-focus-visible:outline-offset-2 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-primary-foreground/50 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-background after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary peer-disabled:opacity-50 peer-disabled:cursor-not-allowed" />
                              </label>
                            ) : def.type === "number" ? (
                              <div className="flex items-center gap-2">
                                {def.min !== undefined && def.max !== undefined && (
                                  <input
                                    type="range"
                                    min={def.min}
                                    max={def.max}
                                    step={def.step || 1}
                                    value={Number(val)}
                                    onChange={(e) => changeSetting(def.id, Number(e.target.value))}
                                    className="w-24 accent-primary h-1.5 rounded-lg bg-muted cursor-pointer"
                                  />
                                )}
                                <input
                                  type="number"
                                  aria-label={def.label}
                                  min={def.min}
                                  max={def.max}
                                  step={def.step || 1}
                                  value={Number(val)}
                                  onChange={(e) => changeSetting(def.id, Number(e.target.value))}
                                  className="app-control w-16 px-2.5 py-1 text-xs font-mono text-foreground focus:outline-none"
                                />
                                {def.unit && (
                                  <span className="text-[11px] text-muted-foreground font-mono">
                                    {def.unit}
                                  </span>
                                )}
                              </div>
                            ) : def.type === "time" ? (
                              <input
                                type="time"
                                value={String(val)}
                                onChange={(e) => changeSetting(def.id, e.target.value)}
                                className="app-control px-3 py-1.5 text-xs font-mono text-foreground focus:outline-none"
                                aria-label={def.label}
                              />
                            ) : def.type === "select" && def.options ? (
                              <div className="flex items-center gap-2"><select
                                value={String(val)}
                                onChange={(e) => {
                                  const selected = def.options?.find((option) => String(option.value) === e.target.value);
                                  changeSetting(def.id, selected?.value ?? e.target.value);
                                }}
                                className="app-control px-3 py-1.5 text-xs text-foreground focus:outline-none"
                              >
                                {def.options.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>{(def.id === 'chimePreset' || def.id === 'alarmPreset') && <button type="button" onClick={() => focusAudio.previewChime(def.id === 'alarmPreset' ? settings.alarmPreset : settings.chimePreset, settings.soundEnabled && !settings.alertSoundPaused ? 100 : 0)} aria-label="Preview selected alert sound" title="Preview alert sound" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-primary transition hover:bg-primary/10"><Volume2 className="h-4 w-4" /></button>}</div>
                            ) : (
                              <input
                                type="text"
                                value={String(val || "")}
                                onChange={(e) => changeSetting(def.id, e.target.value)}
                                className="app-control px-3 py-1.5 text-xs text-foreground focus:outline-none"
                              />
                            )}

                            {/* Reset to default button */}
                            <button
                              type="button"
                              onClick={() => resetSetting(def.id as any)}
                              className="p-1.5 text-muted-foreground hover:text-foreground transition rounded-lg"
                              title="Reset to default"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* PIN Setup/Change Modal */}
      <PINModal
        isOpen={pinModalOpen}
        mode={pinModalMode}
        onSuccess={() => {
          setPinModalOpen(false);
          toast.success("Security PIN updated");
        }}
        onClose={() => setPinModalOpen(false)}
      />
    </div>
  );
}
