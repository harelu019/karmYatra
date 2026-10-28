import {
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
  type LucideIcon,
} from 'lucide-react';

const HABIT_ICONS: { name: string; label: string; Icon: LucideIcon }[] = [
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
];

export function HabitIcon({ name, className = 'h-4 w-4' }: { name?: string; className?: string }) {
  const Icon = HABIT_ICONS.find((option) => option.name === name)?.Icon ?? Sparkles;
  return <Icon aria-hidden="true" className={className} />;
}

export function HabitIconPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="grid grid-cols-8 gap-1.5" role="group" aria-label="Choose a habit icon">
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
            className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-[transform,color,background-color,border-color,box-shadow] duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              selected
                ? 'border-primary/60 bg-primary/15 text-primary shadow-sm shadow-primary/10'
                : 'border-border/60 bg-background/45 text-muted-foreground hover:border-primary/35 hover:bg-primary/5 hover:text-foreground'
            }`}
          >
            <Icon aria-hidden="true" className="h-4 w-4" />
          </button>
        );
      })}
    </div>
  );
}
