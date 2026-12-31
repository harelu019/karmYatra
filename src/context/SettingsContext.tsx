import { THEME_CLASS_NAMES, themeFamily, type ThemeFamily, type ThemeId } from '@/lib/themes';
import { resolveThemePreference, useSystemTheme } from '@/lib/systemTheme';
import { isNeumorphismEnabled } from '@/lib/appearancePolicy';
import { restoreMotionPreference } from '@/utils/motionPreference';
import { applyMotionPreference } from "@/lib/motionPolicy";
import * as React from "react";
import { doc, deleteField, getDocFromCache, onSnapshot, setDoc } from "@/lib/dataStore";
import { accountSettingsPatch, deviceSettingKeys } from "@/lib/settingsSync";
import { deviceStateStorage, flushDeviceState } from "@/lib/storage/deviceState";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { localCache } from "@/lib/localCache";
import { safeJsonParse } from "@/lib/safeJson";
import {
  CATEGORY_METADATA,
  DEFAULT_SETTINGS,
  SETTINGS_REGISTRY,
  sanitizeSettings,
} from "@/lib/settingsRegistry";
import { LuminaSettings, SettingsCategory } from "@/types/settings";
import { toast } from "@/lib/toast";

export interface SettingsActionsValue {
  updateSetting: <K extends keyof LuminaSettings>(
    key: K,
    value: LuminaSettings[K]
  ) => Promise<void>;
  updateSettings: (partial: Partial<LuminaSettings>) => Promise<void>;
  resetSetting: (key: keyof LuminaSettings) => Promise<void>;
  resetCategory: (category: SettingsCategory) => Promise<void>;
  resetAllSettings: () => Promise<void>;
  undoLastChange: () => Promise<void>;
  exportSettings: () => string;
  importSettings: (
    jsonStr: string
  ) => Promise<{ success: boolean; message: string }>;
}

export interface SettingsContextValue extends SettingsActionsValue {
  settings: LuminaSettings;
  resolvedTheme: ThemeId;
  systemTheme: ThemeFamily;
  /** True only while no usable settings value exists. Defaults/cache are usable immediately. */
  loading: boolean;
  /** True while account settings still need server reconciliation. */
  refreshing: boolean;
}

const SettingsContext = React.createContext<SettingsContextValue | null>(null);
const SettingsActionsContext = React.createContext<SettingsActionsValue | null>(null);

const DEVICE_SETTINGS_KEY = "karmyatra:device-settings:v1";
const PERFORMANCE_MODE_KEY = "karmyatra:performance-mode:v1";
const PRELOAD_COMMON_SCREENS_KEY = "karmyatra:preload-common-screens:v1";
type DeviceSettings = Pick<LuminaSettings, typeof deviceSettingKeys[number]>;

function readDeviceSettings(uid: string): Partial<DeviceSettings> {
  const result: Partial<DeviceSettings> = {};
  const raw = deviceStateStorage.getItem(`${DEVICE_SETTINGS_KEY}:${uid || "device"}`);
  const parsed = safeJsonParse<Record<string, unknown>>(raw, { fallback: {}, scope: 'settings.readDevice' });
  for (const key of ["reduceMotion", "unloadInactiveTabs", "transparentSurfaces", "neumorphism", "launchAtStartup", "startMinimized", "showSystemTray", "closeToTray", "globalQuickCaptureShortcut", "backupReminderEnabled", "zenBlackoutEnabled", "immersionFullscreen"] as const) {
    if (typeof parsed[key] === "boolean") result[key] = parsed[key];
  }
  if (parsed.colorfulBackgroundMode === 'adaptive' || parsed.colorfulBackgroundMode === 'static') result.colorfulBackgroundMode = parsed.colorfulBackgroundMode;
  try {
    const performanceMode = localStorage.getItem(PERFORMANCE_MODE_KEY);
    if (performanceMode === "true" || performanceMode === "false") result.performanceMode = performanceMode === "true";
    else if (typeof parsed.performanceMode === "boolean") result.performanceMode = parsed.performanceMode;
  } catch {
    if (typeof parsed.performanceMode === "boolean") result.performanceMode = parsed.performanceMode;
  }
  try {
    const preloadCommonScreens = localStorage.getItem(PRELOAD_COMMON_SCREENS_KEY);
    if (preloadCommonScreens === "true" || preloadCommonScreens === "false") result.preloadCommonScreens = preloadCommonScreens === "true";
    else if (typeof parsed.preloadCommonScreens === "boolean") result.preloadCommonScreens = parsed.preloadCommonScreens;
  } catch {
    if (typeof parsed.preloadCommonScreens === "boolean") result.preloadCommonScreens = parsed.preloadCommonScreens;
  }
  try { const restored = restoreMotionPreference(deviceStateStorage, uid); if (restored !== undefined) result.reduceMotion = restored; } catch { result.reduceMotion = false; }
  return result;
}

async function saveDeviceSettings(uid: string, settings: LuminaSettings): Promise<void> {
  const values: DeviceSettings = {
    reduceMotion: settings.reduceMotion,
    performanceMode: settings.performanceMode,
    unloadInactiveTabs: settings.unloadInactiveTabs,
    colorfulBackgroundMode: settings.colorfulBackgroundMode,
    transparentSurfaces: settings.transparentSurfaces,
    neumorphism: settings.neumorphism,
    preloadCommonScreens: settings.preloadCommonScreens,
    launchAtStartup: settings.launchAtStartup,
    startMinimized: settings.startMinimized,
    showSystemTray: settings.showSystemTray,
    closeToTray: settings.closeToTray,
    globalQuickCaptureShortcut: settings.globalQuickCaptureShortcut,
    backupReminderEnabled: settings.backupReminderEnabled,
    zenBlackoutEnabled: settings.zenBlackoutEnabled,
    immersionFullscreen: settings.immersionFullscreen,
  };
  const key = `${DEVICE_SETTINGS_KEY}:${uid || "device"}`;
  deviceStateStorage.setItem(key, JSON.stringify(values));
  try { localStorage.setItem(PERFORMANCE_MODE_KEY, String(settings.performanceMode)); }
  catch { /* The default remains low resource mode when local storage is unavailable. */ }
  try { localStorage.setItem(PRELOAD_COMMON_SCREENS_KEY, String(settings.preloadCommonScreens)); }
  catch { /* Preloading remains disabled if the local preference cannot be saved. */ }
  await flushDeviceState(key);
}

function withDeviceSettings(uid: string, settings: Partial<LuminaSettings>): LuminaSettings {
  return sanitizeSettings({ ...settings, ...readDeviceSettings(uid) });
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const systemTheme = useSystemTheme();

  // Load from cache first
  const [settings, setSettings] = React.useState<LuminaSettings>(() => {
    const cached = uid ? localCache.get<Partial<LuminaSettings>>(uid, "focusSettings") : null;
    return withDeviceSettings(uid, cached ?? DEFAULT_SETTINGS);
  });
  const settingsRef = React.useRef(settings);
  const ownerRef = React.useRef(uid);
  ownerRef.current = uid;
  const pendingSaves = React.useRef(new Map<string, number>());
  const saveQueue = React.useRef<Promise<unknown>>(Promise.resolve());
  const replaceSettings = React.useCallback((value: LuminaSettings) => {
    settingsRef.current = value;
    setSettings(value);
  }, []);
  const [loading, setLoading] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(Boolean(uid));

  // Undo history stack
  const undoStackRef = React.useRef<{ prev: Partial<LuminaSettings>; label: string }[]>([]);

  React.useLayoutEffect(() => {
    document.documentElement.dataset.feedbackSound = settings.soundEnabled && settings.soundVolume > 0 ? 'on' : 'off';
  }, [settings.soundEnabled, settings.soundVolume]);

  React.useLayoutEffect(() => {
    document.documentElement.classList.toggle("neu-enabled", isNeumorphismEnabled({
      neumorphism: settings.neumorphism,
      performanceMode: settings.performanceMode,
    }));
    return () => document.documentElement.classList.remove("neu-enabled");
  }, [settings.neumorphism, settings.performanceMode]);

  React.useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-translucent-popups', settings.transparentSurfaces);
    return () => root.removeAttribute('data-translucent-popups');
  }, [settings.transparentSurfaces]);

  const resolvedTheme = React.useMemo(
    () => resolveThemePreference(settings.theme, systemTheme),
    [settings.theme, systemTheme],
  );

  // Single owner for theme classes, palette identity, colorScheme, and the pre-paint mirror.
  React.useLayoutEffect(() => {
    const root = document.documentElement;
    const family = themeFamily(resolvedTheme, systemTheme);
    const familyClasses = new Set(Object.values(THEME_CLASS_NAMES));
    familyClasses.add('light');
    familyClasses.add('dark');
    for (const cls of familyClasses) {
      root.classList.toggle(cls, cls === family);
    }
    root.dataset.theme = resolvedTheme;
    root.style.colorScheme = family;
    try {
      // Keep the stored preference (`system` / `light` / `dark`) instead of the resolved family
      // so future OS theme flips are picked up on the next pre-paint.
      localStorage.setItem('theme', settings.theme || 'system');
    } catch { /* Storage may be blocked in restricted contexts. */ }
  }, [resolvedTheme, settings.theme, systemTheme]);

  // Reflect layout density onto DOM
  React.useEffect(() => {
    if (settings.compactDensity) {
      document.documentElement.classList.add("compact-density");
    } else {
      document.documentElement.classList.remove("compact-density");
    }
  }, [settings.compactDensity]);

  React.useLayoutEffect(() => {
    const removeMotionPreference = applyMotionPreference(settings.reduceMotion, settings.performanceMode);
    return removeMotionPreference;
  }, [settings.reduceMotion, settings.performanceMode]);

  // Account records synchronize through IndexedDB. Web Storage events only
  // refresh the device-local preferences and the early-paint mirror.
  React.useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (pendingSaves.current.get(uid)) return;
      if (e.key === `${DEVICE_SETTINGS_KEY}:${uid || 'device'}` || e.key === PERFORMANCE_MODE_KEY || e.key === PRELOAD_COMMON_SCREENS_KEY)
        replaceSettings(withDeviceSettings(uid, settingsRef.current));
    };
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener("storage", onStorage);
    };
  }, [uid, replaceSettings]);

  // Firestore sync
  React.useLayoutEffect(() => {
    if (!uid) {
      replaceSettings(withDeviceSettings(uid, DEFAULT_SETTINGS));
      setLoading(false);
      setRefreshing(false);
      return;
    }

    // Auth can resolve after the app shell mounts (notably in the Tauri
    // WebView). Hydrate this account's own cached settings immediately instead
    // of briefly reusing defaults or the previous workspace's preferences.
    const cached = localCache.get<Partial<LuminaSettings>>(uid, "focusSettings");
    undoStackRef.current = [];
    replaceSettings(withDeviceSettings(uid, cached ?? DEFAULT_SETTINGS));
    setLoading(false);
    setRefreshing(true);

    const docRef = doc(db, "users", uid, "userSettings", "preferences");
    const unsubscribe = onSnapshot(
      docRef,
      (snapshot) => {
        if (ownerRef.current !== uid) return;
        if (!pendingSaves.current.get(uid)) {
          const clean = withDeviceSettings(uid, snapshot.data() as Partial<LuminaSettings> ?? DEFAULT_SETTINGS);
          replaceSettings(clean);
          localCache.set(uid, "focusSettings", clean);
        }
        setLoading(false);
        setRefreshing(false);
      },
      (err) => {
        console.warn("[Settings] Firestore sync fallback to cache:", err);
        setLoading(false);
        setRefreshing(false);
      }
    );

    return () => unsubscribe();
  }, [uid, replaceSettings]);

  const persist = React.useCallback(async (nextSettings: LuminaSettings): Promise<boolean> => {
    // Motion and desktop behavior are per-device settings. Persist them before
    // any cloud round-trip so the chosen animation preference is available on
    // the next Tauri launch, including offline launches.
    const previous = settingsRef.current;
    const patch = accountSettingsPatch(previous, nextSettings, deleteField);
    const changedDevice = deviceSettingKeys.some(key => previous[key] !== nextSettings[key]);
    if (!changedDevice && !Object.keys(patch).length) return true;
    replaceSettings(nextSettings);
    pendingSaves.current.set(uid, (pendingSaves.current.get(uid) ?? 0) + 1);
    const work = async (): Promise<boolean> => {
      let saved = false;
      try {
        if (uid && Object.keys(patch).length) {
          const docRef = doc(db, "users", uid, "userSettings", "preferences");
          await setDoc(docRef, patch, { merge: true });
        }
        if (changedDevice) await saveDeviceSettings(uid, nextSettings);
        saved = true;
      } catch (err) {
        console.error("[Settings] Failed to save settings", err);
        toast.error("Could not save the settings change to workspace storage. Please try again.");
      } finally {
        const remaining = (pendingSaves.current.get(uid) ?? 1) - 1;
        if (remaining > 0) pendingSaves.current.set(uid, remaining);
        else {
          pendingSaves.current.delete(uid);
          // Reconcile with the committed IndexedDB document after the last edit.
          // A snapshot from an earlier optimistic update must not reset later edits.
          if (uid && ownerRef.current === uid) {
            try {
              const snapshot = await getDocFromCache(doc(db, "users", uid, "userSettings", "preferences"));
              if (ownerRef.current === uid && !pendingSaves.current.get(uid)) {
                const clean = withDeviceSettings(uid, snapshot.data() as Partial<LuminaSettings> ?? DEFAULT_SETTINGS);
                replaceSettings(clean);
                localCache.set(uid, "focusSettings", clean);
              }
            } catch { /* Keep the visible values if the database cannot be read. */ }
          } else if (!uid && !saved && ownerRef.current === uid) replaceSettings(previous);
        }
      }
      return saved;
    };
    const result = saveQueue.current.then(work, work);
    saveQueue.current = result;
    return result;
  }, [replaceSettings, uid]);

  const mirrorUnifiedFields = React.useCallback((partial: Partial<LuminaSettings>): Partial<LuminaSettings> => {
    const nextPatch: Partial<LuminaSettings> = { ...partial };
    if (partial.dayStartTime !== undefined && partial.sleepBlockEnd === undefined) {
      nextPatch.sleepBlockEnd = partial.dayStartTime;
    } else if (partial.sleepBlockEnd !== undefined && partial.dayStartTime === undefined) {
      nextPatch.dayStartTime = partial.sleepBlockEnd;
    }
    if (partial.dayEndTime !== undefined && partial.sleepBlockStart === undefined) {
      nextPatch.sleepBlockStart = partial.dayEndTime;
    } else if (partial.sleepBlockStart !== undefined && partial.dayEndTime === undefined) {
      nextPatch.dayEndTime = partial.sleepBlockStart;
    }
    if (partial.notificationsEnabled !== undefined) {
      nextPatch.alertSystemNotification = partial.notificationsEnabled;
    } else if (partial.alertSystemNotification !== undefined) {
      nextPatch.notificationsEnabled = partial.alertSystemNotification;
    }
    return nextPatch;
  }, []);

  const undoLastChange = React.useCallback(async () => {
    const last = undoStackRef.current.pop();
    if (!last) {
      toast.info("Nothing to undo");
      return;
    }
    const next = sanitizeSettings({ ...settingsRef.current, ...last.prev });
    if (!(await persist(next))) {
      if (ownerRef.current === uid) undoStackRef.current.push(last);
      return;
    }
    if (ownerRef.current !== uid) return;
    toast.success(`Reverted ${last.label}`);
  }, [persist, uid]);

  const updateSetting = React.useCallback(async <K extends keyof LuminaSettings>(
    key: K,
    value: LuminaSettings[K]
  ) => {
    const prevValue = settingsRef.current[key];
    const next = sanitizeSettings({ ...settingsRef.current, ...mirrorUnifiedFields({ [key]: value }) });
    if (!(await persist(next))) return;
    if (ownerRef.current !== uid) return;
    undoStackRef.current.push({ prev: mirrorUnifiedFields({ [key]: prevValue }), label: key });

    toast.success("Setting updated", {
      action: {
        label: "Undo",
        onClick: () => {
          void undoLastChange();
        },
      },
      duration: 3500,
    });
  }, [mirrorUnifiedFields, persist, uid, undoLastChange]);

  const updateSettings = React.useCallback(async (partial: Partial<LuminaSettings>) => {
    const prevSubset: Record<string, unknown> = {};
    for (const k of Object.keys(partial) as (keyof LuminaSettings)[]) {
      prevSubset[k as string] = settingsRef.current[k];
    }
    const next = sanitizeSettings({ ...settingsRef.current, ...mirrorUnifiedFields(partial) });
    if (await persist(next) && ownerRef.current === uid) {
      undoStackRef.current.push({ prev: mirrorUnifiedFields(prevSubset as Partial<LuminaSettings>), label: Object.keys(partial).join(", ") });
    }
  }, [mirrorUnifiedFields, persist, uid]);

  const resetSetting = React.useCallback(async (key: keyof LuminaSettings) => {
    const def = SETTINGS_REGISTRY.find((d) => d.id === key);
    if (def) {
      await updateSetting(key, def.defaultValue);
    }
  }, [updateSetting]);

  const resetCategory = React.useCallback(async (category: SettingsCategory) => {
    const defs = SETTINGS_REGISTRY.filter((d) => d.category === category);
    const updates: Record<string, unknown> = {};
    for (const d of defs) {
      updates[d.id] = d.defaultValue;
    }
    if (category === 'controlsIntegrations') updates.keyboardBindings = DEFAULT_SETTINGS.keyboardBindings;
    if (category === 'focusSound') updates.alertCategoryPolicies = {};
    await updateSettings(updates as Partial<LuminaSettings>);
    toast.success(`Reset ${CATEGORY_METADATA[category].label} to defaults`);
  }, [updateSettings]);

  const resetAllSettings = React.useCallback(async () => {
    const previous = settingsRef.current;
    if (!(await persist(DEFAULT_SETTINGS))) return;
    if (ownerRef.current !== uid) return;
    undoStackRef.current.push({ prev: previous, label: "all settings" });
    toast.success("All settings reset to defaults");
  }, [persist, uid]);

  const exportSettings = React.useCallback((): string => {
    return JSON.stringify(settingsRef.current, null, 2);
  }, []);

  const importSettings = React.useCallback(async (
    jsonStr: string
  ): Promise<{ success: boolean; message: string }> => {
    try {
      const parsed = safeJsonParse<Record<string, unknown> | null>(jsonStr, { fallback: null, scope: 'settings.import' });
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return { success: false, message: "Invalid JSON format." };
      }
      const cleaned = sanitizeSettings(parsed as Partial<LuminaSettings>);
      if (!(await persist(cleaned))) return { success: false, message: "Settings could not be saved." };
      return { success: true, message: "Settings imported successfully." };
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Failed to parse JSON.";
      return { success: false, message };
    }
  }, [persist]);

  const actionsValue = React.useMemo<SettingsActionsValue>(() => ({
    updateSetting,
    updateSettings,
    resetSetting,
    resetCategory,
    resetAllSettings,
    undoLastChange,
    exportSettings,
    importSettings,
  }), [
    updateSetting,
    updateSettings,
    resetSetting,
    resetCategory,
    resetAllSettings,
    undoLastChange,
    exportSettings,
    importSettings,
  ]);

  const contextValue = React.useMemo<SettingsContextValue>(() => ({
    settings,
    resolvedTheme,
    systemTheme,
    loading,
    refreshing,
    ...actionsValue,
  }), [settings, resolvedTheme, systemTheme, loading, refreshing, actionsValue]);

  return (
    <SettingsActionsContext.Provider value={actionsValue}>
      <SettingsContext.Provider value={contextValue}>
        {children}
      </SettingsContext.Provider>
    </SettingsActionsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const ctx = React.useContext(SettingsContext);
  if (!ctx) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return ctx;
}

export function useSettingsActions(): SettingsActionsValue {
  const ctx = React.useContext(SettingsActionsContext);
  if (!ctx) {
    throw new Error("useSettingsActions must be used within a SettingsProvider");
  }
  return ctx;
}
