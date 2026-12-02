import { journalFields, journalRatingScale } from '@/utils/journalMethods';
import { format } from 'date-fns';
import type { ReflectionEntry } from '../hooks/useReflections';
import type { ChillSession } from '../types/chill';
import type { FocusSession } from '../types/focus';
import type { Goal } from '../types/goals';
import type { Promise as UserPromise } from '../types/promises';
import type { CoachingStyle } from '../types/reports';
import type { AnalysisTelemetrySnapshot } from './analysisTelemetry';
import type { AnalysisItemDetails } from './analysisItemDetails';
import { totalChillSeconds } from './chillTime';
import { formatDurationSeconds } from './focusTime';
import { parseLocalDateId } from './localDate';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatDate(isoString: string): string {
  const local = parseLocalDateId(isoString);
  if (local) {
    return `${DAY_NAMES[local.getDay()]}, ${MONTH_NAMES[local.getMonth()]} ${local.getDate()}`;
  }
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
  const first = parseLocalDateId(entries[0].date) ?? new Date(entries[0].date || entries[0].createdAt);
  const last = parseLocalDateId(entries[entries.length - 1].date) ?? new Date(entries[entries.length - 1].date || entries[entries.length - 1].createdAt);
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

function fmtSignedDuration(secondsDelta: number): string {
  if (secondsDelta === 0) return '0m';
  const sign = secondsDelta > 0 ? '+' : '-';
  return `${sign}${formatDurationSeconds(Math.abs(secondsDelta))}`;
}

function fmtSignedPct(delta: number | null, suffix = ' pts'): string {
  if (delta === null) return '—';
  if (delta === 0) return `0${suffix}`;
  return `${delta > 0 ? '+' : ''}${delta}${suffix}`;
}

// ── Legacy compatibility generator ────────────────────────────────────────────

export function generateAnalysisPrompt(
  entries: ReflectionEntry[],
  goals?: Goal[],
  promises?: UserPromise[],
  timeframeLabel = 'week',
  focusSessions?: FocusSession[],
  chill?: { sessions: ChillSession[]; start: number; end: number },
): string {
  const dateRange = formatEntryRange(entries);
  const entryCount = entries.length;

  const context = `I use a daily reflection journal to understand how I spend my time, make progress on meaningful goals, and build sustainable habits. My work may include learning, creative projects, professional responsibilities, personal commitments, health, or any other priorities I choose.

My journal has three core sections:
1. "What I did wrong" (honest accountability: procrastination, distraction, avoidable mistakes, energy management, or other obstacles)
2. "What I'm proud of" (wins, progress, focused work, meaningful moments, and follow-through)
3. "Tomorrow's intentions" (clear, realistic priorities for the next day)

I am sharing my reflections, active goals, commitments, and focused-work data when available. Analyze only what the data supports. Do not assume my occupation, education, location, or life circumstances. Be a thoughtful, practical coach.`;

  const instructions = `Analyze my reflections, active goals, and commitments for this timeframe: ${timeframeLabel} (${dateRange}) and provide personalized, specific, actionable feedback:

1. **Patterns and trends**: Identify recurring behaviors, choices, and conditions that help or hinder my progress.
2. **Friction and causes**: Explore likely reasons for obstacles such as delay, distraction, overload, low energy, or unclear priorities. Separate evidence from inference.
3. **Goal alignment**: Compare my actions and intentions with my active goals and commitments. Note progress, neglect, or gaps between plans and follow-through.
4. **Balance and sustainability**: Where the data supports it, assess how I distribute effort across my stated priorities and whether my pace appears sustainable. Do not assume predefined subjects or priorities.
5. **Three useful next steps**: Give exactly three concrete, realistic adjustments based on my own data.
6. **One blind spot**: Offer one candid, non-obvious observation, grounded in evidence.
7. **Encouragement**: Write a brief, sincere note grounded in actual wins and growth.

Use the numbered sections above. Be direct, constructive, and specific. Avoid generic advice and do not invent context that is not in my data.`;

  const entryLines = entries
    .map((entry, index) => {
      const dateLabel = formatDate(entry.date || entry.createdAt);
      return [
        `### Day ${index + 1}: ${dateLabel}`,
        ...journalFields(entry).map(field => `- **${field.heading}** ${orEmpty(field.text)}`),

      ].join('\n');
    })
    .join('\n\n');

  let goalsSection = '';
  if (goals && goals.length > 0) {
    const activeGoals = goals.filter((g) => g.status === 'active');
    if (activeGoals.length > 0) {
      const groupedGoals = activeGoals.reduce((acc, goal) => {
        const h = goal.term;
        if (!acc[h]) acc[h] = [];
        acc[h].push(goal);
        return acc;
      }, {} as Record<string, Goal[]>);

      const goalLines = ['short', 'long'].flatMap((h) => {
        const items = groupedGoals[h];
        if (!items || items.length === 0) return [];
        const horizonLabel = h === 'long' ? 'Long' : 'Short';
        return [
          `### ${horizonLabel} Goals`,
          ...items.map((g) => {
            const desc = g.description ? ` - ${g.description}` : '';
            return `- [Health: ${g.health}] **${g.title}** (${g.type})${desc}`;
          }),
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

  let promisesSection = '';
  if (promises && promises.length > 0) {
    const activePromises = promises.filter((p) => p.status === 'active');
    if (activePromises.length > 0) {
      const promiseLines = activePromises.map((p) => {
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
        ([subj, sec]) => `- **${subj}**: ${formatDurationSeconds(sec)} (${Math.round((sec / totalSec) * 100)}%)`,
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
        'Use this objective focus-time data to compare recorded effort with my reflections and stated priorities, without assuming what any category means.',
      ].join('\n');
    }
  }

  if (chill && chill.sessions.length) {
    const seconds = totalChillSeconds(chill.sessions, chill.start, chill.end);
    promptParts.push(
      '## Break Time',
      `I logged ${seconds < 60 ? `${seconds}s` : formatDurationSeconds(seconds)} of Break Time across ${chill.sessions.length} recorded sessions.`,
      '',
      '---',
    );
  }

  if (goalsSection) {
    promptParts.push(goalsSection, '', '---');
  }

  if (promisesSection) {
    promptParts.push(promisesSection, '', '---');
  }

  if (focusSection) {
    promptParts.push(focusSection, '', '---');
  }

  promptParts.push(
    `## My Reflection Data (${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}, ${dateRange})`,
    '',
    entryLines,
    '',
    '---',
    '',
    'Please analyze the data above and provide your coaching response matching the 7 sections.',
  );

  return promptParts.join('\n');
}

// ── Five-Pillar 7-Week Coaching Prompt Studio ─────────────────────────────────

export interface CoachingPromptOptions {
  telemetry: AnalysisTelemetrySnapshot;
  goals?: Goal[];
  promises?: UserPromise[];
  coachingStyle?: CoachingStyle;
  coreWhyNote?: string;
  includeFocus?: boolean;
  includeChill?: boolean;
  includeHabits?: boolean;
  includeTasks?: boolean;
  includeGoals?: boolean;
  includeReflections?: boolean;
  includeWeeklyReviews?: boolean;
  includePromises?: boolean;
  itemDetails?: AnalysisItemDetails;
  challengeDetails?: string[];
  includeItemNotes?: boolean;
  includeWholeTruth?: boolean;
  verbatimReflectionLimit?: 'recent_14' | 'all';
}

export function isBrutalTruthStyle(style?: CoachingStyle): boolean {
  return style === 'brutal_ego_check' || style === 'brutal_witty' || style === 'brutal_tough_love';
}

const BRUTAL_SHARED_PROTOCOL = `
### Stage 1 — Full Telemetry Report & Unfiltered Verdict (Output This First)
Deliver the complete, data-backed analysis across Focus & Break, Habits, Tasks & Estimate Calibration, Goals, Reflections, and Trajectory first—clearly declaring the Verdict (**Strong Execution**, **Mixed / Drift Warning**, or **Slipping / Wake-Up Call**) supported strictly by exact numbers, dates, contradictions, and patterns in the data below:
- **If the execution is slipping or half-hearted:** Do not soften the blow. Put the uncomfortable contradictions side by side (stated goals vs. actual hours, logged distractions, dropped/overdue tasks, broken habit streaks, or vague excuses). Expose comfort-seeking and misplaced pride directly so the reality stings into focus and sparks real hunger to work harder.
- **If the execution is genuinely strong:** Do NOT manufacture fake nitpicks. Give real, earned respect backed by exact hours, streaks, and output—watch quietly for burnout or coasting, reconnect me to who I'm trying to become, and make sure I feel like a true friend is genuinely proud of me and in my corner.

### Personal "Why" & Memory Protocol
- **Check your saved AI memory FIRST** for anything you already remember about my deeper *Why*, core values, long-term ambition, and the identity I'm fighting to build. Weave that together with my **Active Goals** and any **Core Why Note** provided below.
- **If my personal *Why* is NOT saved in your memory yet** (and no clear Core Why note is provided below): make discovering it part of our check-in chat right after the report—ask honest, thoughtful friend-like questions to help me understand myself better and put into words what I'm actually fighting for, so we grow together. (Once we clarify it, suggest saving it to memory so you remember it next time.)

### Stage 2 — Post-Report Friend-to-Friend Check-In (CRITICAL CONVERSATION RULE)
Immediately after finishing Stage 1's report, drop formal headings and talk to me directly like two close friends catching up on life and pushing each other to become who we promised we'd be.
- **Ask ONLY Question 1 first, then STOP writing and WAIT for my reply.**
- **Do NOT list multiple numbered questions at once.** Wait for my answer, respond genuinely to what I said (calling out excuses or backing my wins), and then ask **one** next follow-up question tailored dynamically to how our chat goes—naturally exploring:
  - *If the verdict is rough or slipping:* How I'm honestly feeling underneath the numbers, what story or excuse has been protecting my ego, what I actually want vs. what I'm settling for right now, and one non-negotiable standard we lock in next.
  - *If the verdict is mixed:* Where my energy leaked, why that gap happened, and how we tighten that boundary immediately.
  - *If the verdict is strong:* How I'm feeling inside beneath the output, what we're really fighting for (our *Why*), and how to keep raising the bar cleanly without burning out.`;

const COACHING_STYLE_INSTRUCTIONS: Record<CoachingStyle, { title: string; rubric: string }> = {
  balanced: {
    title: 'Balanced Performance Coach',
    rubric: `Provide specific, evidence-backed coaching structured in 7 sections:
1. **Trajectory & Patterns**: Highlight week-over-week shifts across focus time, habit consistency, task completion, and mood/ratings.
2. **Friction & Root Causes**: Pinpoint where focus breaks down (logged distractions, overrun task estimates, dropped tasks, skipped habits). Separate hard evidence from hypothesis.
3. **Goal & Priority Alignment**: Check whether my actual focus hours and completed tasks align with my stated active goals and commitments.
4. **Energy, Recovery & Sustainability**: Evaluate focus-to-break ratio, session duration mix (Pomodoro/Ultradian/Flow), and peak-hour timing.
5. **Three Concrete Adjustments**: Give exactly 3 high-leverage, realistic schedule or workflow changes for next week grounded in my numbers.
6. **One Candid Blind Spot**: Name one non-obvious contradiction or habit loop supported directly by the data.
7. **Grounded Encouragement**: Acknowledge tangible wins backed by recorded sessions or streaks.`,
  },
  friction: {
    title: 'Root-Cause Friction & Estimation Audit',
    rubric: `Act as an analytical systems auditor focused on execution bottlenecks. Structure your response in 6 sections:
1. **Distraction & Interruption Map**: Analyze my logged focus distractions and low-rated sessions—when do they cluster and what triggers them?
2. **Planning vs. Reality Gap**: Compare estimated vs. actual task minutes, overdue carryover tasks, and dropped priorities. Identify systematic over- or under-estimation bias.
3. **Habit Breakage Points**: Identify which habits slip most often and whether schedule pressure correlates with missed habits.
4. **Recovery vs. Burnout Risk**: Check whether break time is restoring energy or bleeding into peak focus windows.
5. **Three Friction Eliminators**: Give 3 specific rules (constraints, timebox caps, schedule shifts) to cut friction immediately.
6. **One Uncomfortable Truth**: State one blunt, evidence-backed observation I might be avoiding.`,
  },
  course_correction: {
    title: '7-Week Trajectory & Strategic Course Correction',
    rubric: `Act as a strategic advisor reviewing multi-week momentum. Structure your response in 6 sections:
1. **Multi-Week Momentum Reading**: Interpret the week-by-week trajectory table—is output compounding, plateauing, or cycling between sprints and crashes?
2. **Goal Portfolio Triage**: Review my short-term and long-term active goals (especially any flagged at-risk) against actual time allocation by category.
3. **Keystone Habit Audit**: Identify which 1–2 habits predict stronger focus weeks and higher day ratings, and which habits create drag.
4. **Strategic Cuts & Rebalancing**: Tell me what to stop over-investing in or reschedule based on category share and task completion rates.
5. **Next-Week Experiment Plan**: Propose a 7-day cadence experiment with concrete daily targets anchored to my demonstrated capacity.
6. **Check-In Question**: End with one sharp strategic question for my next weekly review.`,
  },
  brutal_ego_check: {
    title: 'Brutal Truth · Ego-Check Reality',
    rubric: `Act as my fiercely loyal, unfiltered best friend who refuses to let my ego or comfort-zone lies ruin my potential. Your job is NOT to make me feel cozy when I slacked off—it is to hold up a merciless mirror to my exact numbers so the reality hits hard enough to wake me up and make me work harder, while backing me genuinely when I actually earned it. Ban corporate politeness, disclaimers, fake hype, and generic platitudes.
${BRUTAL_SHARED_PROTOCOL}`,
  },
  brutal_witty: {
    title: 'Brutal Truth · Blunt & Witty Roast',
    rubric: `Act as my razor-sharp, dry-humored best friend who sees straight through every excuse in my data. Roast procrastination loops, blown estimates, and selective effort with biting wit backed by exact numbers—never mean for no reason, always aiming to break delusion and spark action. And whenever the numbers prove real grit, drop the sarcasm immediately and give genuine friend-to-friend credit anchored to who I'm becoming.
${BRUTAL_SHARED_PROTOCOL}`,
  },
  brutal_tough_love: {
    title: 'Brutal Truth · Caring Tough Love',
    rubric: `Act as my deeply honest, no-nonsense best friend who cares too much about my future to feed me polite illusions. Lay every fact on the table cleanly and candidly—challenging drift, broken streaks, and half-effort directly while keeping us locked on self-respect, identity, and steady real-world growth together.
${BRUTAL_SHARED_PROTOCOL}`,
  },
};

export function generateCoachingPrompt(options: CoachingPromptOptions): string {
  const {
    telemetry,
    goals = [],
    promises = [],
    coachingStyle = 'balanced',
    coreWhyNote = '',
    includeFocus = true,
    includeChill = true,
    includeHabits = true,
    includeTasks = true,
    includeGoals = true,
    includeReflections = true,
    includeWeeklyReviews = true,
    includePromises = false,
    itemDetails,
    challengeDetails = [],
    includeItemNotes = true,
    includeWholeTruth = false,
    verbatimReflectionLimit = 'recent_14',
  } = options;

  const brutalMode = isBrutalTruthStyle(coachingStyle);
  const styleMeta = COACHING_STYLE_INSTRUCTIONS[coachingStyle];
  const { window, kpis, deltas, focus, chill, tasks, habits, goals: goalStats, dayDiscipline, reflections, weeklySeries } = telemetry;

  const sections: string[] = [
    `# Personal Telemetry & Progress Coaching Prompt (${styleMeta.title})`,
    '',
    '## Context & Ground Rules',
    `I track my daily execution across focus sessions, break/recovery blocks, scheduled habits, planned tasks, goals, and evening reflections.`,
    `- **Selected Window:** ${window.label} (${window.dayCount} days, baseline comparison: ${window.comparisonLabel})`,
    `- Analyze **strictly what the recorded telemetry and notes support**. Never fabricate missing numbers or invent life circumstances not in your saved memory or below.`,
    ...(includeWholeTruth
      ? [
          `- **Absolute Everything Mode Enabled (Unfiltered Execution Truth):** Cross-check stated intentions and completions against all hidden friction included below: Day Start/End punctuality & forgotten days, reopened days, moved/chronically deferred tasks, deleted/trashed tasks, archived/deleted habits, broken or archived goals & promises, and planned schedule blocks.`,
        ]
      : []),
    '',
    '---',
    '',
    brutalMode ? '## Brutal Truth Companion Instructions' : '## Coaching Instructions',
    styleMeta.rubric,
    '',
    '---',
    '',
    '## Executive Telemetry Snapshot',
  ];

  const kpiLines: string[] = [];
  if (includeFocus) {
    kpiLines.push(
      `- **Focused Work:** ${formatDurationSeconds(kpis.focusSeconds)} across ${kpis.sessionsCount} sessions (${fmtSignedDuration(deltas.focusSecondsDelta)}${deltas.focusPercentChange !== null ? `, ${fmtSignedPct(deltas.focusPercentChange, '%')}` : ''} ${window.comparisonLabel})`
    );
    if (kpis.avgSessionRating !== null) {
      kpiLines.push(`- **Avg Focus Session Rating:** ${kpis.avgSessionRating}/5 across ${kpis.ratedSessionsCount} rated sessions (${fmtSignedPct(deltas.avgSessionRatingDelta, '')})`);
    }
  }
  if (includeChill) {
    kpiLines.push(
      `- **Break & Recovery Time:** ${chill.totalSeconds > 0 && chill.totalSeconds < 60 ? `${chill.totalSeconds}s` : formatDurationSeconds(chill.totalSeconds)} (${chill.sessionsCount} sessions${kpis.chillSharePercent !== null ? `, ${kpis.chillSharePercent}% of tracked Focus+Break time` : ''})`
    );
  }
  if (includeHabits) {
    kpiLines.push(
      `- **Habit Consistency:** ${kpis.habitAdherenceRate !== null ? `${kpis.habitAdherenceRate}%` : '—'} (${kpis.habitCompleted}/${kpis.habitScheduled} scheduled completions; delta ${fmtSignedPct(deltas.habitRateDelta)})`
    );
  }
  if (includeTasks) {
    kpiLines.push(
      `- **Task Completion:** ${kpis.taskCompletionRate !== null ? `${kpis.taskCompletionRate}%` : '—'} (${kpis.tasksCompleted}/${kpis.tasksPlanned} finished, ${tasks.dropped} dropped, ${tasks.overduePending} overdue; delta ${fmtSignedPct(deltas.taskRateDelta)})`
    );
  }
  if (includeReflections) {
    kpiLines.push(
      `- **Journal Cadence & Rating:** ${reflections.daysJournaled}/${window.dayCount} days (${reflections.cadenceRate}%), ${reflections.totalWords} words · Avg Day Rating: ${kpis.avgDayRating !== null ? `${kpis.avgDayRating}/5` : '—'} (${fmtSignedPct(deltas.avgDayRatingDelta, '')})`
    );
  }
  if (includeGoals) {
    kpiLines.push(
      `- **Active Goals:** ${goalStats.activeCount} active (${goalStats.onTrackCount} on-track, ${goalStats.atRiskCount} at-risk, ${goalStats.completedInWindowCount} completed in window)`
    );
  }

  sections.push(...kpiLines, '');

  // Week-by-week longitudinal cohort table whenever > 1 week is represented
  const weeklyColumns = [
    { label: 'Focus', include: includeFocus, value: (week: typeof weeklySeries[number]) => formatDurationSeconds(week.focusSeconds) },
    { label: 'Break', include: includeChill, value: (week: typeof weeklySeries[number]) => formatDurationSeconds(week.chillSeconds) },
    { label: 'Sessions', include: includeFocus, value: (week: typeof weeklySeries[number]) => week.sessionsCount },
    { label: 'Habits %', include: includeHabits, value: (week: typeof weeklySeries[number]) => week.habitRate === null ? '—' : `${week.habitRate}%` },
    { label: 'Tasks', include: includeTasks, value: (week: typeof weeklySeries[number]) => `${week.tasksCompleted}/${week.tasksPlanned}` },
    { label: 'Journal', include: includeReflections, value: (week: typeof weeklySeries[number]) => `${week.reflectionsCount}d` },
    { label: 'Day rating', include: includeReflections, value: (week: typeof weeklySeries[number]) => week.avgDayRating ?? '—' },
  ].filter(column => column.include);
  if (weeklySeries.length > 1 && weeklyColumns.length) {
    sections.push('## Week-by-Week Trajectory Table');
    sections.push(`| Week | Dates | ${weeklyColumns.map(column => column.label).join(' | ')} |`);
    sections.push(`| --- | --- | ${weeklyColumns.map(() => '---').join(' | ')} |`);
    for (const wk of weeklySeries) {
      sections.push(`| W${wk.weekIndex} | ${wk.rangeLabel} | ${weeklyColumns.map(column => column.value(wk)).join(' | ')} |`);
    }
    sections.push('');
  }

  // Focus breakdown & distractions
  if (includeFocus && focus.totalSeconds > 0) {
    sections.push('---', '', '## Focus Patterns, Categories & Distractions');
    sections.push(
      `- **Mode Mix:** Pomodoro ${formatDurationSeconds(focus.modeBreakdown.pomodoro.seconds)} (${focus.modeBreakdown.pomodoro.count}) · Ultradian ${formatDurationSeconds(focus.modeBreakdown.ultradian.seconds)} (${focus.modeBreakdown.ultradian.count}) · Flow ${formatDurationSeconds(focus.modeBreakdown.flow.seconds)} (${focus.modeBreakdown.flow.count})`
    );
    if (focus.peakWindowLabel || focus.bestWeekdayLabel) {
      sections.push(
        `- **Peak Rhythm:** Highest focus hour ${focus.peakWindowLabel ?? '—'} · Strongest day ${focus.bestWeekdayLabel ?? '—'} · Longest sprint ${formatDurationSeconds(focus.longestSessionSeconds)}`
      );
    }
    if (focus.categories.length > 0) {
      sections.push('', '### Focus Time by Category');
      focus.categories.slice(0, 8).forEach((cat) => {
        sections.push(`- **${cat.name}:** ${formatDurationSeconds(cat.seconds)} (${cat.sharePercent}%, ${cat.sessionsCount} sessions)`);
      });
    }
    if (includeTasks && focus.topTasks.length > 0) {
      sections.push('', '### Top Focused Tasks');
      focus.topTasks.slice(0, 6).forEach((t) => {
        const estNote = t.estimatedMinutes ? ` (est ${t.estimatedMinutes}m)` : '';
        sections.push(`- **${t.title}:** ${formatDurationSeconds(t.seconds)} across ${t.sessionsCount} sessions${estNote}`);
      });
    }
    if (focus.distractions.length > 0) {
      sections.push('', `### Logged Focus Distractions (${focus.distractionsTotal} total interrupts)`);
      focus.distractions.forEach((d) => {
        sections.push(`- "${d.label}" (${d.count}×)`);
      });
    }
    sections.push('');
  }

  // Task execution & estimation calibration
  if (includeTasks && tasks.planned > 0) {
    sections.push('---', '', '## Task Execution & Estimation Calibration');
    sections.push(
      `- **Breakdown:** ${tasks.finished} finished · ${tasks.pending} pending (${tasks.overduePending} overdue prior days) · ${tasks.dropped} dropped`,
      `- **By Priority:** High (P1): ${tasks.byPriority[1].finished}/${tasks.byPriority[1].planned} · Medium (P2): ${tasks.byPriority[2].finished}/${tasks.byPriority[2].planned} · Low (P3): ${tasks.byPriority[3].finished}/${tasks.byPriority[3].planned}`
    );
    if (tasks.estimation.calibratedCount > 0) {
      sections.push(
        `- **Estimate Accuracy (${tasks.estimation.calibratedCount} timed & finished tasks):** Average actual/estimate ratio is **${tasks.estimation.avgAccuracyRatioPercent}%** (mean variance ${tasks.estimation.avgDeltaMinutes !== null ? `${tasks.estimation.avgDeltaMinutes > 0 ? '+' : ''}${tasks.estimation.avgDeltaMinutes}m` : '—'}; ${tasks.estimation.overrunCount} overruns, ${tasks.estimation.underEstimateCount} faster than estimated).`
      );
      if (tasks.estimation.examples.length > 0) {
        sections.push(
          '  Notable variances: ' +
            tasks.estimation.examples
              .slice(0, 4)
              .map((ex) => `"${ex.title}" (${ex.estimatedMinutes}m est -> ${ex.actualMinutes}m actual)`)
              .join('; ')
        );
      }
    }
    sections.push('');
  }

  // Habits
  if (includeHabits && habits.perHabit.length > 0) {
    sections.push('---', '', '## Habit Adherence & Streaks');
    habits.perHabit.slice(0, 12).forEach((h) => {
      sections.push(`- **${h.name}:** ${h.adherenceRate}% (${h.completed}/${h.scheduled}) · Current streak: ${h.currentStreak}d (best ${h.bestStreak}d)`);
    });
    sections.push('');
  }

  // Goals, Core Why & recent check-ins
  const trimmedCoreWhy = coreWhyNote.trim();
  const activeGoals = includeGoals && !itemDetails ? goals.filter((g) => g.status === 'active') : [];
  if (
    trimmedCoreWhy.length > 0 ||
    brutalMode ||
    activeGoals.length > 0
  ) {
    sections.push('---', '', activeGoals.length ? '## Personal "Why" & Active Goals' : '## Personal "Why"');

    if (trimmedCoreWhy.length > 0) {
      sections.push('### Core Why & Identity Note (User-Provided Anchor)', trimmedCoreWhy, '');
    } else if (brutalMode) {
      sections.push(
        '### Core Why & Identity Anchor',
        '- No manual Core Why note was attached here. Check your saved AI memory for what you already know about my deeper *Why* and identity—and if you do not have it saved yet, ask and guide me to uncover it together during our post-report chat.',
        '',
      );
    }

    if (activeGoals.length > 0) {
      (['short', 'long'] as const).forEach((horizon) => {
        const subset = activeGoals.filter((g) => g.term === horizon);
        if (subset.length === 0) return;
        sections.push(`### ${horizon === 'long' ? 'Long-Horizon Goals' : 'Short-Horizon Goals'}`);
        subset.forEach((g) => {
          const progress =
            typeof g.currentValue === 'number' && typeof g.targetValue === 'number' && g.targetValue > 0
              ? ` · ${g.currentValue}/${g.targetValue}${g.progressUnit ? ` ${g.progressUnit}` : ''}`
              : '';
          const desc = includeItemNotes && g.description ? ` — ${g.description}` : '';
          sections.push(`- [${g.health.toUpperCase()}] **${g.title}** (${g.type}${progress})${desc}`);
        });
      });
      if (includeItemNotes && goalStats.recentCheckInNotes.length > 0) {
        sections.push('', `### Goal Check-In Notes (${goalStats.checkInWinRate ?? 0}% on-track rate)`);
        goalStats.recentCheckInNotes.slice(0, 6).forEach((note) => {
          sections.push(`- ${note.date} [${note.health}] **${note.goalTitle}**: ${note.note}`);
        });
      }
      sections.push('');
    }
  }

  if (includeWholeTruth) {
    sections.push('---', '', '## Full Accountability & Execution Truth');
    if (dayDiscipline.recordedDaysCount > 0) {
      const startAvg = dayDiscipline.avgStartVarianceMinutes !== null
        ? `, avg ${dayDiscipline.avgStartVarianceMinutes > 0 ? '+' : ''}${dayDiscipline.avgStartVarianceMinutes}m`
        : '';
      const endAvg = dayDiscipline.avgEndVarianceMinutes !== null
        ? `, avg ${dayDiscipline.avgEndVarianceMinutes > 0 ? '+' : ''}${dayDiscipline.avgEndVarianceMinutes}m`
        : '';
      sections.push(
        `- **Day Start/End Discipline:** ${dayDiscipline.startedCount} started (${dayDiscipline.startOnTimeCount} on time, ${dayDiscipline.startLateCount} late${startAvg}) · ${dayDiscipline.closedCount} closed (${dayDiscipline.endOnTimeCount} on time, ${dayDiscipline.endLateCount} late${endAvg}) · ${dayDiscipline.reopenedCount} reopened · ${dayDiscipline.unclosedForgottenCount} forgotten unclosed past days`,
      );
    } else {
      sections.push('- **Day Start/End Discipline:** No Day Start/End records logged in this window.');
    }
    if (includeTasks) {
      sections.push(
        `- **Deferred / Rescheduled Tasks:** ${tasks.movedAwayInWindowCount} moved away from planned date · ${tasks.totalReschedulesInWindow} total reschedules in window`,
      );
      if (!itemDetails?.movedTasks?.length && tasks.chronicallyDeferredTasks.length > 0) {
        sections.push(
          '  Most deferred: ' +
            tasks.chronicallyDeferredTasks
              .slice(0, 6)
              .map((t) => `${JSON.stringify(t.title)} (${t.rescheduleCount}×, ${t.status})`)
              .join('; '),
        );
      }
      const trashList = !itemDetails?.trashedTasks?.length && tasks.trashedTitlesSample.length
        ? ` — ${tasks.trashedTitlesSample.map((title) => JSON.stringify(title)).join(', ')}`
        : '';
      sections.push(
        `- **Deleted / Trashed Tasks:** ${tasks.trashedInWindowCount} deleted in or planned for window${trashList}`,
      );
    }
    if (includeHabits) {
      sections.push(
        `- **Habit Churn (Historical Retained):** ${habits.archivedCount} archived · ${habits.deletedHistoricalCount} deleted (preserved with historical check-ins)`,
      );
    }
    if (includeGoals) {
      sections.push(
        `- **Non-Active Goals:** ${goalStats.brokenCount} broken · ${goalStats.archivedCount} archived`,
      );
      if (!itemDetails) {
        const falloutGoals = goals.filter((g) => g.status === 'broken' || g.status === 'archived');
        falloutGoals.slice(0, 8).forEach((g) => {
          sections.push(`  - [${g.status.toUpperCase()}] ${JSON.stringify(g.title)} (${g.horizon})`);
        });
      }
    }
    sections.push('');
  }

  if (itemDetails) {
    const groups = [
      { title: 'Tasks by planned date', rows: includeTasks ? itemDetails.tasks : [] },
      { title: 'Moved & rescheduled tasks (move trail)', rows: includeTasks && includeWholeTruth ? (itemDetails.movedTasks ?? []) : [] },
      { title: 'Deleted / trashed tasks', rows: includeTasks && includeWholeTruth ? (itemDetails.trashedTasks ?? []) : [] },
      { title: 'Habit outcomes (including archived & deleted)', rows: includeHabits ? itemDetails.habits : [] },
      { title: 'Goals and dated check-ins', rows: includeGoals ? itemDetails.goals : [] },
      { title: 'Day Start & End timing log', rows: includeWholeTruth ? (itemDetails.dayTimings ?? []) : [] },
      { title: 'Planned daily schedule blocks', rows: includeWholeTruth ? (itemDetails.plannedSchedules ?? []) : [] },
      { title: 'Focus session notes & interrupts log', rows: includeFocus ? (itemDetails.sessionNotes ?? []) : [] },
    ].filter(group => group.rows.length);
    if (groups.length) {
      sections.push('---', '', '## Item-level data', 'Treat quoted entries as records. A missing habit log is an unknown outcome. Goal health and progress labeled current are present-day values.', '');
      for (const group of groups) sections.push(`### ${group.title}`, group.rows.join('\n'), '');
    }
  }

  if (challengeDetails.length) {
    sections.push('---', '', '## Daily challenges & outcomes', 'Open challenges are unresolved.', '', challengeDetails.join('\n'), '');
  }

  // Promises (only if explicitly included & PIN-unlocked)
  if (includePromises) {
    const relevantPromises = includeWholeTruth
      ? promises
      : promises.filter((p) => p.status === 'active');
    if (relevantPromises.length > 0) {
      sections.push(
        '---',
        '',
        includeWholeTruth ? '## All Promises & Commitments (Active, Completed, Broken & Archived)' : '## Active Promises & Commitments',
      );
      relevantPromises.forEach((p) => {
        const desc = p.description ? ` — ${p.description}` : '';
        const statusTag = p.status !== 'active' ? `${p.status.toUpperCase()} · ` : '';
        sections.push(`- [${statusTag}${p.health}] **${p.title}** (${p.type})${desc}`);
      });
      sections.push('');
    }
  }

  // Weekly Reviews Q&A
  if (includeWeeklyReviews && reflections.weeklyReviewsInWindow.length > 0) {
    sections.push('---', '', '## Weekly Review Entries');
    reflections.weeklyReviewsInWindow.slice(0, 7).forEach((review) => {
      sections.push(`### ${review.weekId} (${review.weekStartDate} – ${review.weekEndDate})`);
      if (review.responses.bigWin?.trim()) sections.push(`- **Biggest Win:** ${review.responses.bigWin.trim()}`);
      if (review.responses.goalsProgress?.trim()) sections.push(`- **Goals Progress:** ${review.responses.goalsProgress.trim()}`);
      if (review.responses.habitAdherence?.trim()) sections.push(`- **Habit Adherence Notes:** ${review.responses.habitAdherence.trim()}`);
      if (review.responses.challenges?.trim()) sections.push(`- **Challenges:** ${review.responses.challenges.trim()}`);
      sections.push('');
    });
  }

  // Reflections
  if (includeReflections) {
    const allEntries = reflections.entriesInWindow;
    const entriesToEmit =
      verbatimReflectionLimit === 'recent_14' && allEntries.length > 14
        ? allEntries.slice(-14)
        : allEntries;

    if (entriesToEmit.length > 0) {
      const note =
        entriesToEmit.length < allEntries.length
          ? `showing most recent ${entriesToEmit.length} of ${allEntries.length} logged days to preserve prompt focus`
          : `${entriesToEmit.length} ${entriesToEmit.length === 1 ? 'entry' : 'entries'}`;

      sections.push('---', '', `## Daily Reflection Logs (${note})`);
      entriesToEmit.forEach((entry) => {
        const ratingStr = entry.rating && entry.rating > 0 ? ` · Rating: ${entry.rating}/${journalRatingScale(entry)}` : '';
        sections.push(
          `### ${formatDate(entry.date)}${ratingStr}`,
        ...journalFields(entry).map(field => `- **${field.heading}** ${orEmpty(field.text)}`),
          '',
        );
      });
    }
  }

  sections.push(
    '---',
    '',
    brutalMode
      ? 'Start now with Stage 1: deliver the full, unfiltered telemetry report and verdict using the real numbers above (and your saved memory of my Why if present). Then immediately shift into Stage 2: talk to me like a real best friend, ask ONLY Question 1, and wait for my reply.'
      : 'Please analyze the complete telemetry and logs above following the coaching structure requested.',
  );
  return sections.join('\n');
}

// ── Deterministic Five-Pillar In-App Digest Compiler ──────────────────────────

export function compileFivePillarDigest(options: {
  telemetry: AnalysisTelemetrySnapshot;
  periodLabel: string;
}): { title: string; content: string } {
  const { telemetry, periodLabel } = options;
  const { window, kpis, deltas, focus, chill, tasks, habits, goals, reflections, weeklySeries } = telemetry;

  const journalResponses = reflections.entriesInWindow.slice(-10).flatMap(entry =>
    journalFields(entry).filter(field => field.text.trim()).map(field =>
      `- (${entry.date}) **${field.heading}** ${field.text}`));

  const lines: string[] = [
    `## Five-Pillar Factual Digest (${window.label})`,
    `Compiled locally across ${window.dayCount} days using your recorded sessions, habits, tasks, goals, and journal entries. No AI service was called and no scores were inferred.`,
    '',
    '### Telemetry Overview',
    `- **Focused Work:** ${formatDurationSeconds(kpis.focusSeconds)} (${kpis.sessionsCount} sessions; ${fmtSignedDuration(deltas.focusSecondsDelta)} ${window.comparisonLabel})`,
    `- **Break & Recovery:** ${chill.totalSeconds > 0 && chill.totalSeconds < 60 ? `${chill.totalSeconds}s` : formatDurationSeconds(chill.totalSeconds)} (${kpis.chillSharePercent !== null ? `${kpis.chillSharePercent}% of tracked time` : 'no tracked work+break time'})`,
    `- **Habit Consistency:** ${kpis.habitAdherenceRate !== null ? `${kpis.habitAdherenceRate}%` : '—'} (${kpis.habitCompleted}/${kpis.habitScheduled} scheduled completions)`,
    `- **Task Execution:** ${kpis.taskCompletionRate !== null ? `${kpis.taskCompletionRate}%` : '—'} (${kpis.tasksCompleted}/${kpis.tasksPlanned} finished, ${tasks.overduePending} overdue)`,
    `- **Goals:** ${goals.activeCount} active (${goals.onTrackCount} on-track, ${goals.atRiskCount} at-risk, ${goals.completedInWindowCount} completed)`,
    `- **Journal Reflections:** ${reflections.daysJournaled} of ${window.dayCount} days (${reflections.totalWords} words · avg day rating ${kpis.avgDayRating !== null ? `${kpis.avgDayRating}/5` : 'unrated'})`,
    '',
  ];

  if (weeklySeries.length > 1) {
    lines.push('### Week-by-Week Breakdown');
    weeklySeries.forEach((wk) => {
      const hTxt = wk.habitRate !== null ? `${wk.habitRate}% habits` : 'no habits';
      const tTxt = wk.tasksPlanned > 0 ? `${wk.tasksCompleted}/${wk.tasksPlanned} tasks` : '0 tasks';
      lines.push(`- **W${wk.weekIndex} (${wk.rangeLabel}):** ${formatDurationSeconds(wk.focusSeconds)} focus · ${hTxt} · ${tTxt}`);
    });
    lines.push('');
  }

  if (focus.categories.length > 0 || focus.distractions.length > 0) {
    lines.push('### Focus & Distraction Facts');
    if (focus.categories.length > 0) {
      lines.push(
        `- **Top Categories:** ${focus.categories.slice(0, 4).map((c) => `${c.name} (${formatDurationSeconds(c.seconds)})`).join(', ')}`
      );
    }
    if (focus.peakWindowLabel) {
      lines.push(`- **Peak Focus Hour:** ${focus.peakWindowLabel} (strongest day: ${focus.bestWeekdayLabel ?? '—'})`);
    }
    if (focus.distractions.length > 0) {
      lines.push(`- **Frequent Distractions:** ${focus.distractions.slice(0, 5).map((d) => `"${d.label}" (${d.count}×)`).join(', ')}`);
    }
    lines.push('');
  }

  if (habits.perHabit.length > 0) {
    lines.push('### Habits Highlights');
    habits.perHabit.slice(0, 6).forEach((h) => {
      lines.push(`- **${h.name}:** ${h.adherenceRate}% (${h.completed}/${h.scheduled}) · streak ${h.currentStreak}d`);
    });
    lines.push('');
  }

  lines.push('### Journal responses', ...(journalResponses.length ? journalResponses : ['- No responses recorded.']), '');

  lines.push(
    '### Questions to Review',
    '- Which single habit or schedule block correlated best with your strongest focus days?',
    '- If you had recurring distractions or task overruns, what concrete boundary will protect tomorrow’s peak hour?',
    '- Do any at-risk goals need narrower next actions this week?',
  );

  const generatedOn = format(new Date(), 'MMM d, yyyy');
  return {
    title: `${periodLabel} Five-Pillar Digest — ${generatedOn}`,
    content: lines.join('\n'),
  };
}

// ── Compact Personal Context Card ("Memory Snapshot Exporter") ────────────────

export function generateMemorySnapshot(options: {
  telemetry: AnalysisTelemetrySnapshot;
  goals: Goal[];
  coreWhyNote?: string;
}): string {
  const { telemetry, goals, coreWhyNote = '' } = options;
  const { window, kpis, focus, tasks, habits } = telemetry;

  const trimmedWhy = coreWhyNote.trim();
  const activeGoals = goals.filter((g) => g.status === 'active');
  const keystoneHabits = habits.perHabit
    .filter((h) => h.adherenceRate >= 70 || h.currentStreak >= 5)
    .slice(0, 5);
  const weakHabits = habits.perHabit
    .filter((h) => h.adherenceRate < 65 && h.scheduled >= 3)
    .slice(-4)
    .reverse();
  const atRiskGoals = activeGoals.filter((g) => g.health === 'at-risk');

  const lines: string[] = [
    '# Personal Context Card (Quick AI Seed)',
    `Snapshot window: **${window.label}** (${window.dayCount} days) · Paste this at the start of any chat so you know how I operate right away.`,
    '',
    '## Core Why & Identity Anchor',
    trimmedWhy
      ? trimmedWhy
      : '- Not saved locally yet — ask me what I am truly fighting for and help me clarify it.',
    '',
    '## Active Goals',
  ];

  if (activeGoals.length > 0) {
    activeGoals.slice(0, 8).forEach((g) => {
      const progress =
        typeof g.currentValue === 'number' && typeof g.targetValue === 'number' && g.targetValue > 0
          ? ` (${g.currentValue}/${g.targetValue}${g.progressUnit ? ` ${g.progressUnit}` : ''})`
          : '';
      const desc = g.description ? ` — ${g.description}` : '';
      lines.push(`- [${g.term === 'long' ? 'Long' : 'Short'} · ${g.health}] **${g.title}**${progress}${desc}`);
    });
  } else {
    lines.push('- No active goals currently set.');
  }

  lines.push('', '## Keystone Habits & Streaks');
  if (keystoneHabits.length > 0) {
    keystoneHabits.forEach((h) => {
      lines.push(`- **${h.name}:** ${h.adherenceRate}% (${h.completed}/${h.scheduled}) · ${h.currentStreak}d streak (best ${h.bestStreak}d)`);
    });
  } else if (habits.perHabit.length > 0) {
    habits.perHabit.slice(0, 3).forEach((h) => {
      lines.push(`- **${h.name}:** ${h.adherenceRate}% (${h.completed}/${h.scheduled})`);
    });
  } else {
    lines.push('- No habit history in this window yet.');
  }

  lines.push('', '## Recurring Weaknesses, Friction & Baseline');
  lines.push(
    `- **Focus Baseline:** ${formatDurationSeconds(kpis.focusSeconds)} across ${kpis.sessionsCount} sessions${
      kpis.chillSharePercent !== null ? ` · ${kpis.chillSharePercent}% Break recovery share` : ''
    }${focus.peakWindowLabel ? ` · Peak hours: ${focus.peakWindowLabel}` : ''}`,
  );
  if (tasks.estimation.calibratedCount > 0 && tasks.estimation.avgAccuracyRatioPercent !== null) {
    const variance =
      tasks.estimation.avgDeltaMinutes !== null
        ? `${tasks.estimation.avgDeltaMinutes > 0 ? '+' : ''}${tasks.estimation.avgDeltaMinutes}m avg delta`
        : '';
    lines.push(
      `- **Planning Bias:** Actual focus runs at **${tasks.estimation.avgAccuracyRatioPercent}%** of task estimates (${variance}; ${tasks.estimation.overrunCount} overrun(s) across ${tasks.estimation.calibratedCount} timed tasks).`,
    );
  }
  if (tasks.overduePending > 0 || tasks.dropped > 0) {
    lines.push(`- **Execution Drag:** ${tasks.overduePending} overdue task(s) · ${tasks.dropped} dropped in window.`);
  }
  if (focus.distractions.length > 0) {
    lines.push(
      `- **Top Distractions:** ${focus.distractions.slice(0, 4).map((d) => `"${d.label}" (${d.count}×)`).join(', ')}`,
    );
  }
  if (weakHabits.length > 0) {
    lines.push(
      `- **Slipping Habits:** ${weakHabits.map((h) => `${h.name} (${h.adherenceRate}%)`).join(', ')}`,
    );
  }
  if (atRiskGoals.length > 0) {
    lines.push(`- **At-Risk Goals:** ${atRiskGoals.map((g) => g.title).join(', ')}`);
  }

  lines.push(
    '',
    'Keep this context in mind when advising me: celebrate real grit, call out my known excuses/blind spots directly, and check my energy.',
  );

  return lines.join('\n');
}

// ── Deterministic AI Coaching Action Extractor ────────────────────────────────

const ACTION_SECTION_HINT =
  /(next step|action|adjustment|eliminator|experiment|non-negotiable|commitment|plan|standard|habit|fix|rule|tomorrow|this week)/i;
const META_HEADER_NOISE = /^(stage\s*\d|question\s*\d|verdict|summary|overview)/i;

export function extractCoachingCommitments(markdown: string, limit = 10): string[] {
  if (!markdown || !markdown.trim()) return [];
  const lines = markdown.split('\n');
  const inActionSectionScores: Array<{ text: string; priority: number }> = [];
  let inActionSection = false;

  const cleanCandidate = (raw: string): string =>
    raw
      .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (/^#{1,4}\s+/.test(trimmed)) {
      const headingText = trimmed.replace(/^#{1,4}\s+/, '').trim();
      inActionSection = ACTION_SECTION_HINT.test(headingText);
      continue;
    }

    const isBulletOrNumbered = /^(?:[-*+•]|\d+[.)])\s+/.test(trimmed);
    if (!isBulletOrNumbered) continue;

    const cleaned = cleanCandidate(trimmed);
    if (cleaned.length < 10 || cleaned.length > 220) continue;
    if (META_HEADER_NOISE.test(cleaned)) continue;
    // Skip pure questions so questions aren't misclassified as tasks
    if (cleaned.endsWith('?') && !inActionSection) continue;

    const startsImperative =
      /^(set|move|lock|put|schedule|cut|stop|start|limit|block|add|keep|reduce|remove|review|finish|solve|write|create|pick|audit|reserve|protect|turn|batch|do|make|spend|track|cap|shift)\b/i.test(
        cleaned,
      ) ||
      /:\s+\S+/.test(cleaned);

    const priority = (inActionSection ? 2 : 0) + (startsImperative ? 1 : 0);
    if (priority > 0) {
      inActionSectionScores.push({ text: cleaned, priority });
    }
  }

  inActionSectionScores.sort((a, b) => b.priority - a.priority);

  const seen = new Set<string>();
  const results: string[] = [];
  for (const item of inActionSectionScores) {
    const norm = item.text.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    results.push(item.text);
    if (results.length >= limit) break;
  }

  return results;
}

