import * as React from "react";
import { invoke } from "@tauri-apps/api/core";
import { Link, useSearch } from "wouter";
import {
  ArrowDownToLine,
  Bell,
  CalendarCheck,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  History,
  Info,
  Keyboard,
  LogOut,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  Shield,
  Timer,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";

import { useSettings } from "@/context/SettingsContext";
import { useAuth } from "@/context/AuthContext";
import { useDesktopUpdater } from "@/context/DesktopUpdaterContext";
import { useCategories } from "@/hooks/useCategories";
import { REMAPPABLE_SHORTCUTS, shortcutBinding, openKeyboardHelp } from "@/hooks/useKeyboardShortcuts";
import {
  CATEGORY_METADATA,
  DEFAULT_SETTINGS,
  SETTINGS_REGISTRY,
  resolveSettingsCategory,
} from "@/lib/settingsRegistry";
import { SettingDefinition, SettingsCategory, LuminaSettings } from "@/types/settings";
import { requestFocusNotificationPermission } from "@/lib/platform/notifications";
import { readTextFileFromUser, saveTextFile } from "@/lib/platform/files";
import { isDesktopApp } from "@/lib/platform/runtime";
import { localCache } from "@/lib/localCache";
import { startBackgroundActivity } from "@/lib/backgroundActivities";
import { getStartupProgress } from "@/lib/loadingCoordinator";
import { formatDiagnosticsReport } from "@/lib/diagnostics";
import { toast } from "@/lib/toast";

const ChangelogModal = React.lazy(() => import("@/components/settings/ChangelogModal"));
const EraseAllDataModal = React.lazy(() => import("@/components/settings/EraseAllDataModal"));
import type { ThemePreference } from "@/lib/themes";
import { transitionTheme } from "@/utils/themeTransition";
import { focusAudio } from "@/utils/focusSound";
import { isShortcutModified, resetSingleShortcutBinding } from "@/utils/shortcutCapture";
import { exportAllUserData, importUserData } from "@/utils/backupRestore";
import { normalizeDefaultSubjectSettingValue, resolveDefaultFocusCategory } from "@/utils/categoryResolution";
import { computeDownloadPercent } from "@/utils/desktopUpdaterPolicy";

import { ShortcutRecorderDialog } from "@/components/shortcuts/ShortcutRecorderDialog";
import { JournalMethodSetting } from "@/components/settings/JournalMethodSetting";
import { AudioAlertsSettings } from "@/components/settings/AudioAlertsSettings";
import { DayReviewSectionsEditor } from "@/components/settings/DayReviewSectionsEditor";
import { CategoryManager } from "@/components/settings/CategoryManager";
import { OfflineDataHealthPanel } from "@/components/settings/OfflineDataHealthPanel";
import { PluginsSettings } from "@/components/settings/PluginsSettings";
import { PINModal } from "@/components/PINModal";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { TimePickerField } from "@/components/ui/time-picker";
import { WorkspaceSearchInput } from "@/components/ui/workspace-search-input";

const CATEGORY_ICONS: Record<SettingsCategory, React.ReactNode> = {
  appearance: <Palette className="h-4 w-4" />,
  dayRhythm: <Clock className="h-4 w-4" />,
  focusSound: <Timer className="h-4 w-4" />,
  tasksPlanner: <CalendarCheck className="h-4 w-4" />,
  notifications: <Bell className="h-4 w-4" />,
  controlsIntegrations: <Keyboard className="h-4 w-4" />,
  accountData: <Database className="h-4 w-4" />,
};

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
    if (!Number.isFinite(parsed) || text.trim() === "") {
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
            if (e.key === "Enter") {
              e.preventDefault();
              commitText();
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              stepBy(step);
            } else if (e.key === "ArrowDown") {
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
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
          {unit}
        </span>
      )}
    </div>
  );
}

function ShortcutRemapper({
  bindings,
  onChange,
  target,
}: {
  bindings: Record<string, string>;
  onChange: (id: string, value: string) => void;
  target?: string | null;
}) {
  const [recording, setRecording] = React.useState<string | null>(null);
  const [resetError, setResetError] = React.useState("");
  const [query, setQuery] = React.useState("");
  const opener = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!target) return;
    setQuery("");
    const frame = requestAnimationFrame(() => {
      const button = document.getElementById(`binding-${target}`);
      button?.scrollIntoView({ block: "center" });
      button?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);

  const visible = REMAPPABLE_SHORTCUTS.filter((item) =>
    `${item.label} ${shortcutBinding(bindings, item.id)}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );

  return (
    <section className="space-y-3 border-t border-border/40 pt-4" aria-label="Remap shortcuts">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-semibold text-foreground">Key bindings</h5>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={(event) => openKeyboardHelp(event.currentTarget)}
            className="text-xs text-primary hover:underline"
          >
            Shortcut guide
          </button>
          <button
            type="button"
            onClick={() => {
              setResetError("");
              onChange("__reset__", "");
            }}
            className="text-xs text-primary hover:underline"
          >
            Reset to defaults
          </button>
        </div>
      </div>
      <WorkspaceSearchInput
        aria-label="Filter key bindings"
        placeholder="Filter by action or key"
        value={query}
        onValueChange={setQuery}
        containerClassName="w-full"
      />
      {resetError && (
        <p role="alert" className="text-xs text-destructive">
          {resetError}
        </p>
      )}
      <div className="grid gap-x-5 lg:grid-cols-2">
        {visible.map((item) => {
          const modified = isShortcutModified(item.id, bindings);
          return (
            <div
              key={item.id}
              className="flex min-w-0 items-center justify-between gap-2 border-b border-border/40 py-2"
            >
              <span className="text-xs text-foreground">{item.label}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {modified && (
                  <button
                    type="button"
                    aria-label={`Reset ${item.label} to default`}
                    onClick={() => {
                      setResetError("");
                      const result = resetSingleShortcutBinding(item.id, bindings);
                      if (!result.ok) {
                        setResetError(
                          `Cannot restore ${result.defaultValue} for “${item.label}”: already used by “${result.conflict.label}”.`,
                        );
                        return;
                      }
                      onChange(item.id, result.value);
                    }}
                    className="rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  id={`binding-${item.id}`}
                  aria-label={`Change keys for ${item.label}`}
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setResetError("");
                    setRecording(item.id);
                  }}
                  className="shrink-0 rounded-lg border border-border px-2.5 py-1 font-mono text-xs transition-colors hover:border-primary"
                >
                  {shortcutBinding(bindings, item.id) || "Unassigned"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {!visible.length && <p className="text-xs text-muted-foreground">No matching shortcuts.</p>}
      <ShortcutRecorderDialog
        recordingId={recording}
        bindings={bindings}
        onSave={(id, value) => {
          setResetError("");
          onChange(id, value);
        }}
        onClose={() => setRecording(null)}
        openerRef={opener}
      />
    </section>
  );
}

interface DesktopDiagnostics {
  platform: string;
  isWayland: boolean;
  desktopEnvironment: string;
  trayAvailable: boolean;
  autostartEnabled: boolean;
  startMinimized: boolean;
  shortcutSupported: boolean;
  shortcutMode?: string;
  quickCaptureCommand?: string;
  focusOverlayPinSupported?: boolean;
  notes: string[];
}

function DesktopEnvironmentCard() {
  const [diagnostics, setDiagnostics] = React.useState<DesktopDiagnostics | null>(null);

  React.useEffect(() => {
    if (!isDesktopApp()) return;
    invoke<DesktopDiagnostics>("get_desktop_diagnostics")
      .then(setDiagnostics)
      .catch(() => {});
  }, []);

  if (!diagnostics) return null;

  const quickCaptureCmd = diagnostics.quickCaptureCommand || "karmyatra --quick-capture";
  const copyCommand = async (value: string, label: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      toast.success(`Copied ${label}`);
    } catch {
      toast.error(`Could not copy automatically: ${value}`);
    }
  };

  return (
    <div className="mb-3 rounded-xl border border-border/70 bg-muted/20 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Monitor className="h-4 w-4 text-primary" />
          <span className="font-semibold capitalize text-foreground">
            {diagnostics.platform}{" "}
            {diagnostics.isWayland ? "(Wayland)" : diagnostics.platform === "linux" ? "(X11)" : ""}
          </span>
          {diagnostics.desktopEnvironment && (
            <span className="text-[11px] text-muted-foreground">
              · {diagnostics.desktopEnvironment}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span>{diagnostics.trayAvailable ? "Tray active" : "Close minimizes safely"}</span>
          <span aria-hidden="true">·</span>
          <span>
            {diagnostics.autostartEnabled
              ? diagnostics.startMinimized
                ? "Startup (minimized)"
                : "Startup enabled"
              : "Startup off"}
          </span>
        </div>
      </div>
      {diagnostics.isWayland && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-[11px]">
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-foreground">Wayland global Quick Capture</p>
            <p className="truncate font-mono text-[10.5px] text-muted-foreground">{quickCaptureCmd}</p>
          </div>
          <button
            type="button"
            onClick={() => void copyCommand(quickCaptureCmd, "Quick Capture command")}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Copy className="h-3 w-3" />
            <span>Copy command</span>
          </button>
        </div>
      )}
      {diagnostics.notes.length > 0 && (
        <div className="mt-2 space-y-1 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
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

function DesktopUpdatesRow({ compact = false }: { compact?: boolean }) {
  const updater = useDesktopUpdater();
  if (!isDesktopApp()) return null;

  const {
    phase,
    updateMeta,
    downloadedBytes,
    totalBytes,
    lastCheckedAt,
    error,
    checkForUpdates,
    openUpdateModal,
    installUpdate,
    relaunchNow,
  } = updater;

  const percent = computeDownloadPercent(downloadedBytes, totalBytes);
  const isBusy = phase === "checking" || phase === "downloading" || phase === "installing";

  const statusText =
    phase === "readyToRelaunch"
      ? `Update v${updateMeta?.version ?? ""} installed · restart required`
      : phase === "installing"
        ? "Installing update…"
        : phase === "downloading"
          ? `Downloading v${updateMeta?.version ?? ""}${percent !== null ? ` · ${percent}%` : ""}`
          : updateMeta
            ? `Version ${updateMeta.version} is ready to download`
            : phase === "checking"
              ? "Checking GitHub Releases…"
              : phase === "error" && error
                ? error.title
                : phase === "upToDate" && lastCheckedAt
                  ? `Up to date · checked ${new Date(lastCheckedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : lastCheckedAt
                    ? `Last checked ${new Date(lastCheckedAt).toLocaleDateString([], { month: "short", day: "numeric" })}`
                    : `Running v${__APP_VERSION__} · signed updates via GitHub Releases`;

  return (
    <div
      className={
        compact
          ? "flex flex-wrap items-center justify-between gap-3 border-b border-border/40 pb-3"
          : "flex flex-wrap items-center justify-between gap-3 border-t border-border/40 pt-4"
      }
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-semibold text-foreground">Desktop App Updates</p>
        <p className="text-[11px] text-muted-foreground">{statusText}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {phase === "readyToRelaunch" ? (
          <button
            type="button"
            onClick={() => void relaunchNow()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restart to Update</span>
          </button>
        ) : phase === "downloading" || phase === "installing" ? (
          <button
            type="button"
            onClick={openUpdateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary/15 px-3.5 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            <span>{phase === "installing" ? "Installing…" : percent !== null ? `Downloading ${percent}%` : "Downloading…"}</span>
          </button>
        ) : updateMeta ? (
          <>
            <button
              type="button"
              onClick={() => {
                openUpdateModal();
                void installUpdate();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span>Download &amp; Install v{updateMeta.version}</span>
            </button>
            <button
              type="button"
              onClick={openUpdateModal}
              className="app-button-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-foreground transition-colors"
            >
              <span>Release Notes</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void checkForUpdates({ manual: true, openIfAvailable: true })}
              className="app-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${phase === "checking" ? "animate-spin" : ""}`} />
              <span>{phase === "checking" ? "Checking…" : "Check for updates"}</span>
            </button>
            {phase === "error" && (
              <button
                type="button"
                onClick={openUpdateModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border/70 px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span>Details</span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function groupBySection(defs: SettingDefinition[]): Array<{ section: string; items: SettingDefinition[] }> {
  const groups = new Map<string, SettingDefinition[]>();
  for (const def of defs) {
    const existing = groups.get(def.section);
    if (existing) existing.push(def);
    else groups.set(def.section, [def]);
  }
  return Array.from(groups.entries()).map(([section, items]) => ({ section, items }));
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
    if (typeof window === "undefined") return "appearance";
    const params = new URLSearchParams(window.location.search);
    const hashCategory = window.location.hash === "#sleep-block-settings" ? "dayRhythm" : window.location.hash.replace("#", "");
    return resolveSettingsCategory(params.get("category") || hashCategory, params.get("setting"));
  });
  const locationSearch = useSearch();
  const [searchQuery, setSearchQuery] = React.useState("");
  const [pinModalOpen, setPinModalOpen] = React.useState(false);
  const [pinModalMode, setPinModalMode] = React.useState<"setup" | "change">("setup");
  const [cacheSize, setCacheSize] = React.useState<number>(0);
  const [lastBackupAt, setLastBackupAt] = React.useState<number | null>(null);
  const [importingBackup, setImportingBackup] = React.useState(false);
  const [confirmingFactoryReset, setConfirmingFactoryReset] = React.useState(false);

  const backupKey = `karmyatra:last-full-backup:${uid || "device"}`;

  React.useEffect(() => {
    if (uid) setCacheSize(localCache.getCacheSize(uid));
  }, [uid]);

  React.useEffect(() => {
    try {
      const value = Number(localStorage.getItem(backupKey));
      setLastBackupAt(Number.isFinite(value) && value > 0 ? value : null);
    } catch {
      setLastBackupAt(null);
    }
  }, [backupKey]);

  const [changelogOpen, setChangelogOpen] = React.useState(false);
  const [eraseModalOpen, setEraseModalOpen] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const searchParams = new URLSearchParams(window.location.search);
    const targetSetting = searchParams.get("setting");
    const catParam =
      searchParams.get("category") ||
      (window.location.hash === "#sleep-block-settings" ? "dayRhythm" : window.location.hash.replace("#", ""));
    if (catParam || targetSetting) {
      setActiveCategory(resolveSettingsCategory(catParam, targetSetting));
    }
    setSearchQuery("");
    if (!targetSetting) return;
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const row = document.getElementById(
          targetSetting === "sleepBlockEnabled" ? "sleep-block-settings" : `setting-${targetSetting}`,
        );
        row?.scrollIntoView({ block: "center" });
        row?.focus({ preventScroll: true });
      }),
    );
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

  React.useEffect(() => () => focusAudio.stopChimePreview(), []);

  React.useEffect(() => {
    const clear = () => setSearchQuery("");
    window.addEventListener("karmyatra:clear-filters", clear);
    return () => window.removeEventListener("karmyatra:clear-filters", clear);
  }, []);

  const desktop = isDesktopApp();
  const categories = Object.keys(CATEGORY_METADATA) as SettingsCategory[];

  const activeCategorySections = React.useMemo(
    () => groupBySection(SETTINGS_REGISTRY.filter((d) => d.category === activeCategory && (desktop || !d.desktopOnly))),
    [activeCategory, desktop],
  );

  const searchResults = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTINGS_REGISTRY.filter(
      (d) =>
        (desktop || !d.desktopOnly) &&
        (d.label.toLowerCase().includes(q) ||
          d.description.toLowerCase().includes(q) ||
          d.section.toLowerCase().includes(q) ||
          CATEGORY_METADATA[d.category].label.toLowerCase().includes(q)),
    );
  }, [searchQuery, desktop]);

  const handleExportJson = async () => {
    try {
      const saved = await saveTextFile(`karmyatra_settings_${Date.now()}.json`, exportSettings(), {
        name: "karmyatra. settings",
        extensions: ["json"],
      });
      if (saved) toast.success("Settings exported as JSON");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export settings");
    }
  };

  const handleImportFile = async () => {
    try {
      const content = await readTextFileFromUser(".json,application/json", {
        name: "karmyatra. settings",
        extensions: ["json"],
      });
      if (content === null) return;
      const res = await importSettings(content);
      if (res.success) toast.success(res.message);
      else toast.error(res.message);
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
        try {
          localStorage.setItem(backupKey, String(savedAt));
        } catch {
          /* The backup file is already safely saved. */
        }
        window.dispatchEvent(new Event("karmyatra:backup-saved"));
        toast.success(
          result.cachedOffline
            ? "Offline cached backup saved (from local device cache)"
            : "Full ecosystem backup saved",
        );
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to export data");
    }
  };

  const handleImportAllFile = async () => {
    if (!uid || importingBackup) return;
    let activity: ReturnType<typeof startBackgroundActivity> | undefined;
    try {
      const text = await readTextFileFromUser(".json,application/json", {
        name: "karmyatra. backup",
        extensions: ["json"],
      });
      if (text === null) return;
      setImportingBackup(true);
      const runningActivity = startBackgroundActivity({
        title: "Restoring workspace backup",
        detail: "Validating backup before making changes.",
        workspaceKey: getStartupProgress().workspaceKey,
      });
      activity = runningActivity;
      const res = await importUserData(uid, text, (progress) => {
        if (progress.stage === "validating") {
          runningActivity.update({ detail: "Checking backup structure and records." });
        } else {
          const collection = progress.collection ? ` · ${progress.collection}` : "";
          runningActivity.update({
            detail: `Restoring records${collection}`,
            progress: progress.total
              ? { current: progress.current, total: progress.total, unit: "records" }
              : undefined,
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

  const changeSetting = (id: string, value: unknown) => {
    if (id === "theme") {
      transitionTheme(() => {
        void updateSetting("theme", value as ThemePreference);
      });
      return;
    }
    const previewVol = settings.soundEnabled && !settings.alertSoundPaused ? settings.alertVolume : 0;
    if ((id === "chimePreset" || id === "alarmPreset") && typeof value === "string") {
      focusAudio.previewChime(value, previewVol);
    }
    if (id === "alertChime" && value === true) {
      focusAudio.previewChime(settings.chimePreset, previewVol);
    }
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
    if (
      [
        "notificationsEnabled",
        "taskRemindersEnabled",
        "breakOneMinuteWarning",
        "routineRemindersEnabled",
        "weeklyReviewEnabled",
        "syncAttentionNotifications",
        "backupReminderEnabled",
      ].includes(id) &&
      value === true
    ) {
      void requestFocusNotificationPermission().catch(() => false);
    }
    void updateSetting(id as keyof LuminaSettings, value as never);
  };

  const renderSettingRow = (def: SettingDefinition) => {
    if (def.type === "journal-method") {
      return (
        <section
          key={def.id}
          id={`setting-${def.id}`}
          tabIndex={-1}
          aria-label={def.label}
          className="app-row space-y-3"
        >
          <p className="text-xs text-muted-foreground">{def.description}</p>
          <JournalMethodSetting
            value={settings.journalMethod}
            onApply={(method) => updateSetting("journalMethod", method)}
          />
        </section>
      );
    }

    const val = (settings as Record<string, any>)[def.id];
    const disabledByLowResource = def.id === "neumorphism" && settings.performanceMode;
    const disabledDesktopRuntime = def.section === "Desktop App & System Tray" && !isDesktopApp();
    const disabledByStartupOff = def.id === "startMinimized" && !settings.launchAtStartup;
    const controlDisabled = disabledByLowResource || disabledDesktopRuntime || disabledByStartupOff;

    const selectOptions =
      def.id === "defaultSubject"
        ? [
            { value: "other", label: "Uncategorized" },
            ...userActiveCategories.map((cat) => ({ value: cat.id, label: cat.name })),
          ]
        : def.options
          ? [
              ...def.options,
              ...(def.id === "soundDefault"
                ? settings.ambientPresets.map((preset) => ({
                    value: `preset:${preset.id}`,
                    label: preset.name,
                  }))
                : []),
            ]
          : [];

    const isStaleDefaultSubject =
      def.id === "defaultSubject" &&
      Boolean(val) &&
      val !== "other" &&
      !resolveDefaultFocusCategory(String(val), userActiveCategories);

    const selectValue =
      def.id === "defaultSubject"
        ? normalizeDefaultSubjectSettingValue(String(val || ""), userActiveCategories)
        : String(val);

    return (
      <div
        key={def.id}
        id={def.id === "sleepBlockEnabled" ? "sleep-block-settings" : `setting-${def.id}`}
        tabIndex={-1}
        className="app-row flex flex-col justify-between gap-4 sm:flex-row sm:items-center"
      >
        <div className="max-w-md space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-foreground">{def.label}</span>
            {(def.badge || def.isPerDevice || def.isAdvanced) && (
              <span className="text-[11px] font-medium text-muted-foreground">
                {[def.badge, def.isPerDevice ? "This device" : null, def.isAdvanced ? "Advanced" : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {def.description}
            {isStaleDefaultSubject && (
              <span className="mt-1 block text-muted-foreground">
                Saved category was archived or deleted; new sessions use Uncategorized.
              </span>
            )}
            {disabledByLowResource && (
              <span id="neumorphism-low-resource" className="mt-1 block text-primary">
                Currently paused while Low resource mode is enabled.
              </span>
            )}
            {disabledByStartupOff && !disabledDesktopRuntime && (
              <span id="start-minimized-requires-startup" className="mt-1 block text-muted-foreground">
                Turn on Launch at startup above to use Start minimized.
              </span>
            )}
          </p>
        </div>

        <div
          className={
            def.type === "day-review-sections"
              ? "w-full min-w-0 sm:max-w-md"
              : "flex shrink-0 items-center gap-3 self-end sm:self-center"
          }
        >
          {def.type === "day-review-sections" ? (
            <DayReviewSectionsEditor
              value={settings.dayReviewSections}
              onChange={(sections) => {
                void updateSetting("dayReviewSections", sections);
              }}
            />
          ) : def.type === "boolean" ? (
            <Switch
              checked={Boolean(val)}
              disabled={controlDisabled}
              aria-describedby={
                disabledByLowResource
                  ? "neumorphism-low-resource"
                  : disabledByStartupOff
                    ? "start-minimized-requires-startup"
                    : undefined
              }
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
              {(def.id === "chimePreset" || def.id === "alarmPreset") && (
                <button
                  type="button"
                  onClick={() =>
                    focusAudio.previewChime(
                      def.id === "alarmPreset" ? settings.alarmPreset : settings.chimePreset,
                      settings.soundEnabled && !settings.alertSoundPaused ? settings.alertVolume : 0,
                    )
                  }
                  aria-label="Preview selected alert sound"
                  title="Preview alert sound"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-primary transition-colors hover:bg-primary/10"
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

          <button
            type="button"
            onClick={() => resetSetting(def.id as keyof LuminaSettings)}
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:text-foreground"
            title="Reset to default"
            aria-label={`Reset ${def.label} to default`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="app-glass-canvas flex min-h-0 flex-col bg-background lumina-mesh-bg text-foreground">
      <main className="workspace-page relative flex flex-1">
        <div className="flex w-full flex-1 flex-col gap-3.5 sm:gap-6">
          {/* Header */}
          <div className="flex flex-col gap-2.5 sm:gap-4 border-b border-border/40 pb-2.5 sm:pb-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-medium text-muted-foreground">karmyatra. · Workspace Settings</p>
              <h1 className="mt-0.5 text-lg font-semibold tracking-tight text-foreground">
                Preferences &amp; System Control
              </h1>
            </div>

            <WorkspaceSearchInput
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder="Search any setting, shortcut, or section..."
              aria-label="Search settings"
              containerClassName="w-full sm:w-72"
            />
          </div>

          {/* Main 2-Column Layout */}
          <div className="grid grid-cols-1 items-start gap-3.5 sm:gap-6 md:grid-cols-12">
            {/* 7-Tab Navigation Sidebar */}
            <div
              role="tablist"
              data-keyboard-tabs
              data-keyboard-tabs-primary
              aria-label="Settings categories"
              className="flex flex-row gap-1.5 overflow-x-auto pb-2 scrollbar-none md:col-span-4 md:flex-col md:pb-0 lg:col-span-3"
            >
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
                      setConfirmingFactoryReset(false);
                    }}
                    className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-2xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors duration-150 ${
                      isActive
                        ? "border-border/60 bg-card text-foreground shadow-sm"
                        : "border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                    }`}
                  >
                    <span className={isActive ? "text-primary" : "text-muted-foreground"}>
                      {CATEGORY_ICONS[catKey]}
                    </span>
                    <span className="truncate">{meta.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Content Column */}
            <div className="flex flex-col gap-3 sm:gap-5 md:col-span-8 lg:col-span-9">
              {searchQuery.trim() ? (
                /* Search Results View */
                <div className="app-panel p-3 sm:p-5 space-y-3 sm:space-y-4">
                  <div className="flex items-center justify-between border-b border-border/40 pb-2.5">
                    <p className="text-xs font-semibold text-foreground">
                      {searchResults.length} setting{searchResults.length === 1 ? "" : "s"} matching &ldquo;{searchQuery.trim()}&rdquo;
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Clear search
                    </button>
                  </div>
                  {searchResults.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No settings found matching &ldquo;{searchQuery.trim()}&rdquo;.
                    </p>
                  ) : (
                    <div className="space-y-3.5 sm:space-y-5">
                      {groupBySection(searchResults).map((group) => {
                        const cat = group.items[0]?.category;
                        return (
                          <section key={`${cat}:${group.section}`} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 pb-1">
                              <h3 className="text-xs font-semibold text-muted-foreground">
                                {CATEGORY_METADATA[cat].label} · {group.section}
                              </h3>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveCategory(cat);
                                  setSearchQuery("");
                                }}
                                className="text-[11px] font-medium text-primary hover:underline"
                              >
                                Open tab →
                              </button>
                            </div>
                            <div className="divide-y divide-border/30">{group.items.map(renderSettingRow)}</div>
                          </section>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Category Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/30 pb-2.5">
                    <div>
                      <h2 className="text-base font-semibold text-foreground">
                        {CATEGORY_METADATA[activeCategory].label}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {activeCategory === "controlsIntegrations" && !desktop
                          ? "Keyboard shortcuts and connected calendars"
                          : CATEGORY_METADATA[activeCategory].description}
                      </p>
                    </div>

                    {activeCategory !== "accountData" && (
                      <button
                        type="button"
                        onClick={() => resetCategory(activeCategory)}
                        className="flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset Section</span>
                      </button>
                    )}
                  </div>

                  {/* Account, Data & About Tab */}
                  {activeCategory === "accountData" ? (
                    <div className="flex flex-col gap-3 sm:gap-5">
                      {/* Account & Security */}
                      <section className="app-panel space-y-3.5 sm:space-y-5 p-3 sm:p-5">
                        <div className="border-b border-border/40 pb-2.5">
                          <h3 className="text-sm font-semibold text-foreground">Account &amp; Security</h3>
                          <p className="text-xs text-muted-foreground">
                            Switch between cloud sync and device-only mode, or configure your Promises access PIN.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary">
                              {user?.displayName?.[0] || user?.email?.[0] || "U"}
                            </div>
                            <div>
                              <p className="text-xs font-semibold text-foreground">
                                {user?.displayName || "karmyatra. User"}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {isLocalWorkspace ? "Stored locally on this device" : user?.email}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                void handleWorkspaceSwitch();
                              }}
                              className="rounded-xl border border-border/70 bg-background/50 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                            >
                              {isLocalWorkspace ? "Use signed-in account" : "Switch to on-device workspace"}
                            </button>
                            <button
                              type="button"
                              onClick={handleSignOut}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-destructive/10 px-3.5 py-2 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/20"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              <span>{isLocalWorkspace ? "Leave device workspace" : "Sign Out"}</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/40 pt-4">
                          <div className="max-w-md space-y-0.5">
                            <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <Shield className="h-3.5 w-3.5 text-primary" />
                              <span>Promises access PIN</span>
                            </p>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                              Adds an in-app access prompt for Promises. It does not encrypt data stored in cloud sync or local cache.
                            </p>
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPinModalMode("setup");
                                setPinModalOpen(true);
                              }}
                              className="rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                            >
                              Configure PIN
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPinModalMode("change");
                                setPinModalOpen(true);
                              }}
                              className="app-button-secondary px-3.5 py-2 text-xs font-semibold text-foreground transition-colors"
                            >
                              Change PIN
                            </button>
                          </div>
                        </div>
                      </section>

                      {/* Backups, Trash & Storage */}
                      <section className="app-panel space-y-3.5 sm:space-y-5 p-3 sm:p-5">
                        <div className="border-b border-border/40 pb-2.5">
                          <h3 className="text-sm font-semibold text-foreground">Backups, Trash &amp; Storage</h3>
                          <p className="text-xs text-muted-foreground">
                            Full ecosystem export/restore, deleted task recovery, and local cache management.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="max-w-md">
                            <p className="text-xs font-semibold text-foreground">Full Ecosystem Backup &amp; Restore</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Complete snapshot of tasks, categories, habits, focus sessions, day records, and journals.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={handleExportAll}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Export Full Backup</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleImportAllFile}
                              disabled={importingBackup}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border/50 bg-muted/60 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:cursor-wait disabled:opacity-60"
                            >
                              <Upload className="h-3.5 w-3.5" />
                              <span>{importingBackup ? "Restoring…" : "Restore Backup"}</span>
                            </button>
                          </div>
                        </div>

                        <OfflineDataHealthPanel
                          lastBackupAt={lastBackupAt}
                          backupReminderEnabled={settings.backupReminderEnabled}
                        />

                        {/* Registry items for accountData (backupReminderEnabled — single canonical control) */}
                        <div className="border-t border-border/40 pt-2">
                          {activeCategorySections.flatMap((g) => g.items).map(renderSettingRow)}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/40 pt-4">
                          <div>
                            <p className="text-xs font-semibold text-foreground">Settings-Only JSON</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Transfer just your karmyatra. preferences across workspaces.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={handleExportJson}
                              className="app-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Export Settings</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleImportFile}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border/50 bg-muted/60 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                            >
                              <Upload className="h-3.5 w-3.5" />
                              <span>Import Settings</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/40 pt-4">
                          <div className="flex-1 min-w-[200px] space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-foreground">Local quick cache</span>
                              <span className="font-mono font-semibold tabular-nums text-muted-foreground">
                                {(cacheSize / 1024).toFixed(1)} KB / 5 MB
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary transition-[width]"
                                style={{ width: `${Math.min(100, (cacheSize / (5 * 1024 * 1024)) * 100)}%` }}
                              />
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              Clearing cached copies does not delete saved workspace data.
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(event) =>
                                window.dispatchEvent(
                                  new CustomEvent("lumina_open_task_trash", { detail: event.currentTarget }),
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Task Trash</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleClearCache}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-destructive/10 px-3.5 py-2 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/20"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Clear Cache</span>
                            </button>
                          </div>
                        </div>
                      </section>

                      {/* About & Updates */}
                      <section className="app-panel space-y-3 sm:space-y-4 p-3 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary text-sm font-bold text-primary-foreground">
                              K
                            </div>
                            <div>
                              <h3 className="font-serif text-base font-bold text-foreground">karmyatra.</h3>
                              <p className="text-xs text-muted-foreground">
                                Version <span className="font-mono tabular-nums">{__APP_VERSION__}</span> · Distraction-free planner &amp; daily review
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setChangelogOpen(true)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background/70 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <History className="h-3.5 w-3.5 text-primary" />
                              <span>What&apos;s New</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const report = formatDiagnosticsReport(__APP_VERSION__);
                                if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
                                  void navigator.clipboard.writeText(report).then(
                                    () => toast.success("Diagnostics copied to clipboard."),
                                    () => toast.error("Could not copy diagnostics."),
                                  );
                                } else {
                                  toast.error("Clipboard is unavailable on this device.");
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background/70 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                              <span>Copy diagnostics</span>
                            </button>
                            <Link
                              href="/guide"
                              className="inline-flex items-center gap-1.5 rounded-xl bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>Explore Full Guide</span>
                            </Link>
                          </div>
                        </div>

                        <DesktopUpdatesRow />
                      </section>

                      {changelogOpen && (
                        <React.Suspense fallback={null}>
                          <ChangelogModal open={changelogOpen} onOpenChange={setChangelogOpen} />
                        </React.Suspense>
                      )}

                      <section className="rounded-2xl sm:rounded-3xl border border-rose-500/30 bg-rose-500/5 p-3.5 sm:p-5 space-y-3 sm:space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="max-w-md space-y-0.5">
                            <h3 className="text-sm font-semibold text-rose-500 dark:text-rose-300">Danger Zone</h3>
                            <p className="text-xs text-muted-foreground">
                              Reset every preference across all 7 tabs back to factory defaults. Your tasks, logs, and notes stay untouched.
                            </p>
                          </div>
                          {confirmingFactoryReset ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmingFactoryReset(false)}
                                className="rounded-xl border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmingFactoryReset(false);
                                  void resetAllSettings();
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>Confirm Reset All</span>
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmingFactoryReset(true)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-700"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Reset All Settings</span>
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-rose-500/20 pt-4">
                          <div className="max-w-md space-y-0.5">
                            <p className="text-xs font-semibold text-rose-600 dark:text-rose-300">
                              Erase All Data &amp; Start Fresh
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Delete all local tasks, logs, habits, goals, reflections, drafts, settings, caches
                              {desktop ? ", and desktop snapshots" : ""} so karmyatra. restarts like a first visit.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setEraseModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-background/70 px-3.5 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-600 hover:text-white dark:text-rose-300 dark:hover:text-white"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Erase All Data</span>
                          </button>
                        </div>
                      </section>

                      {eraseModalOpen && (
                        <React.Suspense fallback={null}>
                          <EraseAllDataModal
                            open={eraseModalOpen}
                            onOpenChange={setEraseModalOpen}
                            activeUid={uid || null}
                            isLocalWorkspace={isLocalWorkspace}
                            signOut={signOut}
                          />
                        </React.Suspense>
                      )}
                    </div>
                  ) : (
                    /* Sub-sectioned Settings Sections */
                    <div className="flex flex-col gap-3 sm:gap-5">
                      {activeCategorySections.map(({ section, items }) => (
                        <section key={section} className="app-panel space-y-2.5 sm:space-y-3 p-3 sm:p-5">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2">
                            <h3 className="text-sm font-semibold text-foreground">{section}</h3>
                            {activeCategory === "focusSound" && section === "Pomodoro & Ultradian Timers" && (
                              <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                                {settings.pomodoroRoundsBeforeLongBreak} Cycles Loop
                              </span>
                            )}
                            {activeCategory === "tasksPlanner" && section === "Promises & Task Trash" && (
                              <button
                                type="button"
                                onClick={(event) =>
                                  window.dispatchEvent(
                                    new CustomEvent("lumina_open_task_trash", { detail: event.currentTarget }),
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Open Task Trash</span>
                              </button>
                            )}
                          </div>

                          {/* Live Pomodoro Cycle Preview inside Timers section */}
                          {activeCategory === "focusSound" && section === "Pomodoro & Ultradian Timers" && (
                            <div className="space-y-2 rounded-2xl border border-border/50 bg-muted/20 p-3.5">
                              <p className="text-xs leading-relaxed text-muted-foreground">
                                Cycle preview:{" "}
                                <strong className="font-mono tabular-nums text-foreground">
                                  {settings.pomodoroFocusDuration}m
                                </strong>{" "}
                                focus →{" "}
                                <strong className="font-mono tabular-nums text-foreground">
                                  {settings.pomodoroShortBreakDuration}m
                                </strong>{" "}
                                short break →{" "}
                                <strong className="font-mono tabular-nums text-foreground">
                                  {settings.pomodoroLongBreakDuration}m
                                </strong>{" "}
                                long break after{" "}
                                <strong className="font-mono tabular-nums text-foreground">
                                  {settings.pomodoroRoundsBeforeLongBreak} rounds
                                </strong>
                                .
                              </p>
                              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none text-[11px] font-mono tabular-nums">
                                {Array.from({ length: settings.pomodoroRoundsBeforeLongBreak }).map((_, idx) => {
                                  const isLast = idx === settings.pomodoroRoundsBeforeLongBreak - 1;
                                  return (
                                    <React.Fragment key={idx}>
                                      <span className="shrink-0 rounded-lg border border-primary/25 bg-primary/15 px-2 py-0.5 font-sans font-semibold text-primary">
                                        #{idx + 1} · {settings.pomodoroFocusDuration}m
                                      </span>
                                      <span
                                        className={`shrink-0 rounded-lg border px-2 py-0.5 font-sans font-semibold ${
                                          isLast
                                            ? "border-blue-500/30 bg-blue-500/15 text-blue-500 dark:text-blue-400"
                                            : "border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                        }`}
                                      >
                                        {isLast
                                          ? `Long ${settings.pomodoroLongBreakDuration}m`
                                          : `Break ${settings.pomodoroShortBreakDuration}m`}
                                      </span>
                                    </React.Fragment>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Desktop Runtime Banner & Updates inside Desktop App section */}
                          {activeCategory === "controlsIntegrations" && section === "Desktop App & System Tray" && desktop && (
                            <>
                              <DesktopEnvironmentCard />
                              <DesktopUpdatesRow compact />
                            </>
                          )}

                          <div className="divide-y divide-border/30">{items.map(renderSettingRow)}</div>

                          {activeCategory === "controlsIntegrations" && section === "Keyboard & Shortcuts" && (
                            <ShortcutRemapper
                              target={new URLSearchParams(locationSearch).get("shortcut")}
                              bindings={settings.keyboardBindings || {}}
                              onChange={(id, value) =>
                                updateSetting(
                                  "keyboardBindings",
                                  id === "__reset__"
                                    ? DEFAULT_SETTINGS.keyboardBindings
                                    : { ...(settings.keyboardBindings || {}), [id]: value },
                                )
                              }
                            />
                          )}
                        </section>
                      ))}

                      {/* Embedded Shared Categories Ecosystem inside Tasks & Commitments */}
                      {activeCategory === "tasksPlanner" && (
                        <section className="app-panel p-3 sm:p-5">
                          <CategoryManager />
                        </section>
                      )}

                      {/* Embedded Audio Alerts Permissions & Category Rules inside Notifications & Reminders */}
                      {activeCategory === "notifications" && (
                        <section className="app-panel p-3 sm:p-5">
                          <h3 className="mb-1 text-sm font-semibold text-foreground">
                            Permissions, Delivery &amp; Alert Channels
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            Test system notifications, configure browser sound, and choose chime or alarm behavior per alert type.
                          </p>
                          <AudioAlertsSettings />
                        </section>
                      )}

                      {/* Embedded Calendar Integrations inside Controls & Integrations */}
                      {activeCategory === "controlsIntegrations" && <PluginsSettings />}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </main>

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
