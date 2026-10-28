import { collection, getDocs, writeBatch, doc } from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { BACKUP_COLLECTIONS, chunks, validateBackup, type BackupCollection, type BackupItem } from './backupValidation';
import { saveTextFile } from '@/lib/platform/files';

export interface KarmyatraFullBackup {
  schemaVersion: 2;
  exportedAt: string;
  source: 'Karmyatra Ecosystem Plan 2';
  data: Partial<Record<BackupCollection, BackupItem[]>>;
}

export async function exportAllUserData(uid: string): Promise<boolean> {
  if (!uid) throw new Error('User not authenticated');
  const data: KarmyatraFullBackup['data'] = {};
  // Do not label an incomplete cache fallback as a full backup.
  for (const name of BACKUP_COLLECTIONS) {
    const snapshot = await getDocs(collection(db, 'users', uid, name));
    if (snapshot.metadata.fromCache) throw new Error('Connect to the internet to create a verified full backup.');
    data[name] = snapshot.docs.map(item => ({ ...item.data(), id: item.id }));
  }
  const payload: KarmyatraFullBackup = {
    schemaVersion: 2, exportedAt: new Date().toISOString(), source: 'Karmyatra Ecosystem Plan 2', data,
  };
  return saveTextFile(
    `karmyatra_full_backup_${Date.now()}.json`,
    JSON.stringify(payload, null, 2),
    { name: 'Karmyatra backup', extensions: ['json'] },
  );
}

export async function importUserData(uid: string, jsonString: string): Promise<{ success: boolean; message: string }> {
  if (!uid) throw new Error('User not authenticated');
  let parsed: unknown;
  try { parsed = JSON.parse(jsonString); }
  catch { throw new Error('Invalid JSON file'); }
  const data = validateBackup(parsed);
  let totalRestored = 0;
  try {
    for (const name of BACKUP_COLLECTIONS) {
      for (const group of chunks(data[name] ?? [])) {
        const batch = writeBatch(db);
        for (const { id, ...rest } of group) {
          batch.set(doc(db, 'users', uid, name, id), rest, { merge: true });
        }
        await batch.commit();
        totalRestored += group.length;
      }
    }
  } catch (error) {
    throw new Error(`Restore stopped after ${totalRestored} documents. Some data may already be restored. Keep the backup and retry; document IDs are preserved. ${error instanceof Error ? error.message : ''}`);
  }
  // Firestore listeners repopulate caches; never replace newer listener data with backup snapshots.
  return { success: true, message: `Successfully restored ${totalRestored} items. Reload to refresh settings and inactive tabs.` };
}
