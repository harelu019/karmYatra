import { safeJsonParse } from '@/lib/safeJson';

interface NoteDraft { value: string; revision: string; pending: boolean }
interface NoteStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
interface CoreWhySyncOptions {
  storage: () => NoteStorage;
  load: () => Promise<string | null>;
  persist: (value: string) => Promise<void>;
  onChange: (value: string, local: boolean) => void;
  onState: (state: 'idle' | 'saving' | 'saved') => void;
  onError: () => void;
}

// Share dispatch order across mounted editors for the same account. A slow old
// write must finish before a newer value is sent, including after navigation.
const accountWrites = new Map<string, Promise<void>>();
function enqueueAccountWrite(uid: string, persist: () => Promise<void>): Promise<void> {
  const previous = accountWrites.get(uid) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(persist);
  accountWrites.set(uid, next);
  void next.finally(() => { if (accountWrites.get(uid) === next) accountWrites.delete(uid); }).catch(() => {});
  return next;
}

/** Keep an unacknowledged local edit authoritative across navigation and reloads. */
export function createCoreWhySync(uid: string, options: CoreWhySyncOptions) {
  const key = `karmyatra:core-why:draft:v2:${uid || 'device'}`;
  const read = (): NoteDraft | null => {
    try {
      const raw = options.storage().getItem(key);
      if (raw) {
        const value = safeJsonParse<Partial<NoteDraft> | null>(raw, { fallback: null });
        if (value && typeof value.value === 'string' && typeof value.revision === 'string' && typeof value.pending === 'boolean') {
          return value as NoteDraft;
        }
      }
      const legacy = options.storage().getItem(`karmyatra:core-why:v1:${uid || 'device'}`);
      return legacy === null ? null : { value: legacy, revision: '', pending: false };
    } catch { return null; }
  };
  let draft = read() ?? { value: '', revision: '', pending: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  let active = false;
  let editSequence = 0;
  let lifecycle = 0;
  const writes = new Map<string, Promise<void>>();
  const store = (value: NoteDraft) => {
    try { options.storage().setItem(key, JSON.stringify(value)); } catch { /* The remote write still gets a chance to save. */ }
  };
  const state = (value: 'idle' | 'saving' | 'saved') => { if (active) options.onState(value); };
  const receive = () => {
    const saved = read();
    if (saved) draft = saved;
    if (active) options.onChange(draft.value, false);
  };
  const flush = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    if (!uid || !draft.pending) return Promise.resolve();
    const writing = draft;
    const existing = writes.get(writing.revision);
    if (existing) return existing;
    state('saving');
    const promise = enqueueAccountWrite(uid, () => options.persist(writing.value)).then(() => {
      const latest = read() ?? draft;
      if (latest.revision === writing.revision) store({ ...latest, pending: false });
      if (draft.revision === writing.revision) {
        draft = { ...draft, pending: false };
        state('saved');
        if (active) {
          clearTimeout(resetTimer);
          resetTimer = setTimeout(() => state('idle'), 1800);
        }
      }
    }, () => {
      if (draft.revision === writing.revision) state('idle');
      if (active) options.onError();
    }).finally(() => { writes.delete(writing.revision); });
    writes.set(writing.revision, promise);
    return promise;
  };
  return {
    get value() { return draft.value; },
    receive,
    async start() {
      active = true;
      const started = ++lifecycle;
      receive();
      const sequence = editSequence;
      const revision = draft.revision;
      const hadPending = draft.pending;
      if (hadPending) void flush();
      if (!uid) return;
      try {
        const remote = await options.load();
        const latest = read() ?? draft;
        // A delayed read may predate an edit even when its write already finished.
        if (!active || started !== lifecycle || hadPending || editSequence !== sequence || latest.pending || latest.revision !== revision || remote === null) return;
        draft = { value: remote, revision, pending: false };
        store(draft);
        options.onChange(remote, false);
      } catch { /* Keep the local copy when the remote read is unavailable. */ }
    },
    edit(value: string, immediate = false): Promise<void> {
      editSequence += 1;
      draft = { value, revision: `${Date.now()}:${Math.random()}:${editSequence}`, pending: Boolean(uid) };
      store(draft);
      clearTimeout(timer);
      clearTimeout(resetTimer);
      options.onChange(value, true);
      if (!uid) return Promise.resolve();
      state('saving');
      if (immediate) return flush();
      timer = setTimeout(() => { void flush(); }, 550);
      return Promise.resolve();
    },
    flush,
    stop() {
      active = false;
      lifecycle += 1;
      clearTimeout(resetTimer);
      // Invoke the exact old account's write before releasing its controller.
      void flush();
    },
  };
}
