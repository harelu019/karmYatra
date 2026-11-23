import { collection, getDocs, writeBatch, doc } from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { BACKUP_COLLECTIONS, chunks, type BackupCollection, type BackupItem } from './backupValidation';
import { validateBackupText } from './backupValidationClient';
import { saveTextFile } from '@/lib/platform/files';
import { DAY_CHALLENGES_COLLECTION } from './dayChallenges';

export interface KarmyatraFullBackup {
  schemaVersion: 2;
  exportedAt: string;
  source: 'Karmyatra Ecosystem Plan 2';
  verification?: 'server-verified' | 'cached-offline';
  data: Partial<Record<BackupCollection, BackupItem[]>>;
}

export async function exportAllUserData(uid: string): Promise<{ saved: boolean; cachedOffline: boolean }> {
  if (!uid) throw new Error('User not authenticated');
  const data: KarmyatraFullBackup['data'] = {};
  let cachedOffline = false;
  for (const name of BACKUP_COLLECTIONS) {
    const snapshot = await getDocs(collection(db, 'users', uid, name)).catch((failure: unknown) => {
      if (name === DAY_CHALLENGES_COLLECTION && failure && typeof failure === 'object' && 'code' in failure && failure.code === 'permission-denied') {
        throw new Error('The account could not read Challenges. A full backup cannot be verified until this workspace has access to its challenges.');
      }
      throw failure;
    });
    if (snapshot.metadata.fromCache) cachedOffline = true;
    data[name] = snapshot.docs.map(item => ({ ...item.data(), id: item.id })).filter(item => name !== 'calendarEvents' || (item as BackupItem).source !== 'google');
  }
  const payload: KarmyatraFullBackup = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    source: 'Karmyatra Ecosystem Plan 2',
    verification: cachedOffline ? 'cached-offline' : 'server-verified',
    data,
  };
  const saved = await saveTextFile(
    `karmyatra_full_backup_${Date.now()}.json`,
    JSON.stringify(payload, null, 2),
    { name: 'karmyatra. backup', extensions: ['json'] },
  );
  return { saved, cachedOffline };
}

export interface BackupRestoreProgress {
  stage: 'validating' | 'restoring';
  current: number;
  total: number;
  collection?: BackupCollection;
}

export async function importUserData(
  uid: string,
  jsonString: string,
  onProgress?: (progress: BackupRestoreProgress) => void,
): Promise<{ success: boolean; message: string }> {
  if (!uid) throw new Error('User not authenticated');
  onProgress?.({ stage: 'validating', current: 0, total: 0 });
  const data = await validateBackupText(jsonString);
  const totalItems = BACKUP_COLLECTIONS.reduce((total, name) => total + (data[name]?.length ?? 0), 0);
  let totalRestored = 0;
  try {
    for (const name of BACKUP_COLLECTIONS) {
      const items = data[name] ?? [];
      if (items.length) onProgress?.({ stage: 'restoring', current: totalRestored, total: totalItems, collection: name });
      for (const group of chunks(items)) {
        const batch = writeBatch(db);
        for (const { id, ...rest } of group) {
          batch.set(doc(db, 'users', uid, name, id), rest, { merge: true });
        }
        await batch.commit();
        totalRestored += group.length;
        onProgress?.({ stage: 'restoring', current: totalRestored, total: totalItems, collection: name });
      }
    }
  } catch (error) {
    throw new Error(`Restore stopped after ${totalRestored} documents. Some data may already be restored. Keep the backup and retry; document IDs are preserved. ${error instanceof Error ? error.message : ''}`);
  }
  // Firestore listeners repopulate caches; never replace newer listener data with backup snapshots.
  return { success: true, message: `Successfully restored ${totalRestored} items. Reload to refresh settings and inactive tabs.` };
}
