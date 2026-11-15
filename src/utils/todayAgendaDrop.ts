export const TODAY_AGENDA_DRAG = 'karmyatra:today-agenda-row-drag';
export const TODAY_AGENDA_CLOSED = 'karmyatra:today-agenda-closed';

export type TodayAgendaDrag =
  | { kind: 'preview' | 'drop'; taskId: string; y: number }
  | { kind: 'leave' };

export function agendaDropMinute(y: number, timelineTop: number): number {
  return Math.max(0, Math.min(1425, Math.round((y - timelineTop) / 15) * 15));
}

export function crossedIntoTodayAgenda(startX: number, x: number, panelLeft: number): boolean {
  return x > startX && x >= panelLeft;
}

export function sendTodayAgendaDrag(target: HTMLElement, detail: TodayAgendaDrag): void {
  target.dispatchEvent(new CustomEvent<TodayAgendaDrag>(TODAY_AGENDA_DRAG, { detail }));
}
