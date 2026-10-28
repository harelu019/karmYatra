import { collection, getDocs, writeBatch, doc } from "firebase/firestore";
import { db } from "../lib/firebase";
import { localCache } from "../lib/localCache";

export interface KarmyatraFullBackup {
  schemaVersion: 2;
  exportedAt: string;
  source: "Karmyatra Ecosystem Plan 2";
  data: {
    reflections?: any[];
    goals?: any[];
    promises?: any[];
    segmentTasks?: any[];
    categories?: any[];
    focusSessions?: any[];
    dayRecords?: any[];
    taskTemplates?: any[];
  };
}

/**
 * Exports full Karmyatra user data to a downloadable JSON file.
 */
export async function exportAllUserData(uid: string): Promise<void> {
  if (!uid) throw new Error("User not authenticated");

  const collections = [
    "reflections",
    "goals",
    "promises",
    "segmentTasks",
    "categories",
    "focusSessions",
    "dayRecords",
    "taskTemplates",
  ] as const;

  const backupData: Record<string, any[]> = {};

  for (const colName of collections) {
    try {
      const colRef = collection(db, "users", uid, colName);
      const snapshot = await getDocs(colRef);
      backupData[colName] = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
    } catch (e) {
      console.warn(`[Backup] Failed to export collection ${colName}:`, e);
      // Fallback to local cache if Firestore is offline
      const cached = localCache.get<any[]>(uid, colName as any);
      if (cached) backupData[colName] = cached;
    }
  }

  const payload: KarmyatraFullBackup = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    source: "Karmyatra Ecosystem Plan 2",
    data: backupData,
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `lumina_full_backup_${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Validates and restores user data from a backup JSON string.
 */
export async function importUserData(
  uid: string,
  jsonString: string
): Promise<{ success: boolean; message: string }> {
  if (!uid) throw new Error("User not authenticated");

  let parsed: any;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error("Invalid JSON file");
  }

  if (!parsed || (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2)) {
    throw new Error("Unrecognized backup schema version");
  }

  const collections = [
    "reflections",
    "goals",
    "promises",
    "segmentTasks",
    "categories",
    "focusSessions",
    "dayRecords",
    "taskTemplates",
  ];

  let totalRestored = 0;
  const data = parsed.data || parsed;

  for (const colName of collections) {
    const items = data[colName];
    if (Array.isArray(items) && items.length > 0) {
      try {
        const batch = writeBatch(db);
        items.forEach((item) => {
          const docId = item.id || `restored_${Date.now()}_${Math.random()}`;
          const { id, ...rest } = item;
          const docRef = doc(db, "users", uid, colName, docId);
          batch.set(docRef, rest, { merge: true });
        });
        await batch.commit();
        localCache.set(uid, colName as any, items);
        totalRestored += items.length;
      } catch (e) {
        console.warn(`[Restore] Failed to restore ${colName}:`, e);
      }
    }
  }

  return {
    success: true,
    message: `Successfully restored ${totalRestored} items across collections.`,
  };
}
