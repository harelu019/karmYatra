export type BackgroundActivityStatus = 'running' | 'queued' | 'completed' | 'failed';

export interface BackgroundActivityProgress {
  current: number;
  total: number;
  unit?: string;
}

export interface BackgroundActivity {
  id: string;
  title: string;
  detail?: string;
  workspaceKey?: string;
  status: BackgroundActivityStatus;
  progress?: BackgroundActivityProgress;
  error?: string;
  startedAt: number;
  updatedAt: number;
}

export interface BackgroundActivityInput {
  id?: string;
  title: string;
  detail?: string;
  workspaceKey?: string;
  status?: BackgroundActivityStatus;
  progress?: BackgroundActivityProgress;
}

export interface BackgroundActivityHandle {
  id: string;
  update: (patch: Partial<Pick<BackgroundActivity, 'title' | 'detail' | 'status' | 'progress'>>) => void;
  complete: (detail?: string) => void;
  fail: (error: string) => void;
  cancel: () => void;
}

const listeners = new Set<() => void>();
const records = new Map<string, BackgroundActivity>();
const recordTokens = new Map<string, number>();
let snapshot: BackgroundActivity[] = [];
let nextId = 0;
let revision = 0;

function publish(): void {
  snapshot = [...records.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  listeners.forEach((listener) => listener());
}

function updateRecord(id: string, patch: Partial<BackgroundActivity>): void {
  const current = records.get(id);
  if (!current) return;
  records.set(id, { ...current, ...patch, updatedAt: Date.now() });
  publish();
}

export function startBackgroundActivity(input: BackgroundActivityInput): BackgroundActivityHandle {
  const id = input.id ?? `activity-${Date.now()}-${++nextId}`;
  const currentRevision = ++revision;
  const now = Date.now();
  records.set(id, {
    id,
    title: input.title,
    detail: input.detail,
    workspaceKey: input.workspaceKey,
    status: input.status ?? 'running',
    progress: input.progress,
    startedAt: now,
    updatedAt: now,
  });
  recordTokens.set(id, currentRevision);
  publish();

  const isCurrent = () => recordTokens.get(id) === currentRevision && records.has(id);
  const update = (patch: Partial<Pick<BackgroundActivity, 'title' | 'detail' | 'status' | 'progress'>>) => {
    if (isCurrent()) updateRecord(id, patch);
  };
  const removeLater = (delay: number) => {
    const expectedUpdatedAt = records.get(id)?.updatedAt;
    setTimeout(() => {
      const current = records.get(id);
      if (recordTokens.get(id) === currentRevision && current && current.updatedAt === expectedUpdatedAt && current.status === 'completed') {
        records.delete(id);
        recordTokens.delete(id);
        publish();
      }
    }, delay);
  };

  return {
    id,
    update,
    complete: (detail) => {
      if (!isCurrent()) return;
      updateRecord(id, { status: 'completed', detail: detail ?? records.get(id)?.detail, error: undefined });
      removeLater(8_000);
    },
    fail: (error) => {
      if (!isCurrent()) return;
      updateRecord(id, { status: 'failed', error });
    },
    cancel: () => {
      if (!isCurrent()) return;
      records.delete(id);
      recordTokens.delete(id);
      publish();
    },
  };
}

export function getBackgroundActivities(): BackgroundActivity[] {
  return snapshot;
}

export function subscribeBackgroundActivities(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dismissBackgroundActivity(id: string): void {
  if (!records.delete(id)) return;
  recordTokens.delete(id);
  publish();
}
