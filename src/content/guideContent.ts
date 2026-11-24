import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  Timer,
  Sliders,
  Archive,
  Target,
  Orbit,
  Heart,
  CalendarDays,
  ListChecks,
  Repeat,
  BarChart3,
  Dice5,
  Trophy,
} from "lucide-react";

export interface GuideTip {
  /** Short, punchy heading for a single tip inside the deep-dive. */
  title: string;
  /** 1-3 sentences explaining the tip and, where relevant, the reasoning/science behind it. */
  body: string;
}

export interface GuideSection {
  /** Stable id, also used for deep-linking (#id) and search matching. */
  id: string;
  /** Tab label as it appears in the navbar. */
  tabLabel: string;
  /** Route the tab lives at. */
  href: string;
  icon: LucideIcon;
  /** One-line summary shown before expanding — answers "what is this for?" */
  shortDescription: string;
  /** Slightly longer framing shown at the top of the expanded panel. */
  overview: string;
  /** The best-practice / science-backed deep dive, broken into scannable tips. */
  tips: GuideTip[];
}

export const GETTING_STARTED_STEPS: { title: string; description: string }[] = [
  {
    title: "Set your goals first",
    description:
      "Head to Goals and add your top 2-4 goals before anything else. Every other tab in karmyatra. — Promises, Tracker, Analysis — works best when it can be traced back to something you actually care about.",
  },
  {
    title: "Build one day template",
    description:
      "In Planner, lay out a simple day: a few time segments (Morning, Focus, Evening) and 2-3 habits per segment. Don't over-design it on day one — a rough draft you'll actually follow beats a perfect one you won't.",
  },
  {
    title: "Log today, tonight",
    description:
      "Before bed, open Today and write your first reflection: what went wrong, what you're proud of, one thing to improve. This single nightly habit is what feeds Analysis, Trophies, and Flashback later.",
  },
  {
    title: "Check in weekly",
    description:
      "Once you have 5-7 days logged, run a Weekly Analysis. This is where karmyatra. starts showing you patterns you can't see day-to-day — that's the real payoff.",
  },
];

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: "kaalchakra", tabLabel: "Goals · Calendar", href: "/goals?tab=calendar", icon: Orbit,
    shortDescription: "See your goals in the days ahead, then deliberately close today.",
    overview: "Open Calendar inside Goals to link your existing goals to a continuous month calendar. Select one goal or see them together, pin your main countdown, and make room for short events. Switch back to Wall to manage your goals.",
    tips: [
      { title: "A deadline stays connected", body: "Link existing goals and set their dates in Manage goal links. Changing a deadline updates Goals and every Goal Calendar view. Pin a goal to make its countdown the main one in All linked goals." },
      { title: "A cross is your choice", body: "Open Review today, then choose Cross today or drag the cross onto today if you want to mark it. Remove cross undoes that choice before saving. Close day saves your review either way; opening or saving a review never adds a cross automatically." },
      { title: "Open with your keyboard", body: "Press G then L to open the Calendar view in Goals, or G then G for the Wall. Find these in keyboard shortcut help or change their bindings in Settings." },
      { title: "Reflect, expand, return", body: "After journaling, use the compact calendar or expand it into a spotlight. Return to review keeps your journal, task choices, selected goal, and calendar position. Only today accepts the crossing ritual; past reflections remain available." },
      { title: "An evidence-informed practice", body: "Inspired by Don’t Break the Chain (the Seinfeld strategy) and Life Calendars. Research supports monitoring goal progress, while this particular gesture and countdown are a reflection practice rather than an independently proven intervention. Open About in Goal Calendar for sources." },
    ],
  },
  {
    id: "today",
    tabLabel: "Today",
    href: "/",
    icon: BookOpen,
    shortDescription:
      "Your nightly reflection — what went wrong, what went right, and what you'll improve tomorrow.",
    overview:
      "Today is the daily journal at the center of karmyatra. Every other feature — Analysis, Trophies, Flashback — is built on top of what you log here, so it's worth doing well rather than fast.",
    tips: [
      {
        title: "Write it the same time every night",
        body: "Habit strength comes from consistent timing far more than duration. Anchor your reflection to an existing routine — right after brushing your teeth, right before you plug in your phone — so it becomes automatic within 2-3 weeks instead of something you have to remember.",
      },
      {
        title: "Be specific, not general",
        body: "\"Had an unproductive day\" gives Analysis little to work with. \"Kept switching between tasks instead of finishing one\" reveals a useful pattern. Specific entries lead to sharper weekly and monthly reports.",
      },
      {
        title: "Use the late-night toggle honestly",
        body: "If you're logging between midnight and 4am, the Today/Yesterday switch lets you correctly log for the day that just ended. Night owls should use this rather than journaling under the wrong date — it keeps your streaks and analysis accurate.",
      },
      {
        title: "Don't skip the hard days",
        body: "The days you're most tempted to skip logging are usually the most data-rich. Research on reflective practice (Kolb's experiential learning cycle) shows that reflection after setbacks — not just wins — is what actually drives behavior change.",
      },
    ],
  },
  {
    id: "accomplishments",
    tabLabel: "Archive",
    href: "/accomplishments",
    icon: Archive,
    shortDescription:
      "A searchable history of every past reflection, so nothing you've written just disappears into the void.",
    overview:
      "Archive is where all your Today entries live once the day has passed. Think of it less as storage and more as a searchable memory of your own effort.",
    tips: [
      {
        title: "Star your best entries",
        body: "Mark reflections that capture a real breakthrough — a new approach that clicked, a mindset shift — as favorites. Future-you, three months in, will want to re-read exactly these on a low-motivation day.",
      },
      {
        title: "Search before you repeat a mistake",
        body: "Before starting a new topic or facing a familiar low-motivation slump, search Archive for similar past entries. If you've already diagnosed the same problem once, you'll solve it faster the second time.",
      },
      {
        title: "Review, don't just browse",
        body: "Scrolling Archive passively feels productive but changes little. Pull up entries with a question in mind — \"When did I last feel this stuck?\" — so the review has a specific job to do.",
      },
    ],
  },
  {
    id: "goals",
    tabLabel: "Goals",
    href: "/goals",
    icon: Target,
    shortDescription:
      "The goal pyramid — your big-picture 'why', kept visible so daily grind stays connected to long-term purpose.",
    overview:
      "Goals holds the small number of things that actually matter — your rank target, your reason for the discipline. Every habit and task in the app should trace back to something here, even loosely.",
    tips: [
      {
        title: "Keep it to 3-5 goals, max",
        body: "Goal-setting research consistently shows that too many active goals dilutes attention and follow-through. A short, sharp list you actually look at beats a long one you tune out.",
      },
      {
        title: "Write goals as outcomes, not tasks",
        body: "\"Build a sustainable creative career\" belongs in Goals. \"Draft the project proposal\" belongs in Tasks or Planner. Keep this tab for destinations, not to-dos — it gives daily work direction.",
      },
      {
        title: "Revisit monthly, not daily",
        body: "Goals should feel stable, not something you're constantly rewriting. Check in monthly or after a major milestone to see if they still reflect what you want — frequent edits usually mean the goal wasn't concrete enough to begin with.",
      },
    ],
  },
  {
    id: "promises",
    tabLabel: "Promises",
    href: "/promises",
    icon: Heart,
    shortDescription:
      "A private, PIN-locked space for personal commitments you're making to yourself.",
    overview:
      "Promises is deliberately separate and PIN-protected — it's for the commitments that are more personal or sensitive than a habit tracker item, where privacy matters.",
    tips: [
      {
        title: "Use it for identity-level commitments",
        body: "Promises work best for statements like \"I won't lie to myself about how much I studied\" — commitments about who you're trying to be, not just what you're trying to do. Those belong in Tasks or Planner instead.",
      },
      {
        title: "Set your PIN somewhere you won't forget",
        body: "Since this section is locked, choose a PIN you'll actually remember — the privacy is only useful if you can still get back in during a moment that matters.",
      },
      {
        title: "Revisit after breaking one",
        body: "Don't archive a broken promise out of guilt — read it again, and either recommit with a clearer plan or consciously replace it. Self-compassion research shows this response predicts follow-through better than self-criticism does.",
      },
    ],
  },
  {
    id: "habits",
    tabLabel: "Planner",
    href: "/daily-blocks",
    icon: CalendarDays,
    shortDescription:
      "Design your ideal day: time segments, habits inside them, and how you actually want a normal day to look.",
    overview:
      "Planner is where you build the template for a day — segments like Morning or Focus, habits assigned inside each, and how much time and capacity each segment realistically holds.",
    tips: [
      {
        title: "Design around energy, not just time",
        body: "Put your hardest task in the segment where your focus is naturally highest (often morning, for most people), not just the first open slot. Chronotype research shows cognitive performance varies meaningfully across the day — plan with it, not against it.",
      },
      {
        title: "Respect segment capacity",
        body: "The capacity-fill indicator exists to stop you from over-scheduling. A segment that's always overflowing isn't a motivation problem — it's a planning one. Trim it rather than pushing through and building a habit of missing your own plan.",
      },
      {
        title: "Build in a buffer segment",
        body: "One under-scheduled or flexible segment per day absorbs the inevitable overrun — a meeting that runs long, a task that takes longer than planned — without cascading into missed habits for the rest of the day.",
      },
      {
        title: "Use the overnight segment for sleep, deliberately",
        body: "Setting an explicit Sleep block (including ones that span midnight) makes sleep a tracked, intentional part of your day rather than an afterthought — and consistent sleep timing is one of the highest-leverage levers for next-day focus.",
      },
    ],
  },
  {
    id: "tasks",
    tabLabel: "Tasks",
    href: "/tasks",
    icon: ListChecks,
    shortDescription:
      "One-off to-dos tied to a specific segment and day — separate from recurring habits.",
    overview:
      "Tasks is for things that need doing once, not every day — a specific report to finish, a form to submit — slotted into a Planner segment so it doesn't compete for the same time twice.",
    tips: [
      {
        title: "Keep tasks small enough to finish in one sitting",
        body: "\"Finish Thermodynamics\" is a project, not a task. Break it into sittings you can actually complete and check off — completing smaller units more often sustains motivation better than rarely completing large ones.",
      },
      {
        title: "Log duration honestly",
        body: "Tracking how long tasks actually take (versus how long you planned) is the fastest way to fix planning-fallacy — the near-universal tendency to underestimate how long work will take. A few weeks of honest duration logs will make your Planner estimates much more realistic.",
      },
      {
        title: "Link tasks to the right segment",
        body: "A task sitting in the wrong segment either gets crowded out by habits or silently ignored. Place it where you genuinely have open capacity, not just where it conceptually belongs.",
      },
    ],
  },
  {
    id: "habit-tracker",
    tabLabel: "Tracker",
    href: "/habit-tracker",
    icon: Repeat,
    shortDescription:
      "The master list of every habit you've ever created, with full history — check them off, edit, or archive.",
    overview:
      "Tracker is the loop-style view across all your habits at once — useful for seeing streaks and history in one place, independent of any single day's plan.",
    tips: [
      {
        title: "Archive, don't delete, habits you're pausing",
        body: "Archiving keeps the historical streak data intact instead of erasing it. If you pick the habit back up later, you'll be able to see the full pattern rather than starting from a blank slate.",
      },
      {
        title: "Watch for habits that are always skipped",
        body: "A habit sitting at a low completion rate for 2+ weeks is a signal to redesign it, not to feel guilty about it. Usually it means the habit is too big, poorly timed, or not actually tied to a goal you care about — shrink it or move it in Planner.",
      },
      {
        title: "Don't chase streaks at the cost of honesty",
        body: "Marking a habit done when it wasn't defeats the entire point of tracking. A broken streak with accurate data is far more useful than an unbroken one that's lying to you.",
      },
    ],
  },
  {
    id: "analysis",
    tabLabel: "Analysis",
    href: "/analysis",
    icon: BarChart3,
    shortDescription:
      "AI-generated weekly and monthly reports that surface patterns across your reflections and habits.",
    overview:
      "Analysis reads across your logged entries and habit data to generate a report — surfacing trends you're too close to the day-to-day to notice yourself.",
    tips: [
      {
        title: "Generate weekly, read monthly",
        body: "Weekly reports are best for quick correction — catching a bad pattern before it becomes a habit. Monthly reports are better for bigger-picture decisions, like whether your whole Planner template needs restructuring.",
      },
      {
        title: "Feed it more to get more out of it",
        body: "Analysis quality is directly tied to how much detail you put into Today entries. Vague nightly logs produce vague reports; specific ones produce genuinely useful insight.",
      },
      {
        title: "Treat it as a second opinion, not a verdict",
        body: "Use the report to prompt a real reflection, not as an automatic action item. If something in it feels off, that mismatch is itself worth sitting with — it often means the underlying data was incomplete for that stretch.",
      },
    ],
  },
  {
    id: "flashback",
    tabLabel: "Flashback",
    href: "/flashback",
    icon: Dice5,
    shortDescription:
      "Randomly resurfaces an old entry next to today's, so you can see how far you've actually come.",
    overview:
      "Flashback pulls a random past reflection (once you have enough history) and lines it up against today's — a quiet, low-effort way to notice progress that's easy to miss day-to-day.",
    tips: [
      {
        title: "Use it on discouraging days",
        body: "Progress on a long-term goal is close to invisible day-to-day. Pulling up an entry from months ago is often the fastest way to see concretely how much has actually changed — a good move on the days you feel like nothing's working.",
      },
      {
        title: "Let entries build up before relying on it",
        body: "Flashback needs a real backlog of entries to surface something meaningful, so it becomes more valuable the longer you've been using Today consistently — another reason nightly logging pays off later.",
      },
    ],
  },
  {
    id: "trophies",
    tabLabel: "Trophies",
    href: "/trophies",
    icon: Trophy,
    shortDescription:
      "Streaks and milestone badges earned from reflections, goal check-ins, and logged focus.",
    overview:
      "Trophies gamifies the quieter parts of the app — consistency, reflection, follow-through — turning them into visible milestones instead of invisible effort.",
    tips: [
      {
        title: "Let badges reinforce behavior, not define it",
        body: "Trophies work best as a byproduct of good habits, not the target itself. Chasing a badge directly can lead to gaming the system (rushed, low-quality entries just to keep a streak) — use it as encouragement, not the goal.",
      },
      {
        title: "Check it after a rough week",
        body: "It's easy to fixate on one bad week and ignore the larger trend. A quick look at Trophies is often a fast, honest reminder that the broader pattern is still solid, even when the last few days weren't.",
      },
    ],
  },
  {
    id: "focus",
    tabLabel: "Focus",
    href: "/focus",
    icon: Timer,
    shortDescription:
      "Distraction-free Pomodoro, Ultradian, and Break timer workspace with task linking, ambient audio, notes, and session analytics.",
    overview:
      "Focus gives you a dedicated focus and break environment. Link any task directly, layer offline ambient sounds (white, pink, or brown noise and nature soundscapes), jot down distractions in the Parking Lot, and analyze your focus habits in Focus Stats.",
    tips: [
      {
        title: "Match the mode to the cognitive demand",
        body: "Use Pomodoro (25m / 5m) for high-friction problem sets or review sessions. Switch to Ultradian (90m / 20m) for long creative sessions, coding sprints, or in-depth research.",
      },
      {
        title: "Park distractions instead of following them",
        body: "Whenever a random thought strikes ('check email', 'look up a reference'), tap the Distraction Parking Lot, type it in 5 seconds, and return to flow. Your thought is safely saved without breaking focus.",
      },
      {
        title: "Build a mix that works offline",
        body: "The ambient mixer combines white, pink, and brown noise with rain, ocean, summer night, birds, stream, fireplace, and storm. Nature layers are original generated soundscapes bundled for offline use. Set each sound’s dominance and the master volume independently. Deep Focus 1, Deep Focus 2, Mood Refresh, and Sleep / Wind Down are research-informed starting mixes, with individual effects varying. Built-in presets stay unchanged: customize a working mix, then save your own preset. Your presets can be updated, renamed, or deleted; deleting one keeps the current working mix. Focus and Break remember separate mixes across restarts, including offline. Retired experimental tones migrate to silence.",
      },
      {
        title: "Use global shortcuts everywhere",
        body: "Press Shift+F anywhere in karmyatra. to instantly jump to the Focus workspace (and press Shift+F again to jump right back). Inside Focus, use Space to start/pause, S to skip, and E to end early.",
      },
    ],
  },
  {
    id: "settings",
    tabLabel: "Settings",
    href: "/settings",
    icon: Sliders,
    shortDescription:
      "Unified settings hub to customize focus timers, theme, audio preferences, notifications, security PIN, and data backup.",
    overview:
      "The Settings hub gives you granular control over every aspect of karmyatra. Changes apply immediately with live preview, and every single setting can be individually reset or backed up.",
    tips: [
      {
        title: "Instant live preview",
        body: "Timer durations, notification sounds, theme modes, and auto-start preferences update live across all open tabs without requiring a page refresh.",
      },
      {
        title: "Data portability & safety",
        body: "Export your complete karmyatra. configuration or Focus session logs to JSON or CSV anytime from the Backup & Data section.",
      },
    ],
  },
];
