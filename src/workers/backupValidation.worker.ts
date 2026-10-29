import { validateBackup, type BackupCollection, type BackupItem } from '../utils/backupValidation';

type WorkerRequest = { jsonString: string };
type ValidatedData = Partial<Record<BackupCollection, BackupItem[]>>;
type WorkerResponse = { ok: true; data: ValidatedData } | { ok: false; message: string };
const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

workerScope.onmessage = (event) => {
  try {
    const parsed: unknown = JSON.parse(event.data.jsonString);
    workerScope.postMessage({ ok: true, data: validateBackup(parsed) });
  } catch (error) {
    workerScope.postMessage({ ok: false, message: error instanceof Error ? error.message : 'This backup could not be validated.' });
  }
};
