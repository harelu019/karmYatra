import { validateBackup, type BackupCollection, type BackupItem } from './backupValidation';

type ValidatedData = Partial<Record<BackupCollection, BackupItem[]>>;

function parseAndValidate(jsonString: string): ValidatedData {
  let parsed: unknown;
  try { parsed = JSON.parse(jsonString); }
  catch { throw new Error('Invalid JSON file'); }
  return validateBackup(parsed);
}

function validateInWorker(jsonString: string): Promise<ValidatedData> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../workers/backupValidation.worker.ts', import.meta.url), { type: 'module' });
    } catch (error) {
      reject(error);
      return;
    }
    const finish = () => worker.terminate();
    worker.onmessage = (event: MessageEvent<{ ok: boolean; data?: ValidatedData; message?: string }>) => {
      finish();
      if (event.data?.ok && event.data.data) resolve(event.data.data);
      else reject(new Error(event.data?.message || 'This backup could not be validated.'));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish();
      reject(event.error ?? new Error(event.message || 'Backup validation stopped unexpectedly.'));
    };
    worker.onmessageerror = () => { finish(); reject(new Error('Backup validation returned unreadable data.')); };
    worker.postMessage({ jsonString });
  });
}

export async function validateBackupText(jsonString: string): Promise<ValidatedData> {
  if (typeof Worker === 'undefined') {
    if (jsonString.length > 1_000_000) throw new Error('This device cannot validate a large backup without blocking the app. Try a smaller file.');
    return parseAndValidate(jsonString);
  }
  try {
    return await validateInWorker(jsonString);
  } catch (error) {
    if (jsonString.length <= 1_000_000) return parseAndValidate(jsonString);
    throw error instanceof Error ? error : new Error('The backup could not be validated in the background.');
  }
}
