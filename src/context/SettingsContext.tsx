import { themeFamily } from '@/lib/themes';
import { isNeumorphismEnabled } from '@/lib/appearancePolicy';
import { restoreMotionPreference } from '@/utils/motionPreference';
import { applyMotionPreference } from "@/lib/motionPolicy";
import * as React from "react";
import { doc, getDoc, onSnapshot, setDoc } from "@/lib/dataStore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { localCache } from "@/lib/localCache";
import {
  DEFAULT_SETTINGS,
  SETTINGS_REGISTRY,
  sanitizeSettings,
} from "@/lib/settingsRegistry";
import { LuminaSettings, SettingsCategory } from "@/types/settings";
import { toast } from "@/lib/toast";
import { useTheme } from "next-themes";

interface SettingsContextValue {
  settings: LuminaSettings;
  /** True only while no usable settings value exists. Defaults/cache are usable immediately. */
  loading: boolean;
  /** True while account settings still need server reconciliation. */
  refreshing: boolean;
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

const SettingsContext = React.createContext<SettingsContextValue | null>(null);

const SETTINGS_BROADCAST_CHANNEL = "lumina_settings_sync";
const DEVICE_SETTINGS_KEY = "karmyatra:device-settings:v1";
const PERFORMANCE_MODE_KEY = "karmyatra:performance-mode:v1";
const PRELOAD_COMMON_SCREENS_KEY = "karmyatra:preload-common-screens:v1";
type DeviceSettings = Pick<LuminaSettings,
  "reduceMotion" | "performanceMode" | "colorfulBackgroundMode" | "transparentSurfaces" | "neumorphism" | "preloadCommonScreens" | "showSystemTray" | "closeToTray" | "globalQuickCaptureShortcut" | "backupReminderEnabled"
>;

function readDeviceSettings(uid: string): Partial<DeviceSettings> {
  const result: Partial<DeviceSettings> = {};
  let parsed: Record<string, unknown> = {};
  try {
    const raw = localStorage.getItem(`${DEVICE_SETTINGS_KEY}:${uid || "device"}`);
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (value && typeof value === "object" && !Array.isArray(value)) parsed = value as Record<string, unknown>;
  } catch { /* Continue reading independent per-device preferences below. */ }
  for (const key of ["reduceMotion", "transparentSurfaces", "neumorphism", "showSystemTray", "closeToTray", "globalQuickCaptureShortcut", "backupReminderEnabled"] as const) {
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
  try { const restored = restoreMotionPreference(localStorage, uid); if (restored !== undefined) result.reduceMotion = restored; } catch { result.reduceMotion = false; }
  return result;
}

function saveDeviceSettings(uid: string, settings: LuminaSettings): void {
  const values: DeviceSettings = {
    reduceMotion: settings.reduceMotion,
    performanceMode: settings.performanceMode,
    colorfulBackgroundMode: settings.colorfulBackgroundMode,
    transparentSurfaces: settings.transparentSurfaces,
    neumorphism: settings.neumorphism,
    preloadCommonScreens: settings.preloadCommonScreens,
    showSystemTray: settings.showSystemTray,
    closeToTray: settings.closeToTray,
    globalQuickCaptureShortcut: settings.globalQuickCaptureShortcut,
    backupReminderEnabled: settings.backupReminderEnabled,
  };
  try { localStorage.setItem(`${DEVICE_SETTINGS_KEY}:${uid || "device"}`, JSON.stringify(values)); }
  catch { /* IndexedDB / cloud preferences remain available when Web Storage is unavailable. */ }
  try { localStorage.setItem(PERFORMANCE_MODE_KEY, String(settings.performanceMode)); }
  catch { /* The default remains low resource mode when local storage is unavailable. */ }
  try { localStorage.setItem(PRELOAD_COMMON_SCREENS_KEY, String(settings.preloadCommonScreens)); }
  catch { /* Preloading remains disabled if the local preference cannot be saved. */ }
}

function withDeviceSettings(uid: string, settings: Partial<LuminaSettings>): LuminaSettings {
  return sanitizeSettings({ ...settings, ...readDeviceSettings(uid) });
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const { setTheme, resolvedTheme } = useTheme();

  // Load from cache first
  const [settings, setSettings] = React.useState<LuminaSettings>(() => {
    const cached = uid ? localCache.get<Partial<LuminaSettings>>(uid, "focusSettings") : null;
    return withDeviceSettings(uid, cached ?? DEFAULT_SETTINGS);
  });
  const [loading, setLoading] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(Boolean(uid));

  // Undo history stack
  const undoStackRef = React.useRef<{ prev: Partial<LuminaSettings>; label: string }[]>([]);

  React.useLayoutEffect(() => {
    document.documentElement.dataset.feedbackSound = settings.soundEnabled && settings.soundVolume > 0 ? 'on' : 'off';
  }, [settings.soundEnabled, settings.soundVolume]);

  React.useLayoutEffect(() => {
    document.documentElement.classList.toggle("neu-enabled", isNeumorphismEnabled(settings));
    return () => document.documentElement.classList.remove("neu-enabled");
  }, [settings.neumorphism, settings.performanceMode]);

  React.useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-translucent-popups', settings.transparentSurfaces);
    return () => root.removeAttribute('data-translucent-popups');
  }, [settings.transparentSurfaces]);

  // Palette identity is separate from the light/dark utility family class.
  React.useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme || "light";
    document.documentElement.style.colorScheme = themeFamily(resolvedTheme);
  }, [resolvedTheme]);

  // Reflect settings onto DOM / next-themes
  React.useEffect(() => {
    // Theme sync
    if (settings.theme) {
      setTheme(settings.theme);
    }
    // Compact layout density
    if (settings.compactDensity) {
      document.documentElement.classList.add("compact-density");
    } else {
      document.documentElement.classList.remove("compact-density");
    }
  }, [settings.theme, settings.reduceMotion, settings.compactDensity, setTheme]);

  React.useLayoutEffect(() => {
    const removeMotionPreference = applyMotionPreference(settings.reduceMotion, settings.performanceMode);
    return removeMotionPreference;
  }, [settings.reduceMotion, settings.performanceMode]);

  // Sync across tabs via BroadcastChannel or storage event
  React.useEffect(() => {
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(SETTINGS_BROADCAST_CHANNEL);
      bc.onmessage = (event) => {
        if (event.data && event.data.uid === uid && event.data.settings) {
          setSettings(withDeviceSettings(uid, event.data.settings));
        }
      };
    } catch {
      // BroadcastChannel unsupported fallback
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === `lumina:${uid}:focusSettings` && e.newValue) {
        try {
          const envelope = JSON.parse(e.newValue);
          if (envelope?.data) {
            setSettings(withDeviceSettings(uid, envelope.data));
          }
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      bc?.close();
      window.removeEventListener("storage", onStorage);
    };
  }, [uid]);

  // Firestore sync
  React.useLayoutEffect(() => {
    if (!uid) {
      setSettings(withDeviceSettings(uid, DEFAULT_SETTINGS));
      setLoading(false);
      setRefreshing(false);
      return;
    }

    // Auth can resolve after the app shell mounts (notably in the Tauri
    // WebView). Hydrate this account's own cached settings immediately instead
    // of briefly reusing defaults or the previous workspace's preferences.
    const cached = localCache.get<Partial<LuminaSettings>>(uid, "focusSettings");
    setSettings(withDeviceSettings(uid, cached ?? DEFAULT_SETTINGS));
    setLoading(false);
    setRefreshing(true);

    const docRef = doc(db, "users", uid, "userSettings", "preferences");
    const unsubscribe = onSnapshot(
      docRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          const clean = withDeviceSettings(uid, data as Partial<LuminaSettings>);
          setSettings(clean);
          localCache.set(uid, "focusSettings", clean);
          setLoading(false);
          if (!snapshot.metadata.fromCache) setRefreshing(false);
        } else {
          // An empty local Firestore cache is not proof that the remote account
          // has no settings. Never seed defaults until the server confirms the
          // document is absent, or it can overwrite a returning account's data.
          const cachedSettings = localCache.get<Partial<LuminaSettings>>(uid, "focusSettings");
          const initial = withDeviceSettings(uid, cachedSettings ?? DEFAULT_SETTINGS);
          setSettings(initial);
          if (!snapshot.metadata.fromCache) {
            setDoc(docRef, initial, { merge: true }).catch(() => {});
            localCache.set(uid, "focusSettings", initial);
          }
          setLoading(false);
          if (!snapshot.metadata.fromCache) setRefreshing(false);
        }
      },
      (err) => {
        console.warn("[Settings] Firestore sync fallback to cache:", err);
        setLoading(false);
        setRefreshing(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const persist = async (nextSettings: LuminaSettings): Promise<boolean> => {
    // Motion and desktop behavior are per-device settings. Persist them before
    // any cloud round-trip so the chosen animation preference is available on
    // the next Tauri launch, including offline launches.
    saveDeviceSettings(uid, nextSettings);
    if (uid) localCache.set(uid, "focusSettings", nextSettings);
    setSettings(nextSettings);
    if (uid) {
      try {
        const docRef = doc(db, "users", uid, "userSettings", "preferences");
        await setDoc(docRef, nextSettings, { merge: true });
      } catch (err) {
        console.error("[Settings] Failed to save settings", err);
        toast.error("Settings are saved on this device, but account sync could not be confirmed.");
      }
      try {
        const bc = new BroadcastChannel(SETTINGS_BROADCAST_CHANNEL);
        bc.postMessage({ uid, settings: nextSettings });
        bc.close();
      } catch {
        // ignore
      }
    }
    return true;
  };

  const updateSetting = async <K extends keyof LuminaSettings>(
    key: K,
    value: LuminaSettings[K]
  ) => {
    const prevValue = settings[key];
    const next = sanitizeSettings({ ...settings, [key]: value });
    if (!(await persist(next))) return;
    undoStackRef.current.push({ prev: { [key]: prevValue }, label: key });

    toast.success("Setting updated", {
      action: {
        label: "Undo",
        onClick: () => {
          undoLastChange();
        },
      },
      duration: 3500,
    });
  };

  const updateSettings = async (partial: Partial<LuminaSettings>) => {
    const prevSubset: Partial<LuminaSettings> = {};
    for (const k of Object.keys(partial) as (keyof LuminaSettings)[]) {
      (prevSubset as any)[k] = settings[k];
    }
    const next = sanitizeSettings({ ...settings, ...partial });
    if (await persist(next)) {
      undoStackRef.current.push({ prev: prevSubset, label: Object.keys(partial).join(", ") });
    }
  };

  const resetSetting = async (key: keyof LuminaSettings) => {
    const def = SETTINGS_REGISTRY.find((d) => d.id === key);
    if (def) {
      await updateSetting(key, def.defaultValue);
    }
  };

  const resetCategory = async (category: SettingsCategory) => {
    const defs = SETTINGS_REGISTRY.filter((d) => d.category === category);
    const updates: Partial<LuminaSettings> = {};
    for (const d of defs) {
      (updates as any)[d.id] = d.defaultValue;
    }
    if (category === 'keyboard') updates.keyboardBindings = DEFAULT_SETTINGS.keyboardBindings;
    if (category === 'notificationsSound') updates.alertCategoryPolicies = {};
    await updateSettings(updates);
    toast.success(`Reset ${category} to defaults`);
  };

  const resetAllSettings = async () => {
    if (!(await persist(DEFAULT_SETTINGS))) return;
    undoStackRef.current.push({ prev: settings, label: "all settings" });
    toast.success("All settings reset to defaults");
  };

  const undoLastChange = async () => {
    const last = undoStackRef.current.pop();
    if (!last) {
      toast.info("Nothing to undo");
      return;
    }
    const next = sanitizeSettings({ ...settings, ...last.prev });
    if (!(await persist(next))) {
      undoStackRef.current.push(last);
      return;
    }
    toast.success(`Reverted ${last.label}`);
  };

  const exportSettings = (): string => {
    return JSON.stringify(settings, null, 2);
  };

  const importSettings = async (
    jsonStr: string
  ): Promise<{ success: boolean; message: string }> => {
    try {
      const parsed = JSON.parse(jsonStr);
      if (typeof parsed !== "object" || parsed === null) {
        return { success: false, message: "Invalid JSON format." };
      }
      const cleaned = sanitizeSettings(parsed);
      if (!(await persist(cleaned))) return { success: false, message: "Settings could not be saved." };
      return { success: true, message: "Settings imported successfully." };
    } catch (e: any) {
      return { success: false, message: e.message || "Failed to parse JSON." };
    }
  };

  return (
    <SettingsContext.Provider
      value={{
        settings,
        loading,
        refreshing,
        updateSetting,
        updateSettings,
        resetSetting,
        resetCategory,
        resetAllSettings,
        undoLastChange,
        exportSettings,
        importSettings,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = React.useContext(SettingsContext);
  if (!ctx) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return ctx;
}
