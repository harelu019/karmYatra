import type { ChillSession } from '../types/chill';
import { totalChillSeconds } from './chillTime';
import type { ReflectionEntry } from '../hooks/useReflections';
import type { Goal } from '../types/goals';
import type { Promise as UserPromise } from '../types/promises';
import type { FocusSession } from '../types/focus';
import { formatDurationSeconds } from './focusTime';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatDate(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return `${DAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
  } catch {
    return isoString;
  }
}

function formatEntryRange(entries: ReflectionEntry[]): string {
  if (entries.length === 0) return '';
  const first = new Date(entries[0].date || entries[0].createdAt);
  const last = new Date(entries[entries.length - 1].date || entries[entries.length - 1].createdAt);
  if (isNaN(first.getTime()) || isNaN(last.getTime())) return '';
  const sameMonth = first.getMonth() === last.getMonth();
  return sameMonth
    ? `${MONTH_NAMES[first.getMonth()]} ${first.getDate()}–${last.getDate()}`
    : `${MONTH_NAMES[first.getMonth()]} ${first.getDate()} – ${MONTH_NAMES[last.getMonth()]} ${last.getDate()}`;
}

function orEmpty(text: string | undefined, fallback = '(no entry)'): string {
  const trimmed = (text ?? '').trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

// ── Main export ──────────────────────────────────────────────────

export function generateAnalysisPrompt(
  entries: ReflectionEntry[],
  goals?: Goal[],
  promises?: UserPromise[],
  timeframeLabel = 'week',
  focusSessions?: FocusSession[],
  chill?: { sessions: ChillSession[]; start: number; end: number }
): string {
  const dateRange = formatEntryRange(entries);
  const entryCount = entries.length;

  // ── Context block ────────────────────────────────────────────
  const context = `I use a daily reflection journal to understand how I spend my time, make progress on meaningful goals, and build sustainable habits. My work may include learning, creative projects, professional responsibilities, personal commitments, health, or any other priorities I choose.

My journal has three core sections:
1. "What I did wrong" (honest accountability: procrastination, distraction, avoidable mistakes, energy management, or other obstacles)
2. "What I'm proud of" (wins, progress, focused work, meaningful moments, and follow-through)
3. "Tomorrow's intentions" (clear, realistic priorities for the next day)

I am sharing my reflections, active goals, commitments, and focused-work data when available. Analyze only what the data supports. Do not assume my occupation, education, location, or life circumstances. Be a thoughtful, practical coach.`;

  // ── Analysis instructions ────────────────────────────────────
  const instructions = `Analyze my reflections, active goals, and commitments for this timeframe: ${timeframeLabel} (${dateRange}) and provide personalized, specific, actionable feedback:

1. **Patterns and trends**: Identify recurring behaviors, choices, and conditions that help or hinder my progress.
2. **Friction and causes**: Explore likely reasons for obstacles such as delay, distraction, overload, low energy, or unclear priorities. Separate evidence from inference.
3. **Goal alignment**: Compare my actions and intentions with my active goals and commitments. Note progress, neglect, or gaps between plans and follow-through.
4. **Balance and sustainability**: Where the data supports it, assess how I distribute effort across my stated priorities and whether my pace appears sustainable. Do not assume predefined subjects or priorities.
5. **Three useful next steps**: Give exactly three concrete, realistic adjustments based on my own data.
6. **One blind spot**: Offer one candid, non-obvious observation, grounded in evidence.
7. **Encouragement**: Write a brief, sincere note grounded in actual wins and growth.

Use the numbered sections above. Be direct, constructive, and specific. Avoid generic advice and do not invent context that is not in my data.`;

  // ── Entry data ───────────────────────────────────────────────
  const entryLines = entries.map((entry, index) => {
    const dateLabel = formatDate(entry.createdAt || entry.date);
    return [
      `### Day ${index + 1}: ${dateLabel}`,
      `- **What I did wrong:** ${orEmpty(entry.wrong)}`,
      `- **What I'm proud of:** ${orEmpty(entry.good)}`,
      `- **Tomorrow's intentions:** ${orEmpty(entry.improve)}`,
    ].join('\n');
  }).join('\n\n');

  // ── Goals formatting ─────────────────────────────────────────
  let goalsSection = '';
  if (goals && goals.length > 0) {
    const activeGoals = goals.filter(g => g.status === 'active');
    if (activeGoals.length > 0) {
      const groupedGoals = activeGoals.reduce((acc, goal) => {
        const h = goal.term;
        if (!acc[h]) acc[h] = [];
        acc[h].push(goal);
        return acc;
      }, {} as Record<string, Goal[]>);

      const goalLines = ['short', 'long'].flatMap(h => {
        const items = groupedGoals[h];
        if (!items || items.length === 0) return [];
        const horizonLabel = h === 'long' ? 'Long' : 'Short';
        return [
          `### ${horizonLabel} Goals`,
          ...items.map(g => {
            const desc = g.description ? ` - ${g.description}` : '';
            return `- [Health: ${g.health}] **${g.title}** (${g.type})${desc}`;
          })
        ];
      });

      goalsSection = [
        '## My Active Goals',
        'These are my short and long goals. Use them to check if my daily actions align with them:',
        '',
        ...goalLines,
      ].join('\n');
    }
  }

  // ── Promises formatting ──────────────────────────────────────
  let promisesSection = '';
  if (promises && promises.length > 0) {
    const activePromises = promises.filter(p => p.status === 'active');
    if (activePromises.length > 0) {
      const promiseLines = activePromises.map(p => {
        const desc = p.description ? ` - ${p.description}` : '';
        return `- [Health: ${p.health}] **${p.title}** (${p.type})${desc}`;
      });

      promisesSection = [
        '## My Active Promises & Commitments',
        'These are core promises/commitments I have made to myself or others to maintain discipline:',
        '',
        ...promiseLines,
      ].join('\n');
    }
  }

  // ── Assemble full prompt ─────────────────────────────────────
  const promptParts = [
    '# Personal Reflection & Progress Coaching Prompt',
    '',
    '## About Me & My Journaling System',
    '',
    context,
    '',
    '---',
    '',
    '## Analysis Instructions',
    '',
    instructions,
    '',
    '---',
  ];

  let focusSection = '';
  if (focusSessions && focusSessions.length > 0) {
    const focusOnly = focusSessions.filter((s) => s.phase === 'focus' && s.durationSeconds >= 60);
    const totalSec = focusOnly.reduce((sum, s) => sum + s.durationSeconds, 0);
    if (totalSec > 0) {
      const subjectMap: Record<string, number> = {};
      focusOnly.forEach((s) => {
        const subj = s.subject ? s.subject.charAt(0).toUpperCase() + s.subject.slice(1) : 'General';
        subjectMap[subj] = (subjectMap[subj] || 0) + s.durationSeconds;
      });

      const subjectLines = Object.entries(subjectMap).map(
        ([subj, sec]) => `- **${subj}**: ${formatDurationSeconds(sec)} (${Math.round((sec / totalSec) * 100)}%)`
      );

      const pomodoros = focusOnly.filter((s) => s.mode === 'pomodoro').length;
      const ultradians = focusOnly.filter((s) => s.mode === 'ultradian').length;

      focusSection = [
        `## Focus Time Data (${focusOnly.length} sessions logged)`,
        `Across this ${timeframeLabel}, I logged **${formatDurationSeconds(totalSec)}** of focused work:`,
        `- **Pomodoro Sessions (25–50m):** ${pomodoros}`,
        `- **Ultradian Deep Sprints (60–90m):** ${ultradians}`,
        '',
        '### Focus time by category or subject:',
        ...subjectLines,
        '',
        'Use this objective focus-time data to compare recorded effort with my reflections and stated priorities, without assuming what any category means.'
      ].join('\n');
    }
  }

  if (chill && chill.sessions.length) {
    const seconds = totalChillSeconds(chill.sessions, chill.start, chill.end);
    promptParts.push('## Chill Time', `I logged ${seconds < 60 ? `${seconds}s` : formatDurationSeconds(seconds)} of Chill Time across ${chill.sessions.length} recorded sessions.`, '', '---');
  }

  if (goalsSection) {
    promptParts.push(goalsSection);
    promptParts.push('');
    promptParts.push('---');
  }

  if (promisesSection) {
    promptParts.push(promisesSection);
    promptParts.push('');
    promptParts.push('---');
  }

  if (focusSection) {
    promptParts.push(focusSection);
    promptParts.push('');
    promptParts.push('---');
  }

  promptParts.push(
    `## My Reflection Data (${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}, ${dateRange})`,
    '',
    entryLines,
    '',
    '---',
    '',
    'Please analyze the data above and provide your coaching response matching the 7 sections.'
  );

  return promptParts.join('\n');
}
