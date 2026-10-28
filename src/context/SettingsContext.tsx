import * as React from "react";
import { doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { localCache } from "@/lib/localCache";
import {
  DEFAULT_SETTINGS,
  SETTINGS_REGISTRY,
  sanitizeSettings,
} from "@/lib/settingsRegistry";
import { LuminaSettings, SettingsCategory } from "@/types/settings";
import { toast } from "sonner";
import { useTheme } from "next-themes";

interface SettingsContextValue {
  settings: LuminaSettings;
  loading: boolean;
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

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const { setTheme } = useTheme();

  // Load from cache first
  const [settings, setSettings] = React.useState<LuminaSettings>(() => {
    if (!uid) return DEFAULT_SETTINGS;
    const cached = localCache.get<Partial<LuminaSettings>>(uid, "focusSettings");
    return sanitizeSettings(cached);
  });
  const [loading, setLoading] = React.useState(true);

  // Undo history stack
  const undoStackRef = React.useRef<{ prev: Partial<LuminaSettings>; label: string }[]>([]);

  // Reflect settings onto DOM / next-themes
  React.useEffect(() => {
    // Theme sync
    if (settings.theme) {
      setTheme(settings.theme);
    }
    // Reduced motion
    if (settings.reduceMotion) {
      document.documentElement.classList.add("reduce-motion");
    } else {
      document.documentElement.classList.remove("reduce-motion");
    }
    // Compact layout density
    if (settings.compactDensity) {
      document.documentElement.classList.add("compact-density");
    } else {
      document.documentElement.classList.remove("compact-density");
    }
  }, [settings.theme, settings.reduceMotion, settings.compactDensity, setTheme]);

  // Sync across tabs via BroadcastChannel or storage event
  React.useEffect(() => {
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(SETTINGS_BROADCAST_CHANNEL);
      bc.onmessage = (event) => {
        if (event.data && event.data.uid === uid && event.data.settings) {
          setSettings(sanitizeSettings(event.data.settings));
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
            setSettings(sanitizeSettings(envelope.data));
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
  React.useEffect(() => {
    if (!uid) {
      setSettings(DEFAULT_SETTINGS);
      setLoading(false);
      return;
    }

    const docRef = doc(db, "users", uid, "userSettings", "preferences");
    const unsubscribe = onSnapshot(
      docRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          const clean = sanitizeSettings(data as Partial<LuminaSettings>);
          setSettings(clean);
          localCache.set(uid, "focusSettings", clean);
        } else {
          // If doc does not exist yet, seed it with defaults
          setDoc(docRef, DEFAULT_SETTINGS, { merge: true }).catch(() => {});
          localCache.set(uid, "focusSettings", DEFAULT_SETTINGS);
          setSettings(DEFAULT_SETTINGS);
        }
        setLoading(false);
      },
      (err) => {
        console.warn("[Settings] Firestore sync fallback to cache:", err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const persist = async (nextSettings: LuminaSettings) => {
    setSettings(nextSettings);
    if (uid) {
      localCache.set(uid, "focusSettings", nextSettings);
      try {
        const docRef = doc(db, "users", uid, "userSettings", "preferences");
        await setDoc(docRef, nextSettings, { merge: true });
      } catch (err) {
        console.error("[Settings] Failed to save settings to Firestore", err);
      }
      try {
        const bc = new BroadcastChannel(SETTINGS_BROADCAST_CHANNEL);
        bc.postMessage({ uid, settings: nextSettings });
        bc.close();
      } catch {
        // ignore
      }
    }
  };

  const updateSetting = async <K extends keyof LuminaSettings>(
    key: K,
    value: LuminaSettings[K]
  ) => {
    const prevValue = settings[key];
    undoStackRef.current.push({
      prev: { [key]: prevValue },
      label: key,
    });
    const next = { ...settings, [key]: value };
    await persist(next);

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
    undoStackRef.current.push({
      prev: prevSubset,
      label: Object.keys(partial).join(", "),
    });
    const next = sanitizeSettings({ ...settings, ...partial });
    await persist(next);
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
    await updateSettings(updates);
    toast.success(`Reset ${category} to defaults`);
  };

  const resetAllSettings = async () => {
    undoStackRef.current.push({ prev: settings, label: "all settings" });
    await persist(DEFAULT_SETTINGS);
    toast.success("All settings reset to defaults");
  };

  const undoLastChange = async () => {
    const last = undoStackRef.current.pop();
    if (!last) {
      toast.info("Nothing to undo");
      return;
    }
    const next = sanitizeSettings({ ...settings, ...last.prev });
    await persist(next);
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
      await persist(cleaned);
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
