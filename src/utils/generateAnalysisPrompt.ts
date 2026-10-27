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
  focusSessions?: FocusSession[]
): string {
  const dateRange = formatEntryRange(entries);
  const entryCount = entries.length;

  // ── Context block ────────────────────────────────────────────
  const context = `I am a JEE (Joint Entrance Examination) aspirant in India, preparing for one of the most competitive engineering entrance exams in the world (IIT-JEE Main & Advanced). My preparation requires a deep balance of Physics, Chemistry, and Mathematics (PCM), high-level problem-solving speed, accuracy, conceptual clarity, and rigorous revision.

To optimize my study habits, discipline, and mental stamina, I keep a daily reflection journal with three core sections:
1. "What I did wrong" (Honest accountability: procrastination, silly mistakes, subject avoidance, distraction, sleep/energy mismanagement, etc.)
2. "What I'm proud of" (Wins: solid study sessions, solving tough problems, maintaining focus, time-management achievements, etc.)
3. "Tomorrow's intentions" (Actionable, high-impact goals for the next day)

I am sharing my journal reflections, active goals, and active commitments/promises. Please analyze this data as my elite high-performance academic coach and cognitive mentor.`;

  // ── Analysis instructions ────────────────────────────────────
  const instructions = `Analyze my reflections, active goals, and promises/commitments for this timeframe: ${timeframeLabel} (${dateRange}) and provide a highly personalized, deeply analytical, and actionable feedback report:

1. **Strategic Pattern & Trend Analysis**: Identify recurring cognitive, behavioral, or study habits (positive and negative) across this period. Point out trends that are helping or hindering my preparation.
2. **Friction Points & Root Cause Analysis**: Deconstruct the main blockers (e.g., backlogs, lack of focus, subject avoidance, exhaustion, test anxiety). Go beyond surface-level observations—analyze *why* these patterns are occurring (physiological, psychological, or tactical).
3. **Goal & Promise Alignment Audit**: Cross-reference my daily reflections and intentions against my active Weekly/Monthly Goals and Promises.
   - Are my daily actions actually moving me closer to my stated goals and commitments?
   - Am I neglecting any specific goal or promise?
   - Is there a gap between my "intentions" and actual "execution"?
4. **Subject Balance & Preparation Health**: Check if my entries show an imbalance in Physics, Chemistry, and Mathematics (PCM) coverage. Are there signs of avoiding a particular subject or topic? Highlight this.
5. **3 High-Impact Actionable Recommendations**: Provide exactly three specific, concrete, and realistic adjustments I can implement in the coming days. These must be tailored to my JEE preparation (e.g., revising specific topics, modifying study times, using Pomodoro, error logging, active recall, mock test analysis).
6. **One Blindspot Observation**: Share one candid, non-obvious observation about my behavior, mindset, or preparation patterns that I might not have noticed myself.
7. **One Personalized Motivational Note**: Write a brief, genuine encouragement based on my actual wins, highlighting my strengths and growth.

Please format your response clearly using the numbered sections above. Be direct, objective, and highly constructive. Do not give generic JEE advice; ground everything in my actual data.`;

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
        const h = goal.horizon || 'weekly';
        if (!acc[h]) acc[h] = [];
        acc[h].push(goal);
        return acc;
      }, {} as Record<string, Goal[]>);

      const horizonOrder = ['weekly', 'monthly', 'quarterly', 'halfYearly', 'yearly', 'ultimate'];
      const goalLines = horizonOrder.flatMap(h => {
        const items = groupedGoals[h];
        if (!items || items.length === 0) return [];
        const horizonLabel = h === 'ultimate' ? 'Ultimate Destination' : h.charAt(0).toUpperCase() + h.slice(1);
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
        'These are the goals I have set for myself at various time horizons. Use these to check if my daily actions align with them:',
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
    '# JEE Preparation Reflection & AI Coach Prompt',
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
        `## Focus & Deep Work Study Time Data (${focusOnly.length} sessions logged)`,
        `Across this ${timeframeLabel}, I logged **${formatDurationSeconds(totalSec)}** of deep focused study work:`,
        `- **Pomodoro Sessions (25–50m):** ${pomodoros}`,
        `- **Ultradian Deep Sprints (60–90m):** ${ultradians}`,
        '',
        '### Time by Subject:',
        ...subjectLines,
        '',
        'Use this objective study-time data to verify if my actual focused hours match my reflection claims and JEE subject preparation balance.'
      ].join('\n');
    }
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
