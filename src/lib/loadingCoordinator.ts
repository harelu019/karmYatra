export type StartupStepId = 'runtime' | 'identity' | 'storage' | 'data' | 'route' | 'interactive';
export type StartupStepState = 'pending' | 'running' | 'complete' | 'fallback';

export interface StartupStep {
  id: StartupStepId;
  label: string;
  state: StartupStepState;
  detail?: string;
}

export interface StartupProgress {
  runId: number;
  workspaceKey: string;
  status: 'loading' | 'ready';
  percent: number;
  startedAt: number;
  currentLabel: string;
  currentDetail?: string;
  steps: StartupStep[];
}

const STEP_WEIGHTS: Record<StartupStepId, number> = {
  runtime: 5,
  identity: 20,
  storage: 10,
  data: 30,
  route: 20,
  interactive: 15,
};

const STEP_LABELS: Record<StartupStepId, string> = {
  runtime: 'Starting karmyatra.',
  identity: 'Restoring your workspace',
  storage: 'Opening workspace storage',
  data: 'Loading saved workspace data',
  route: 'Preparing your screen',
  interactive: 'Opening your workspace',
};

const STEP_ORDER: StartupStepId[] = ['runtime', 'identity', 'storage', 'data', 'route', 'interactive'];
const subscribers = new Set<() => void>();
let runCounter = 0;
let runtimeInitialized = false;
let timeoutIds: ReturnType<typeof setTimeout>[] = [];

function makeStep(id: StartupStepId, state: StartupStepState = 'pending', detail?: string): StartupStep {
  return { id, label: STEP_LABELS[id], state, ...(detail ? { detail } : {}) };
}

function buildSnapshot(
  workspaceKey: string,
  runId: number,
  startedAt: number,
  status: StartupProgress['status'],
  steps: StartupStep[],
): StartupProgress {
  const completeWeight = steps.reduce((sum, step) =>
    step.state === 'complete' || step.state === 'fallback' ? sum + STEP_WEIGHTS[step.id] : sum, 0);
  const current = steps.find((step) => step.state === 'running') ?? steps.find((step) => step.state === 'pending');
  return {
    runId,
    workspaceKey,
    status,
    percent: status === 'ready' ? 100 : Math.min(99, Math.round(completeWeight)),
    startedAt,
    currentLabel: current?.label ?? (status === 'ready' ? 'Workspace ready' : 'Preparing your workspace'),
    currentDetail: current?.detail,
    steps,
  };
}

let snapshot = buildSnapshot('unknown', 0, Date.now(), 'loading', STEP_ORDER.map((id) => makeStep(id)));

function publish(next: StartupProgress): void {
  snapshot = next;
  subscribers.forEach((subscriber) => subscriber());
}

function clearTimeouts(): void {
  timeoutIds.forEach((timeoutId) => clearTimeout(timeoutId));
  timeoutIds = [];
}

function scheduleFallbacks(runId: number): void {
  clearTimeouts();
  timeoutIds = [
    setTimeout(() => {
      if (snapshot.runId !== runId || snapshot.status === 'ready') return;
      reportStartupStep('data', 'fallback', 'Some saved data is still loading. You can continue while it refreshes.');
    }, 12_000),
    setTimeout(() => {
      if (snapshot.runId !== runId || snapshot.status === 'ready') return;
      reportStartupStep('route', 'fallback', 'The app shell is ready; this page can finish loading in the background.');
    }, 20_000),
  ];
}

/** Begin a new startup run when the selected workspace changes or a ready app signs in again. */
export function beginStartupRun(workspaceKey: string): number {
  const key = workspaceKey || 'account';
  if (snapshot.status === 'loading' && snapshot.workspaceKey === key) return snapshot.runId;

  clearTimeouts();
  runCounter += 1;
  const steps = STEP_ORDER.map((id) => makeStep(
    id,
    id === 'runtime' && runtimeInitialized ? 'complete' : id === 'runtime' ? 'running' : 'pending',
  ));
  const next = buildSnapshot(key, runCounter, Date.now(), 'loading', steps);
  publish(next);
  scheduleFallbacks(runCounter);
  return runCounter;
}

/** Change the provisional account key once auth restores the actual account,
 * without resetting progress or replaying the launch screen. */
export function adoptStartupWorkspace(workspaceKey: string, expectedRunId = snapshot.runId): number {
  if (snapshot.status !== 'loading' || expectedRunId !== snapshot.runId) return snapshot.runId;
  const next = buildSnapshot(workspaceKey || 'account', snapshot.runId, snapshot.startedAt, snapshot.status, snapshot.steps);
  publish(next);
  return next.runId;
}

export function reportStartupStep(id: StartupStepId, state: StartupStepState, detail?: string, expectedRunId = snapshot.runId): void {
  if (snapshot.status === 'ready' || expectedRunId !== snapshot.runId) return;
  if (id === 'runtime' && (state === 'complete' || state === 'fallback')) runtimeInitialized = true;
  const steps = snapshot.steps.map((step) => step.id === id
    ? { ...step, state, detail }
    : step);
  const status = steps.every((step) => step.state === 'complete' || step.state === 'fallback') ? 'ready' : 'loading';
  if (status === 'ready') clearTimeouts();
  publish(buildSnapshot(snapshot.workspaceKey, snapshot.runId, snapshot.startedAt, status, steps));
}

/** Finish the startup view after the shell/page (or login page) has painted. */
export function completeStartupRun(detail = 'Your workspace is ready.', expectedRunId = snapshot.runId): void {
  if (snapshot.status === 'ready' || expectedRunId !== snapshot.runId) return;
  clearTimeouts();
  const steps = snapshot.steps.map((step) => ({
    ...step,
    state: 'complete' as const,
    ...(step.id === 'interactive' ? { detail } : step.detail ? { detail: step.detail } : {}),
  }));
  publish(buildSnapshot(snapshot.workspaceKey, snapshot.runId, snapshot.startedAt, 'ready', steps));
}

export function getStartupProgress(): StartupProgress {
  return snapshot;
}

export function subscribeStartupProgress(subscriber: () => void): () => void {
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
}
