import { ShortcutRecorderDialog } from '@/components/shortcuts/ShortcutRecorderDialog';
import { isShortcutModified, resetSingleShortcutBinding } from '@/utils/shortcutCapture';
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
import { isDesktopApp } from '@/lib/platform/runtime';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { TimePickerField } from '@/components/ui/time-picker';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import { useCategories } from '@/hooks/useCategories';
import { normalizeDefaultSubjectSettingValue, resolveDefaultFocusCategory } from '@/utils/categoryResolution';

function SettingsNumberControl({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = React.useState(value);
  const [text, setText] = React.useState(String(value));

  React.useEffect(() => {
    setDraft(value);
    setText(String(value));
  }, [value]);

  const clamp = (raw: number) => {
    let clamped = Number.isFinite(raw) ? raw : value;
    if (min !== undefined) clamped = Math.max(min, clamped);
    if (max !== undefined) clamped = Math.min(max, clamped);
    return clamped;
  };

  const commitText = () => {
    const parsed = Number(text.trim());
    if (!Number.isFinite(parsed) || text.trim() === '') {
      setText(String(value));
      return;
    }
    const clamped = clamp(parsed);
    setDraft(clamped);
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  const stepBy = (delta: number) => {
    const clamped = clamp(value + delta);
    setDraft(clamped);
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {min !== undefined && max !== undefined && (
        <Slider
          value={[clamp(draft)]}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-label={label}
          onValueChange={([next]) => {
            setDraft(next);
            setText(String(next));
          }}
          onValueCommit={([next]) => {
            const clamped = clamp(next);
            if (clamped !== value) onCommit(clamped);
          }}
          className="w-28 sm:w-32"
        />
      )}
      <div className="app-control inline-flex h-8 items-center overflow-hidden p-0.5">
        <button
          type="button"
          disabled={disabled || (min !== undefined && value <= min)}
          onClick={() => stepBy(-step)}
          aria-label={`Decrease ${label}`}
          className="grid h-6 w-6 place-items-center rounded-[calc(var(--app-radius-control)-2px)] text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground disabled:opacity-40"
        >
          −
        </button>
        <input
          type="text"
          inputMode="numeric"
          aria-label={label}
          disabled={disabled}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commitText}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitText();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              stepBy(step);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              stepBy(-step);
            }
          }}
          className="w-12 bg-transparent text-center font-mono text-xs font-semibold tabular-nums text-foreground focus:outline-none"
        />
        <button
          type="button"
          disabled={disabled || (max !== undefined && value >= max)}
          onClick={() => stepBy(step)}
          aria-label={`Increase ${label}`}
          className="grid h-6 w-6 place-items-center rounded-[calc(var(--app-radius-control)-2px)] text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground disabled:opacity-40"
        >
          +
        </button>
      </div>
      {unit && (
        <span className="text-[11px] text-muted-foreground font-mono">
          {unit}
        </span>
      )}
    </div>
  );
}

function ShortcutRemapper({ bindings, onChange, target }: {
  bindings: Record<string, string>; onChange: (id: string, value: string) => void; target?: string | null;
}) {
  const [recording, setRecording] = React.useState<string | null>(null);
  const [resetError, setResetError] = React.useState('');
  const [query, setQuery] = React.useState('');
  const opener = React.useRef<HTMLButtonElement | null>(null);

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

  const visible = REMAPPABLE_SHORTCUTS.filter(item => `${item.label} ${shortcutBinding(bindings, item.id)}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="mb-4 space-y-3 border-b border-border/50 pb-4" aria-label="Remap shortcuts">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">Key bindings</h3>
      <div className="flex items-center gap-3">
        <button type="button" onClick={event => openKeyboardHelp(event.currentTarget)} className="text-xs text-primary hover:underline">Shortcut guide</button>
        <button type="button" onClick={() => { setResetError(''); onChange('__reset__', ''); }} className="text-xs text-primary hover:underline">Reset to new defaults</button>
      </div>
    </div>
    <WorkspaceSearchInput aria-label="Filter key bindings" placeholder="Filter by action or key" value={query}
      onValueChange={setQuery} containerClassName="w-full" />
    {resetError && <p role="alert" className="text-xs text-destructive">{resetError}</p>}
    <div className="grid gap-x-5 lg:grid-cols-2">
      {visible.map(item => {
        const modified = isShortcutModified(item.id, bindings);
        return <div key={item.id} className="flex min-w-0 items-center justify-between gap-2 border-b border-border/50 py-2">
          <span className="text-xs">{item.label}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {modified && <button type="button" aria-label={`Reset ${item.label} to default`}
              onClick={() => {
                setResetError('');
                const result = resetSingleShortcutBinding(item.id, bindings);
                if (!result.ok) {
                  setResetError(`Cannot restore ${result.defaultValue} for “${item.label}”: already used by “${result.conflict.label}”.`);
                  return;
                }
                onChange(item.id, result.value);
              }}
              className="rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground">Reset</button>}
            <button type="button" id={`binding-${item.id}`} aria-label={`Change keys for ${item.label}`}
              onClick={event => { opener.current = event.currentTarget; setResetError(''); setRecording(item.id); }}
              className="shrink-0 rounded-lg border border-border px-2 py-1.5 text-xs transition-colors hover:border-primary">
              {shortcutBinding(bindings, item.id) || 'Unassigned'}
            </button>
          </div>
        </div>;
      })}
    </div>
    {!visible.length && <p className="text-xs text-muted-foreground">No matching shortcuts.</p>}
    <ShortcutRecorderDialog
      recordingId={recording}
      bindings={bindings}
      onSave={(id, value) => { setResetError(''); onChange(id, value); }}
      onClose={() => setRecording(null)}
      openerRef={opener}
    />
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
  Monitor,
  Plug,
  Check,
  AlertCircle,
  LogOut,
  ExternalLink,
  MonitorCog,
  Gauge,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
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

interface DesktopDiagnostics {
  platform: string;
  isWayland: boolean;
  desktopEnvironment: string;
  trayAvailable: boolean;
  autostartEnabled: boolean;
  startMinimized: boolean;
  shortcutSupported: boolean;
  notes: string[];
}

function DesktopEnvironmentCard() {
  const [diagnostics, setDiagnostics] = React.useState<DesktopDiagnostics | null>(null);

  React.useEffect(() => {
    if (!isDesktopApp()) return;
    invoke<DesktopDiagnostics>('get_desktop_diagnostics')
      .then(setDiagnostics)
      .catch(() => {});
  }, []);

  if (!diagnostics) return null;

  return (
    <div className="mb-3 mt-2 rounded-xl border border-border/70 bg-card/60 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Monitor className="h-4 w-4 text-primary" />
          <span className="font-semibold capitalize text-foreground">
            {diagnostics.platform} {diagnostics.isWayland ? '(Wayland)' : diagnostics.platform === 'linux' ? '(X11)' : ''}
          </span>
          {diagnostics.desktopEnvironment && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {diagnostics.desktopEnvironment}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${diagnostics.trayAvailable ? 'bg-emerald-500/10 text-emerald-500' : 'bg-muted text-muted-foreground'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${diagnostics.trayAvailable ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />
            {diagnostics.trayAvailable ? 'Tray active' : 'No tray indicator'}
          </span>
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${diagnostics.autostartEnabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
            {diagnostics.autostartEnabled ? (diagnostics.startMinimized ? 'Startup (minimized)' : 'Startup enabled') : 'Startup off'}
          </span>
        </div>
      </div>
      {diagnostics.notes.length > 0 && (
        <div className="mt-2.5 space-y-1.5 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground">
          {diagnostics.notes.map((note, index) => (
            <div key={index} className="flex items-start gap-1.5">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>{note}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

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
  const { categories: userActiveCategories } = useCategories();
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
    const catParam =
      searchParams.get("category") ||
      (window.location.hash === "#sleep-block-settings" ? "dayTime" : window.location.hash.replace("#", ""));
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

  React.useEffect(() => {
    const clear = () => setSearchQuery("");
    window.addEventListener('karmyatra:clear-filters', clear);
    return () => window.removeEventListener('karmyatra:clear-filters', clear);
  }, []);

  const changeSetting = (id: string, value: unknown) => {
    if (id === 'theme') {
      transitionTheme(() => { void updateSetting('theme', value as ThemePreference); });
      return;
    }
    const previewVol = settings.soundEnabled && !settings.alertSoundPaused ? settings.alertVolume : 0;
    if ((id === 'chimePreset' || id === 'alarmPreset') && typeof value === 'string') focusAudio.previewChime(value, previewVol);
    if (id === 'alertChime' && value === true) focusAudio.previewChime(settings.chimePreset, previewVol);
    if (id === "closeToTray" && value === true) {
      void updateSettings({ showSystemTray: true, closeToTray: true });
      return;
    }
    if (id === "showSystemTray" && value === false) {
      void updateSettings({ showSystemTray: false, closeToTray: false });
      return;
    }
    if (id === "launchAtStartup" && value === false && settings.startMinimized) {
      void updateSettings({ launchAtStartup: false, startMinimized: false });
      return;
    }
    if ([
      'notificationsEnabled', 'taskRemindersEnabled',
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
            <WorkspaceSearchInput
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder="Search settings..."
              aria-label="Search settings"
              containerClassName="w-full sm:w-64"
            />
          </div>

          {/* Main 2-Column Layout */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Category Sidebar Navigation */}
            <div role="tablist" data-keyboard-tabs data-keyboard-tabs-primary aria-label="Settings categories" className="md:col-span-4 lg:col-span-3 flex flex-row md:flex-col gap-1.5 overflow-x-auto pb-2 md:pb-0 scrollbar-none">
              {categories.map((catKey) => {
                const meta = CATEGORY_METADATA[catKey];
                const isActive = activeCategory === catKey && !searchQuery;
                return (
                  <button
                    key={catKey}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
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
                    <Switch
                      checked={settings.backupReminderEnabled}
                      onCheckedChange={(checked) => changeSetting('backupReminderEnabled', checked)}
                      aria-label="Backup reminder"
                    />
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
                        className="h-full bg-primary rounded-full transition-[width]"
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
                  {activeCategory === 'desktop' && !searchQuery && (
                    isDesktopApp() ? (
                      <DesktopEnvironmentCard />
                    ) : (
                      <div className="mb-2 mt-3 rounded-xl border border-border/60 bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
                        <p className="font-semibold text-foreground">Desktop-only controls</p>
                        <p className="mt-1 leading-relaxed">You are currently using karmyatra. in the web or PWA runtime. Launch at startup, system tray, and global quick capture apply when running the Windows or Linux desktop app.</p>
                      </div>
                    )
                  )}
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
                      const disabledDesktopRuntime = def.category === "desktop" && !isDesktopApp();
                      const disabledByStartupOff = def.id === "startMinimized" && !settings.launchAtStartup;
                      const controlDisabled = disabledByLowResource || disabledDesktopRuntime || disabledByStartupOff;
                      const selectOptions = def.id === 'defaultSubject'
                        ? [
                            { value: 'other', label: 'Uncategorized' },
                            ...userActiveCategories.map((cat) => ({ value: cat.id, label: cat.name })),
                          ]
                        : def.options
                          ? [
                              ...def.options,
                              ...(def.id === 'soundDefault' ? settings.ambientPresets.map(preset => ({ value: `preset:${preset.id}`, label: preset.name })) : []),
                            ]
                          : [];
                      const isStaleDefaultSubject = def.id === 'defaultSubject'
                        && Boolean(val)
                        && val !== 'other'
                        && !resolveDefaultFocusCategory(String(val), userActiveCategories);
                      const selectValue = def.id === 'defaultSubject'
                        ? normalizeDefaultSubjectSettingValue(String(val || ''), userActiveCategories)
                        : String(val);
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
                              {isStaleDefaultSubject && <span className="mt-1 block text-muted-foreground">Saved category was archived or deleted; new sessions use Uncategorized.</span>}
                              {disabledByLowResource && <span id="neumorphism-low-resource" className="mt-1 block text-primary">Currently disabled by low resource mode.</span>}
                              {disabledByStartupOff && !disabledDesktopRuntime && <span id="start-minimized-requires-startup" className="mt-1 block text-muted-foreground">Turn on Launch at startup above to use Start minimized.</span>}
                            </p>
                          </div>

                          {/* Control Input */}
                          <div className={def.type === "day-review-sections" ? "w-full min-w-0 sm:max-w-md" : "flex items-center gap-3 shrink-0 self-end sm:self-center"}>
                            {def.type === "day-review-sections" ? (
                              <DayReviewSectionsEditor value={settings.dayReviewSections} onChange={(sections) => { void updateSetting('dayReviewSections', sections); }} />
                            ) : def.type === "boolean" ? (
                              <Switch
                                checked={Boolean(val)}
                                disabled={controlDisabled}
                                aria-describedby={disabledByLowResource ? "neumorphism-low-resource" : disabledByStartupOff ? "start-minimized-requires-startup" : undefined}
                                onCheckedChange={(checked) => changeSetting(def.id, checked)}
                                aria-label={def.label}
                              />
                            ) : def.type === "number" ? (
                              <SettingsNumberControl
                                label={def.label}
                                value={Number(val)}
                                min={def.min}
                                max={def.max}
                                step={def.step || 1}
                                unit={def.unit}
                                disabled={controlDisabled}
                                onCommit={(next) => changeSetting(def.id, next)}
                              />
                            ) : def.type === "time" ? (
                              <TimePickerField
                                value={String(val)}
                                timeFormat={settings.timeFormat}
                                disabled={controlDisabled}
                                ariaLabel={def.label}
                                onChange={(next) => changeSetting(def.id, next)}
                              />
                            ) : def.type === "select" && def.options ? (
                              <div className="flex items-center gap-2">
                                <Select
                                  value={selectValue}
                                  disabled={controlDisabled}
                                  onValueChange={(nextStr) => {
                                    const selected = selectOptions.find((option) => String(option.value) === nextStr);
                                    changeSetting(def.id, selected?.value ?? nextStr);
                                  }}
                                >
                                  <SelectTrigger className="app-control h-9 w-auto min-w-[175px] text-xs" aria-label={def.label}>
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {selectOptions.map((opt) => (
                                      <SelectItem key={String(opt.value)} value={String(opt.value)}>
                                        {opt.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                {(def.id === 'chimePreset' || def.id === 'alarmPreset') && (
                                  <button
                                    type="button"
                                    onClick={() => focusAudio.previewChime(def.id === 'alarmPreset' ? settings.alarmPreset : settings.chimePreset, settings.soundEnabled && !settings.alertSoundPaused ? settings.alertVolume : 0)}
                                    aria-label="Preview selected alert sound"
                                    title="Preview alert sound"
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-primary transition hover:bg-primary/10"
                                  >
                                    <Volume2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <Input
                                type="text"
                                disabled={controlDisabled}
                                value={String(val || "")}
                                onChange={(e) => changeSetting(def.id, e.target.value)}
                                className="h-9 w-40 text-xs"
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
