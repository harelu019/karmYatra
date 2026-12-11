import { parseIcsCalendar, type IcsImportResult } from './icsImport';

function parseInWorker(text: string, fileName: string): Promise<IcsImportResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../workers/icsImport.worker.ts', import.meta.url), { type: 'module' });
    } catch (error) {
      reject(error);
      return;
    }
    const finish = () => { worker.terminate(); };
    worker.onmessage = (event: MessageEvent<{ ok: boolean; result?: IcsImportResult; message?: string }>) => {
      finish();
      if (event.data?.ok && event.data.result) resolve(event.data.result);
      else reject(new Error(event.data?.message || 'The calendar file could not be parsed.'));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish();
      reject(event.error ?? new Error(event.message || 'The calendar parser stopped unexpectedly.'));
    };
    worker.onmessageerror = () => { finish(); reject(new Error('The calendar parser returned unreadable data.')); };
    worker.postMessage({ text, fileName });
  });
}

export async function parseIcsCalendarOffMainThread(text: string, fileName: string): Promise<IcsImportResult> {
  if (typeof Worker === 'undefined') {
    if (text.length > 300_000) throw new Error('This device cannot parse a large calendar file without blocking the app. Try a smaller export.');
    return parseIcsCalendar(text, fileName);
  }
  try {
    return await parseInWorker(text, fileName);
  } catch (error) {
    if (text.length <= 300_000) return parseIcsCalendar(text, fileName);
    throw error instanceof Error ? error : new Error('The calendar file could not be parsed in the background.');
  }
}
