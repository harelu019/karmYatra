// ─── generateAnalysisPrompt ───────────────────────────────────────
// Pure function: takes week's entries → returns a ready-to-paste AI prompt
// Keeps total length under 3000 words (fits all free AI tiers)

import type { Reflection } from '../hooks/useWeeklyEntries';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatDate(isoString: string): string {
  const d = new Date(isoString);
  return `${DAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
}

function formatWeekRange(entries: Reflection[]): string {
  if (entries.length === 0) return '';
  const first = new Date(entries[0].createdAt);
  const last = new Date(entries[entries.length - 1].createdAt);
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

export function generateAnalysisPrompt(entries: Reflection[]): string {
  const weekRange = formatWeekRange(entries);
  const entryCount = entries.length;

  // ── Context block ────────────────────────────────────────────
  const context = `I'm a JEE aspirant preparing for India's engineering entrance exam (IIT-JEE / JEE Main & Advanced). I keep a daily reflection journal with 3 categories each day:

1. What I did wrong — honest accountability on my shortcomings
2. What I'm proud of — wins, big and small
3. Tomorrow's intentions — goals I'm setting for the next day

I've been using this journal consistently to track my progress and build better study habits. Preparation is long and mentally demanding, so I use reflection to stay honest, motivated, and course-corrected.`;

  // ── Analysis instructions ────────────────────────────────────
  const instructions = `Please analyze my ${entryCount} journal entries from this past week (${weekRange}) and give me:

1. **Recurring patterns** — What themes or behaviors repeat across multiple days?
2. **Friction points** — What specific things consistently blocked or slowed my progress?
3. **Momentum & wins** — When was I sharpest and most productive? What made those days work?
4. **Root causes** — Why do you think the problems are happening? Go deeper than the surface.
5. **3 specific, actionable recommendations** — Changes I can implement THIS week, not general advice.
6. **One honest observation** — Something I might not have noticed myself about my patterns.
7. **One encouraging note** — A genuine (not generic) motivational observation based on what you see.

Keep your analysis grounded in my actual entries. Don't give generic JEE advice — speak to what you see in MY data specifically.`;

  // ── Entry data ───────────────────────────────────────────────
  const entryLines = entries.map((entry, index) => {
    const dateLabel = formatDate(entry.createdAt);
    return [
      `### Day ${index + 1}: ${dateLabel}`,
      `- **What I did wrong:** ${orEmpty(entry.wrong)}`,
      `- **What I'm proud of:** ${orEmpty(entry.proud)}`,
      `- **Tomorrow's intentions:** ${orEmpty(entry.intentions)}`,
    ].join('\n');
  }).join('\n\n');

  // ── Assemble full prompt ─────────────────────────────────────
  return [
    '## About Me',
    '',
    context,
    '',
    '---',
    '',
    '## What I Need From You',
    '',
    instructions,
    '',
    '---',
    '',
    `## My Reflection Data (${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}, ${weekRange})`,
    '',
    entryLines,
    '',
    '---',
    '',
    'Please provide your analysis in clear sections matching the numbered list above.',
  ].join('\n');
}
