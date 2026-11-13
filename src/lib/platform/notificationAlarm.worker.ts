type Alarm = { id: string; fireAt: number };
type WorkerMessage = { type: 'replace'; alarms: Alarm[] };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null;
  postMessage(message: unknown): void;
  setTimeout(handler: () => void, timeout?: number): number;
  clearTimeout(handle: number): void;
};

let alarms = new Map<string, Alarm>();
let timer: number | null = null;

function armNextAlarm() {
  if (timer !== null) scope.clearTimeout(timer);
  timer = null;
  if (alarms.size === 0) return;

  let nextAt = Number.POSITIVE_INFINITY;
  for (const alarm of alarms.values()) nextAt = Math.min(nextAt, alarm.fireAt);
  timer = scope.setTimeout(() => {
    timer = null;
    const now = Date.now();
    const due = Array.from(alarms.values())
      .filter((alarm) => alarm.fireAt <= now)
      .map((alarm) => alarm.id);
    for (const id of due) alarms.delete(id);
    if (due.length) scope.postMessage({ type: 'due', ids: due });
    armNextAlarm();
  }, Math.max(0, Math.min(nextAt - Date.now(), 2_147_000_000)));
}

scope.onmessage = (event) => {
  if (event.data?.type !== 'replace' || !Array.isArray(event.data.alarms)) return;
  alarms = new Map(event.data.alarms
    .filter((alarm) => typeof alarm.id === 'string' && Number.isFinite(alarm.fireAt))
    .map((alarm) => [alarm.id, alarm]));
  armNextAlarm();
};
