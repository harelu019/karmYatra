import { parseLocalDateId } from './localDate';

export const DAY_CHALLENGES_COLLECTION = 'dayChallenges';
export const CHALLENGE_TITLE_LIMIT = 160;
export const CHALLENGE_NOTES_LIMIT = 2_000;
export const CHALLENGE_STATUSES = ['open', 'met', 'unmet'] as const;
export type ChallengeStatus = typeof CHALLENGE_STATUSES[number];

export const CHALLENGE_STATUS_LABELS: Record<ChallengeStatus, string> = {
  open: 'Open',
  met: 'Won',
  unmet: 'Lost',
};

export interface ChallengeText {
  title: string;
  notes: string;
}

export interface DayChallenge extends ChallengeText {
  id: string;
  dateId: string;
  status: ChallengeStatus;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export function cleanChallengeText({ title, notes }: ChallengeText): ChallengeText {
  title = title.trim();
  notes = notes.trim();
  if (!title) throw new Error('Enter a challenge.');
  if (title.length > CHALLENGE_TITLE_LIMIT) throw new Error(`Use ${CHALLENGE_TITLE_LIMIT} characters or fewer for the challenge title.`);
  if (notes.length > CHALLENGE_NOTES_LIMIT) throw new Error(`Use ${CHALLENGE_NOTES_LIMIT} characters or fewer for the notes.`);
  return { title, notes };
}

export function createDayChallenge(dateId: string, draft: ChallengeText, now: string): Omit<DayChallenge, 'id'> {
  if (!parseLocalDateId(dateId)) throw new Error('Choose a valid challenge date.');
  return { ...cleanChallengeText(draft), dateId, status: 'open', pinned: false, createdAt: now, updatedAt: now };
}

export function readDayChallenge(id: string, value: Record<string, unknown>): DayChallenge | null {
  const { dateId, title, notes, status, pinned, createdAt, updatedAt } = value;
  if (typeof dateId !== 'string' || !parseLocalDateId(dateId) || typeof title !== 'string' || !title.trim()
    || title.length > CHALLENGE_TITLE_LIMIT || typeof notes !== 'string' || notes.length > CHALLENGE_NOTES_LIMIT
    || (status !== 'open' && status !== 'met' && status !== 'unmet') || typeof pinned !== 'boolean'
    || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))
    || typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))) return null;
  return { id, dateId, title, notes, status, pinned, createdAt, updatedAt };
}

export function editChallengeText(original: ChallengeText, draft: ChallengeText): Partial<ChallengeText> {
  const { title, notes } = cleanChallengeText(draft);
  return { ...(title !== original.title && { title }), ...(notes !== original.notes && { notes }) };
}

export function rescheduleChallenge(challenge: DayChallenge, dateId: string, now: string) {
  if (!parseLocalDateId(dateId) || dateId <= challenge.dateId) throw new Error('Choose a date after the current challenge date.');
  return challenge.status === 'open'
    ? { kind: 'move' as const, fields: { dateId, pinned: false } }
    : { kind: 'repeat' as const, fields: createDayChallenge(dateId, challenge, now) };
}
