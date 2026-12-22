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
}

const DEFAULT_HABIT_ICON_TONE = 'text-primary';

const HABIT_ICONS: HabitIconOption[] = [
  { name: 'Sparkles', label: 'Sparkles', Icon: Sparkles },
  { name: 'BookOpen', label: 'Reading', Icon: BookOpen },
  { name: 'Brain', label: 'Learning', Icon: Brain },
  { name: 'Dumbbell', label: 'Strength', Icon: Dumbbell },
  { name: 'Footprints', label: 'Walking', Icon: Footprints },
  { name: 'Droplets', label: 'Water', Icon: Droplets },
  { name: 'Apple', label: 'Nutrition', Icon: Apple },
  { name: 'Heart', label: 'Wellbeing', Icon: Heart },
  { name: 'Moon', label: 'Sleep', Icon: Moon },
  { name: 'Sun', label: 'Sunlight', Icon: Sun },
  { name: 'Flame', label: 'Streak', Icon: Flame },
  { name: 'Timer', label: 'Focus', Icon: Timer },
  { name: 'Code2', label: 'Coding', Icon: Code2 },
  { name: 'PenLine', label: 'Writing', Icon: PenLine },
  { name: 'Music2', label: 'Music', Icon: Music2 },
  { name: 'Leaf', label: 'Nature', Icon: Leaf },
  { name: 'GraduationCap', label: 'Study', Icon: GraduationCap },
  { name: 'Coffee', label: 'Mindful break', Icon: Coffee },
  { name: 'Bike', label: 'Cycling', Icon: Bike },
  { name: 'Utensils', label: 'Meals', Icon: Utensils },
  { name: 'Bath', label: 'Self care', Icon: Bath },
  { name: 'BedDouble', label: 'Bedtime', Icon: BedDouble },
  { name: 'Languages', label: 'Language practice', Icon: Languages },
  { name: 'Calculator', label: 'Mathematics', Icon: Calculator },
  { name: 'FlaskConical', label: 'Science', Icon: FlaskConical },
  { name: 'Palette', label: 'Art', Icon: Palette },
  { name: 'Camera', label: 'Photography', Icon: Camera },
  { name: 'MonitorOff', label: 'Screen break', Icon: MonitorOff },
  { name: 'Sunrise', label: 'Morning routine', Icon: Sunrise },
  { name: 'Flower2', label: 'Meditation', Icon: Flower2 },
  { name: 'Target', label: 'Daily goal', Icon: Target },
  { name: 'Activity', label: 'Yoga & stretching', Icon: Activity },
  { name: 'Trophy', label: 'Win', Icon: Trophy },
  { name: 'Sprout', label: 'Growth', Icon: Sprout },
  { name: 'Compass', label: 'Mindset', Icon: Compass },
];

/** Older habits saved icons that were later removed. Map them to their replacement so they keep a matching icon. */
const LEGACY_HABIT_ICON_ALIASES: Record<string, string> = { SmilePlus: 'Flower2', Smile: 'Sparkles' };

function resolveHabitIcon(name?: string): HabitIconOption {
  const key = name && LEGACY_HABIT_ICON_ALIASES[name] ? LEGACY_HABIT_ICON_ALIASES[name] : name;
  return HABIT_ICONS.find((option) => option.name === key) ?? HABIT_ICONS[0];
}

// Single non-dark default lets callers override cleanly with text-primary-foreground or semantic status colours in both modes.
export function HabitIcon({ name, className = 'h-4 w-4' }: { name?: string; className?: string }) {
  const { Icon } = resolveHabitIcon(name);
  return <Icon aria-hidden="true" className={cn(DEFAULT_HABIT_ICON_TONE, className)} />;
}

export function HabitIconPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const strip = useRef<HTMLDivElement>(null);
  const scroll = (direction: number) => strip.current?.scrollBy({ left: direction * strip.current.clientWidth * .7, behavior: document.documentElement.classList.contains('reduce-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button type="button" aria-label="Previous habit icons" onClick={() => scroll(-1)} className="shrink-0 rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted"><ChevronLeft className="h-4 w-4" /></button>
      <div ref={strip} className="grid grid-flow-col grid-rows-2 min-w-0 flex-1 snap-x gap-1.5 overflow-x-auto overscroll-x-contain px-1 py-1 scrollbar-none" role="group" aria-label="Choose a habit icon · scroll for more">
        {HABIT_ICONS.map(({ name, label, Icon }) => {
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
                  : 'border-border/60 bg-background/45 text-primary/80 hover:border-primary/35 hover:bg-primary/5 hover:text-primary'
              }`}
            >
              <Icon aria-hidden="true" className="h-4 w-4" />
            </button>
          );
        })}
      </div>
      <button type="button" aria-label="More habit icons" onClick={() => scroll(1)} className="shrink-0 rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}
