import { collection, getFullCollectionForBackup, writeBatch, doc } from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { BACKUP_COLLECTIONS, chunks, type BackupCollection, type BackupItem } from './backupValidation';
import { validateBackupText } from './backupValidationClient';
import { saveTextFile } from '@/lib/platform/files';
import { DAY_CHALLENGES_COLLECTION } from './dayChallenges';
import { listOfflineIntents } from '@/lib/offlineIntentQueue';
import { projectOfflineIntents } from './offlineIntentProjection';
import { projectCheckInNotes } from './checkInNotesProjection';
import { readAccountOutbox } from '@/lib/storage/localDatabase';
import { restoreBackupValue, serializeBackupValue } from './backupValues';
import { sessionTimestampIso } from './sessionTime';

export interface KarmyatraFullBackup {
  schemaVersion: 3;
  exportedAt: string;
  source: 'Karmyatra Ecosystem Plan 2';
  verification?: 'server-verified' | 'cached-offline';
  data: Partial<Record<BackupCollection, BackupItem[]>>;
}

export async function exportAllUserData(uid: string): Promise<{ saved: boolean; cachedOffline: boolean }> {
  if (!uid) throw new Error('User not authenticated');
  const data: KarmyatraFullBackup['data'] = {};
  let cachedOffline = (await readAccountOutbox(uid)).length > 0;
  for (const name of BACKUP_COLLECTIONS) {
    const snapshot = await getFullCollectionForBackup(collection(db, 'users', uid, name)).catch((failure: unknown) => {
      if (name === DAY_CHALLENGES_COLLECTION && failure && typeof failure === 'object' && 'code' in failure && failure.code === 'permission-denied') {
        throw new Error('The account could not read Challenges. A full backup cannot be verified until this workspace has access to its challenges.');
      }
      throw failure;
    });
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) cachedOffline = true;
    data[name] = snapshot.docs.map(item => ({ ...item.data(), id: item.id })).filter(item => name !== 'calendarEvents' || (item as BackupItem).source !== 'google');
  }
  // Export the same locally visible values the workspace displays, including
  // commands durably staged for server confirmation.
  const intents = await listOfflineIntents(uid);
  if (intents.length) {
    cachedOffline = true;
    data.promises = projectOfflineIntents(data.promises ?? [], intents, 'promise');
    data[DAY_CHALLENGES_COLLECTION] = projectOfflineIntents(data[DAY_CHALLENGES_COLLECTION] ?? [], intents, 'challenge');
    const reflections = (data.reflections ?? []).map(item => ({
      ...item, date: typeof item.date === 'string' ? item.date : item.id,
      good: typeof item.good === 'string' ? item.good : '',
      wrong: typeof item.wrong === 'string' ? item.wrong : '',
      improve: typeof item.improve === 'string' ? item.improve : '',
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
    }));
    data.reflections = projectCheckInNotes(reflections, intents).map(item => ({ ...item, id: item.id || item.date }));
  }
  const payload: KarmyatraFullBackup = {
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    source: 'Karmyatra Ecosystem Plan 2',
    verification: cachedOffline ? 'cached-offline' : 'server-verified',
    data: serializeBackupValue(data) as KarmyatraFullBackup['data'],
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

function normalizeRestoredSessionDates(data: Partial<Record<BackupCollection, BackupItem[]>>) {
  const dateFields: Partial<Record<'focusSessions' | 'chillSessions', string[]>> = {
    focusSessions: ['startedAt', 'endedAt', 'createdAt', 'updatedAt'],
    chillSessions: ['startedAt', 'endedAt'],
  };
  for (const collectionName of ['focusSessions', 'chillSessions'] as const) {
    const fields = dateFields[collectionName]!;
    const items = data[collectionName];
    if (!items) continue;
    data[collectionName] = items.map(item => {
      const restored = { ...item };
      for (const field of fields) {
        if (!(field in restored)) continue;
        const normalized = sessionTimestampIso(restored[field]);
        if (normalized !== null) restored[field] = normalized;
      }
      return restored;
    });
  }
  return data;
}

export async function importUserData(
  uid: string,
  jsonString: string,
  onProgress?: (progress: BackupRestoreProgress) => void,
): Promise<{ success: boolean; message: string }> {
  if (!uid) throw new Error('User not authenticated');
  onProgress?.({ stage: 'validating', current: 0, total: 0 });
  const restoredData = restoreBackupValue(await validateBackupText(jsonString)) as Partial<Record<BackupCollection, BackupItem[]>>;
  const data = normalizeRestoredSessionDates(restoredData);
  const totalItems = BACKUP_COLLECTIONS.reduce((total, name) => total + (data[name]?.length ?? 0), 0);
  let totalRestored = 0;
  try {
    for (const name of BACKUP_COLLECTIONS) {
      const items = data[name] ?? [];
      if (items.length) onProgress?.({ stage: 'restoring', current: totalRestored, total: totalItems, collection: name });
      for (const group of chunks(items)) {
        const batch = writeBatch(db);
        for (const { id, ...rest } of group) {
          batch.set(doc(db, 'users', uid, name, id), rest);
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
