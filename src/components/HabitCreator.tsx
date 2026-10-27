import { useState } from 'react';
import { Hash, Plus, Sparkles, Timer, Flame, Check } from 'lucide-react';
import type { HabitDefinition, HabitSchedule, HabitType } from '../types/habits';
import { SchedulePicker } from './SchedulePicker';
import { BUILT_IN_HABIT_PRESETS, HabitPreset } from '../utils/habitPresets';
import { useCategories } from '../hooks/useCategories';

interface HabitCreatorProps {
  onAddWishlist?: (habit: string) => Promise<void>;
  onAddAllDay?: (habit: HabitDefinition) => Promise<void>;
  segmentId?: string;
  onClose?: () => void;
}

type HabitDestination = 'wishlist' | 'all_day';

function createHabitId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `habit_${crypto.randomUUID()}`;
  }
  return `habit_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function todayId(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function HabitCreator({ onAddWishlist, onAddAllDay, segmentId, onClose }: HabitCreatorProps) {
  const { categories } = useCategories();
  const [destination, setDestination] = useState<HabitDestination>('all_day');
  const [name, setName] = useState('');
  const [type, setType] = useState<HabitType>('checkmark');
  const [unit, setUnit] = useState('');
  const [targetFocusMinutes, setTargetFocusMinutes] = useState(60);
  const [categoryId, setCategoryId] = useState('');
  const [minimumTarget, setMinimumTarget] = useState<number | undefined>(undefined);
  const [schedule, setSchedule] = useState<HabitSchedule>({ type: 'daily' });
  const [allowSkipDays, setAllowSkipDays] = useState(false);
  const [targetAtLeast, setTargetAtLeast] = useState(1);
  const [targetAtMost, setTargetAtMost] = useState(1);
  const [backlogEnabled, setBacklogEnabled] = useState(false);
  const [backlogCountSkipped, setBacklogCountSkipped] = useState(false);
  const [backlogStartDate, setBacklogStartDate] = useState(todayId());
  const [saving, setSaving] = useState(false);

  const applyPreset = (preset: HabitPreset) => {
    setName(preset.name);
    setType(preset.type);
    if (preset.unit) setUnit(preset.unit);
    if (preset.targetAtLeast) setTargetAtLeast(preset.targetAtLeast);
    if (preset.targetFocusMinutes) setTargetFocusMinutes(preset.targetFocusMinutes);
    if (preset.minimumTarget) setMinimumTarget(preset.minimumTarget);
    if (preset.categoryId) setCategoryId(preset.categoryId);
    setDestination('all_day');
  };

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    setSaving(true);
    try {
      if (destination === 'wishlist' && onAddWishlist) {
        await onAddWishlist(trimmed);
      } else if (onAddAllDay) {
        await onAddAllDay({
          id: createHabitId(),
          name: trimmed,
          type,
          unit: type === 'numerical' ? unit.trim() || undefined : undefined,
          targetAtLeast: type === 'numerical' ? targetAtLeast : undefined,
          targetAtMost: type === 'numerical' ? Math.max(targetAtLeast, targetAtMost) : undefined,
          targetFocusMinutes: type === 'time_based' ? targetFocusMinutes : undefined,
          categoryId: categoryId || undefined,
          minimumTarget: minimumTarget && minimumTarget > 0 ? minimumTarget : undefined,
          allowSkipDays,
          skipDays: [],
          backlogTracking:
            type === 'numerical'
              ? {
                  enabled: backlogEnabled,
                  enabledSince: backlogEnabled ? backlogStartDate || todayId() : undefined,
                  countSkippedDays: backlogCountSkipped,
                }
              : { enabled: false },
          schedule,
          archivedAt: null,
          createdAt: new Date().toISOString(),
        });
      }

      setName('');
      setType('checkmark');
      setUnit('');
      setTargetFocusMinutes(60);
      setCategoryId('');
      setMinimumTarget(undefined);
      setSchedule({ type: 'daily' });
      setAllowSkipDays(false);
      setTargetAtLeast(1);
      setTargetAtMost(1);
      setBacklogEnabled(false);
      setBacklogCountSkipped(false);
      setBacklogStartDate(todayId());
      if (onClose) onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card/65 p-4 shadow-sm backdrop-blur-xl">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        {/* Preset chips */}
        <div className="space-y-1.5 pb-2 border-b border-border/40">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-primary" /> Quick Presets
          </span>
          <div className="flex flex-wrap gap-1.5">
            {BUILT_IN_HABIT_PRESETS.map((p, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => applyPreset(p)}
                className="px-2.5 py-1 rounded-lg bg-muted/60 hover:bg-muted text-xs text-foreground font-medium transition border border-border/50 hover:border-primary/40 flex items-center gap-1 text-[11px]"
              >
                {p.type === 'time_based' ? (
                  <Timer className="w-3 h-3 text-sky-400" />
                ) : p.type === 'numerical' ? (
                  <Hash className="w-3 h-3 text-amber-400" />
                ) : (
                  <Flame className="w-3 h-3 text-rose-400" />
                )}
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-start justify-between gap-3 pt-1">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
              Habit Creator
            </p>
            <p className="truncate text-xs text-muted-foreground">
              Define checkmark, numerical target, or focus-time habits
            </p>
          </div>
          {onAddWishlist && onAddAllDay && (
            <div className="grid shrink-0 grid-cols-2 rounded-xl border border-border bg-background/55 p-1">
              {[
                ['all_day', 'All Day'],
                ['wishlist', 'Wishlist'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setDestination(value as HabitDestination)}
                  className={`h-7 rounded-lg px-2 text-[11px] font-bold transition-colors ${
                    destination === value
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Physics 2h, 30 PYQs, Drink 2L water..."
            className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-xs sm:text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
          />
          <button
            type="submit"
            disabled={saving || name.trim().length === 0}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
            aria-label="Create habit"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {destination === 'all_day' && (
          <div className="rounded-xl border border-border/60 bg-background/35 p-2.5 space-y-2.5">
            {/* Habit Type Switcher */}
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { type: 'checkmark' as HabitType, label: 'Checkmark', icon: Check },
                { type: 'numerical' as HabitType, label: 'Numerical', icon: Hash },
                { type: 'time_based' as HabitType, label: 'Focus Time', icon: Timer },
              ].map(({ type: itemType, label, icon: Icon }) => (
                <button
                  key={itemType}
                  type="button"
                  onClick={() => setType(itemType)}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors ${
                    type === itemType
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Time-Based Fields */}
            {type === 'time_based' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                    Target Minutes
                  </label>
                  <input
                    type="number"
                    min={5}
                    step={5}
                    value={targetFocusMinutes}
                    onChange={(e) => setTargetFocusMinutes(Number(e.target.value))}
                    className="w-full h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs font-mono text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                    Category Match
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  >
                    <option value="">Any Category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Numerical Fields */}
            {type === 'numerical' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <input
                  type="number"
                  min={0}
                  value={targetAtLeast}
                  onChange={(event) => setTargetAtLeast(Number(event.target.value))}
                  placeholder="Min target"
                  className="h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                />
                <input
                  type="text"
                  value={unit}
                  onChange={(event) => setUnit(event.target.value)}
                  placeholder="Unit (e.g. questions, pages)"
                  className="h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                />
                <div className="col-span-2 flex flex-col gap-2 rounded-lg border border-border/50 bg-background/40 p-2">
                  <label className="flex cursor-pointer items-center justify-between gap-3">
                    <span className="text-xs font-bold text-foreground">Deficit backlog tracking</span>
                    <input
                      type="checkbox"
                      checked={backlogEnabled}
                      onChange={(event) => setBacklogEnabled(event.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Minimum Target for tough days */}
            {(type === 'numerical' || type === 'time_based') && (
              <div className="pt-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                  Minimum version (for tough days)
                </label>
                <input
                  type="number"
                  min={1}
                  value={minimumTarget ?? ''}
                  onChange={(e) =>
                    setMinimumTarget(e.target.value ? Number(e.target.value) : undefined)
                  }
                  placeholder={type === 'time_based' ? 'e.g. 20 (minutes)' : 'e.g. 10 (units)'}
                  className="w-full h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs font-mono text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
                />
              </div>
            )}

            {/* Schedule */}
            <div className="pt-1">
              <SchedulePicker schedule={schedule} onChange={setSchedule} />
            </div>
          </div>
        )}
      </form>
    </section>
  );
}
