import { useRef } from 'react';
import { cn } from '@/lib/utils';
import {
  ChevronLeft, ChevronRight, GraduationCap, Coffee, Bike, Utensils, Bath, BedDouble, Languages, Calculator, FlaskConical, Palette, Camera, MonitorOff, Sunrise, Flower2, Target,
  Apple,
  BookOpen,
  Brain,
  Code2,
  Dumbbell,
  Droplets,
  Flame,
  Footprints,
  Heart,
  Leaf,
  Moon,
  Music2,
  PenLine,
  Sparkles,
  Sun,
  Timer,
  Sprout,
  Trophy,
  Activity,
  Compass,
  type LucideIcon,
} from 'lucide-react';

interface HabitIconOption {
  name: string;
  label: string;
  Icon: LucideIcon;
  /** Tailwind colour classes. Every habit icon is coloured so habit lists are easy to scan. */
  tone: string;
}

const HABIT_ICONS: HabitIconOption[] = [
  { name: 'Sparkles', label: 'Sparkles', Icon: Sparkles, tone: 'text-violet-500 dark:text-violet-400' },
  { name: 'BookOpen', label: 'Reading', Icon: BookOpen, tone: 'text-purple-500 dark:text-purple-400' },
  { name: 'Brain', label: 'Learning', Icon: Brain, tone: 'text-fuchsia-500 dark:text-fuchsia-400' },
  { name: 'Dumbbell', label: 'Strength', Icon: Dumbbell, tone: 'text-pink-500 dark:text-pink-400' },
  { name: 'Footprints', label: 'Walking', Icon: Footprints, tone: 'text-violet-600 dark:text-violet-300' },
  { name: 'Droplets', label: 'Water', Icon: Droplets, tone: 'text-purple-600 dark:text-purple-300' },
  { name: 'Apple', label: 'Nutrition', Icon: Apple, tone: 'text-fuchsia-600 dark:text-fuchsia-300' },
  { name: 'Heart', label: 'Wellbeing', Icon: Heart, tone: 'text-pink-600 dark:text-pink-300' },
  { name: 'Moon', label: 'Sleep', Icon: Moon, tone: 'text-violet-400 dark:text-violet-300' },
  { name: 'Sun', label: 'Sunlight', Icon: Sun, tone: 'text-fuchsia-400 dark:text-fuchsia-300' },
  { name: 'Flame', label: 'Streak', Icon: Flame, tone: 'text-purple-500 dark:text-purple-400' },
  { name: 'Timer', label: 'Focus', Icon: Timer, tone: 'text-pink-500 dark:text-pink-400' },
  { name: 'Code2', label: 'Coding', Icon: Code2, tone: 'text-violet-500 dark:text-violet-400' },
  { name: 'PenLine', label: 'Writing', Icon: PenLine, tone: 'text-purple-400 dark:text-purple-300' },
  { name: 'Music2', label: 'Music', Icon: Music2, tone: 'text-fuchsia-500 dark:text-fuchsia-400' },
  { name: 'Leaf', label: 'Nature', Icon: Leaf, tone: 'text-pink-500 dark:text-pink-400' },
  { name: 'GraduationCap', label: 'Study', Icon: GraduationCap, tone: 'text-violet-600 dark:text-violet-400' },
  { name: 'Coffee', label: 'Mindful break', Icon: Coffee, tone: 'text-purple-500 dark:text-purple-400' },
  { name: 'Bike', label: 'Cycling', Icon: Bike, tone: 'text-fuchsia-500 dark:text-fuchsia-400' },
  { name: 'Utensils', label: 'Meals', Icon: Utensils, tone: 'text-pink-500 dark:text-pink-400' },
  { name: 'Bath', label: 'Self care', Icon: Bath, tone: 'text-violet-500 dark:text-violet-400' },
  { name: 'BedDouble', label: 'Bedtime', Icon: BedDouble, tone: 'text-purple-600 dark:text-purple-400' },
  { name: 'Languages', label: 'Language practice', Icon: Languages, tone: 'text-fuchsia-600 dark:text-fuchsia-400' },
  { name: 'Calculator', label: 'Mathematics', Icon: Calculator, tone: 'text-violet-500 dark:text-violet-400' },
  { name: 'FlaskConical', label: 'Science', Icon: FlaskConical, tone: 'text-purple-500 dark:text-purple-400' },
  { name: 'Palette', label: 'Art', Icon: Palette, tone: 'text-fuchsia-500 dark:text-fuchsia-400' },
  { name: 'Camera', label: 'Photography', Icon: Camera, tone: 'text-pink-500 dark:text-pink-400' },
  { name: 'MonitorOff', label: 'Screen break', Icon: MonitorOff, tone: 'text-violet-400 dark:text-violet-300' },
  { name: 'Sunrise', label: 'Morning routine', Icon: Sunrise, tone: 'text-fuchsia-400 dark:text-fuchsia-300' },
  { name: 'Flower2', label: 'Meditation', Icon: Flower2, tone: 'text-pink-500 dark:text-pink-400' },
  { name: 'Target', label: 'Daily goal', Icon: Target, tone: 'text-purple-600 dark:text-purple-400' },
  { name: 'Activity', label: 'Yoga & stretching', Icon: Activity, tone: 'text-violet-500 dark:text-violet-400' },
  { name: 'Trophy', label: 'Win', Icon: Trophy, tone: 'text-fuchsia-500 dark:text-fuchsia-400' },
  { name: 'Sprout', label: 'Growth', Icon: Sprout, tone: 'text-pink-500 dark:text-pink-400' },
  { name: 'Compass', label: 'Mindset', Icon: Compass, tone: 'text-violet-600 dark:text-violet-300' },
];

/** Older habits saved icons that were later removed. Map them to their replacement so they keep a matching icon. */
const LEGACY_HABIT_ICON_ALIASES: Record<string, string> = { SmilePlus: 'Flower2', Smile: 'Sparkles' };

function resolveHabitIcon(name?: string): HabitIconOption {
  const key = name && LEGACY_HABIT_ICON_ALIASES[name] ? LEGACY_HABIT_ICON_ALIASES[name] : name;
  return HABIT_ICONS.find((option) => option.name === key) ?? HABIT_ICONS[0];
}

export function HabitIcon({ name, className = 'h-4 w-4' }: { name?: string; className?: string }) {
  const { Icon, tone } = resolveHabitIcon(name);
  return <Icon aria-hidden="true" className={cn(tone, className)} />;
}

export function HabitIconPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const strip = useRef<HTMLDivElement>(null);
  const scroll = (direction: number) => strip.current?.scrollBy({ left: direction * strip.current.clientWidth * .7, behavior: document.documentElement.classList.contains('reduce-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button type="button" aria-label="Previous habit icons" onClick={() => scroll(-1)} className="shrink-0 rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted"><ChevronLeft className="h-4 w-4" /></button>
      <div ref={strip} className="grid grid-flow-col grid-rows-2 min-w-0 flex-1 snap-x gap-1.5 overflow-x-auto overscroll-x-contain px-1 py-1 scrollbar-none" role="group" aria-label="Choose a habit icon · scroll for more">
        {HABIT_ICONS.map(({ name, label, Icon, tone }) => {
          const selected = value === name;
          return (
            <button
              key={name}
              type="button"
              aria-label={label}
              aria-pressed={selected}
              title={label}
              onClick={() => onChange(name)}
              onFocus={event => event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })}
              className={`flex h-9 w-9 shrink-0 snap-start items-center justify-center rounded-xl border transition-[transform,color,background-color,border-color,box-shadow] duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                selected
                  ? 'border-primary/60 bg-primary/15 text-primary shadow-sm shadow-primary/10'
                  : 'border-border/60 bg-background/45 text-muted-foreground hover:border-primary/35 hover:bg-primary/5 hover:text-foreground'
              }`}
            >
              <Icon aria-hidden="true" className={cn('h-4 w-4', tone)} />
            </button>
          );
        })}
      </div>
      <button type="button" aria-label="More habit icons" onClick={() => scroll(1)} className="shrink-0 rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}
