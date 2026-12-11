import { parseIcsCalendar } from '../utils/icsImport';

type WorkerRequest = { text: string; fileName: string };
type WorkerResponse = { ok: true; result: ReturnType<typeof parseIcsCalendar> } | { ok: false; message: string };
const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

workerScope.onmessage = (event) => {
  try {
    workerScope.postMessage({ ok: true, result: parseIcsCalendar(event.data.text, event.data.fileName) });
  } catch (error) {
    workerScope.postMessage({ ok: false, message: error instanceof Error ? error.message : 'The calendar file could not be parsed.' });
  }
};
