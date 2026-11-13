import type { Goal } from '../types/goals';

/** Shared wall contract: goals and promises keep their own domain models. */
export type WallItem = Pick<Goal, 'id' | 'title' | 'description' | 'images' | 'status' | 'type' | 'deadline' | 'wallColumn'> & {
  term?: Goal['term'];
  healCount?: number;
  healLimit?: number;
  breakCount?: number;
  healedAt?: string[];
  createdAt?: string;
  completedAt?: string;
  updatedAt?: string;
  health: string;
  currentValue?: number;
  targetValue?: number;
  progressUnit?: string;
};

export const WALL_COLUMNS = 10;
export interface WallBlock { id: string; x: number; y: number; width: number; height: number }
export function goalSize(goal: WallItem, kind: 'goal' | 'promise' = 'goal') {
  let seed = 0;
  for (const char of goal.id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  // Spread each goal across independent dimensions so neighboring blocks get
  // noticeably different footprints while their sizes remain stable per goal.
  const next = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const range = kind === 'promise' ? { width: [4, 5], height: [3, 3] } : goal.term !== 'long'
    ? { width: [2, 4], height: [2, 3] }
    : { width: [4, 7], height: [4, 5] };
  const size = {
    width: range.width[0] + Math.floor(next() * (range.width[1] - range.width[0] + 1)),
    height: range.height[0] + Math.floor(next() * (range.height[1] - range.height[0] + 1)),
  };
  return goal.images?.length ? { width: Math.max(3, size.width), height: Math.max(goal.term === 'long' ? 5 : 4, size.height + 1) } : size;
}

// Build from the floor upward. A block stops at the highest occupied cell
// under its footprint, so it cannot float above empty space or overlap a neighbor.
export function packGoalWall(goals: WallItem[], placement?: { id: string; column: number }, kind: 'goal' | 'promise' = 'goal') {
  const skyline = Array(WALL_COLUMNS).fill(0) as number[];
  const blocks: WallBlock[] = [];
  const active = goals.filter(goal => goal.status !== 'completed');
  const completed = goals.filter(goal => goal.status === 'completed');
  for (const goal of [...completed].reverse().concat([...active].reverse())) {
    const size = goalSize(goal, kind);
    const support = (x: number) => Math.max(...skyline.slice(x, x + size.width));
    const preferred = placement?.id === goal.id ? placement.column : goal.wallColumn;
    let x = typeof preferred === 'number' && Number.isFinite(preferred)
      ? Math.max(0, Math.min(WALL_COLUMNS - size.width, Math.round(preferred))) : 0;
    if (typeof preferred !== 'number' || !Number.isFinite(preferred)) {
      for (let candidate = 1; candidate <= WALL_COLUMNS - size.width; candidate++) {
        if (support(candidate) < support(x)) x = candidate;
      }
    }
    const bottom = support(x);
    blocks.push({ id: goal.id, x, y: bottom, ...size });
    for (let column = x; column < x + size.width; column++) skyline[column] = bottom + size.height;
  }
  const rows = Math.max(6, ...skyline);
  return { rows, blocks: blocks.map(block => ({ ...block, y: rows - block.y - block.height })) };
}
