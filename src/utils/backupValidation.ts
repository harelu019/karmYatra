import { validateCommitmentImages, type CommitmentImage } from './commitmentImages';
import { DAY_CHALLENGES_COLLECTION, readDayChallenge } from './dayChallenges';
export const BACKUP_COLLECTIONS = [
  'reflections', 'goals', 'promises', 'segmentTasks', 'categories', 'focusSessions', 'chillSessions',
  'dayRecords', 'taskTemplates', 'dailyHabits', 'habitTemplates', 'userSettings',
  'calendarEvents', 'analysisReports', 'analysisHistory', 'checkIns', 'weeklyReviews', DAY_CHALLENGES_COLLECTION,
] as const;
export type BackupCollection = typeof BACKUP_COLLECTIONS[number];
export type BackupItem = Record<string, unknown> & { id: string };

/** Validate every collection before the first write, including document path safety. */
export function validateBackup(parsed: unknown): Partial<Record<BackupCollection, BackupItem[]>> {
  if (!parsed || typeof parsed !== 'object' || !('schemaVersion' in parsed) ||
      ![1, 2, 3].includes(Number(parsed.schemaVersion))) throw new Error('Unrecognized backup schema version');
  const data = 'data' in parsed ? parsed.data : parsed;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid backup data');
  const validated: Partial<Record<BackupCollection, BackupItem[]>> = {};
  for (const name of BACKUP_COLLECTIONS) {
    if (!(name in data)) continue;
    const items = (data as Record<string, unknown>)[name];
    if (!Array.isArray(items)) throw new Error(`Invalid ${name} collection`);
    const ids = new Set<string>();
    validated[name] = items.map((item: unknown) => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !('id' in item) ||
          typeof item.id !== 'string' || !item.id || item.id.includes('/') ||
          item.id === '.' || item.id === '..' || new TextEncoder().encode(item.id).length > 1500 || ids.has(item.id)) {
        throw new Error(`Invalid or duplicate document ID in ${name}`);
      }
      if ((name === 'goals' || name === 'promises') && 'images' in item) validateCommitmentImages(item.images as CommitmentImage[]);
      if (name === DAY_CHALLENGES_COLLECTION && !readDayChallenge(item.id, item as Record<string, unknown>)) {
        throw new Error('Invalid challenge record');
      }
      ids.add(item.id);
      return item as BackupItem;
    }).filter(item => name !== 'calendarEvents' || item.source !== 'google').map(item => name === 'calendarEvents' && !item.source ? { ...item, source: 'manual' } : item);
  }
  if (!Object.keys(validated).length) throw new Error('Backup contains no recognized collections');
  return validated;
}

export function* chunks<T>(items: T[], size = 400): Generator<T[]> {
  if (!Number.isInteger(size) || size < 1) throw new Error('Invalid batch size');
  for (let index = 0; index < items.length; index += size) yield items.slice(index, index + size);
}
