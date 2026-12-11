import type { SegmentTask } from '@/types/tasks';
import { compareTaskManualOrder } from './taskLists';

function searchable(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

export function workspaceSearchTerms(query: string): string[] {
  return searchable(query.trim()).split(/\s+/).filter(Boolean);
}

export function matchesWorkspaceSearch(terms: string[], ...fields: Array<string | null | undefined>): boolean {
  const text = searchable(fields.filter(Boolean).join(' '));
  return terms.every(term => text.includes(term));
}

export function activityDaySearchTasks(today: SegmentTask[], projected: SegmentTask[]): SegmentTask[] {
  const byId = new Map([...projected, ...today].map(task => [task.id, task]));
  return [...byId.values()].filter(task => !task.deletedAt && task.status === 'pending').sort(compareTaskManualOrder);
}
