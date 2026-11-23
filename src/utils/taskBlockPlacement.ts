import type { TimeSegment } from '@/types/habits';
import { blockSlot, blockMinutes } from './dailyBlockTime';

/** A timed task belongs to the most recently started block covering its start. */
export function taskBlockPlacement(segments: readonly TimeSegment[], time?: string | null, linkedBlockId?: string) {
  const minute = blockMinutes(time ?? '');
  let matched: TimeSegment | undefined;
  let latest = -1;
  for (const segment of segments) {
    if (!segment || typeof segment.startTime !== 'string' || typeof segment.endTime !== 'string' || segment.isLogged || segment.isDefaultSleep) continue;
    const { start, end } = blockSlot(segment, '');
    if (minute >= start && minute < end && start > latest) {
      matched = segment;
      latest = start;
    }
  }
  const segmentId = matched?.id ?? '';
  return {
    segmentId, segmentName: matched?.name ?? '',
    ...(linkedBlockId && linkedBlockId !== segmentId
      ? { linkedTemplateId: undefined, linkedTemplateName: undefined, resolved: undefined }
      : {}),
  };
}
