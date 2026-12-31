import { useState } from 'react';
import { Check, Hash, Plus, Timer } from 'lucide-react';
import type { HabitDefinition, HabitSchedule, HabitTargetOperator, HabitType } from '../types/habits';
import { SchedulePicker } from './SchedulePicker';
import { useCategories } from '../hooks/useCategories';
import { HabitIconPicker } from './habits/HabitIcon';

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

export function HabitCreator({ onAddWishlist, onAddAllDay, segmentId: _segmentId, onClose }: HabitCreatorProps) {
  const { categories } = useCategories();
  const [destination, setDestination] = useState<HabitDestination>('all_day');
  const [name, setName] = useState('');
  const [type, setType] = useState<HabitType>('checkmark');
  const [icon, setIcon] = useState('Sparkles');
  const [targetOperator, setTargetOperator] = useState<HabitTargetOperator>('at_least');
  const [trackStreaks, setTrackStreaks] = useState(true);
  const [expectedMinutes, setExpectedMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [showInHeader, setShowInHeader] = useState(false);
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
          icon,
          unit: type === 'numerical' ? unit.trim() || undefined : undefined,
          targetAtLeast: type === 'numerical' && targetOperator === 'at_least' ? targetAtLeast : undefined,
          targetAtMost: type === 'numerical' && targetOperator === 'at_most' ? targetAtMost : undefined,
          targetOperator: type !== 'checkmark' ? targetOperator : undefined,
          targetFocusMinutes: type === 'time_based' ? targetFocusMinutes : undefined,
          trackStreaks,
          showInHeader,
          expectedMinutes: expectedMinutes ? Number(expectedMinutes) : undefined,
          notes: notes.trim() || undefined,
          categoryId: categoryId || undefined,
          minimumTarget: type !== 'checkmark' && targetOperator === 'at_least' && minimumTarget && minimumTarget > 0 ? minimumTarget : undefined,
          allowSkipDays,
          skipDays: [],
          backlogTracking:
            type === 'numerical' && targetOperator === 'at_least'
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
      setExpectedMinutes('');
      setNotes('');
      setType('checkmark');
      setIcon('Sparkles');
      setTargetOperator('at_least');
      setTrackStreaks(true);
      setShowInHeader(false);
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
    <section className="app-glass-surface overflow-hidden rounded-2xl border border-border bg-card/65 p-4 shadow-sm surface-tint">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3 pt-1">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
              New habit
            </p>
            <p className="truncate text-xs text-muted-foreground">
              Define checkmark, numerical target, or focus-time habits
            </p>
          </div>
          {onAddWishlist && onAddAllDay && (
            <div className="app-glass-surface grid shrink-0 grid-cols-2 rounded-xl border border-border bg-background/55 p-1">
              {[
                ['all_day', 'All Day'],
                ['wishlist', 'Wishlist'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setDestination(value as HabitDestination)}
                  className={`h-7 rounded-lg px-2 text-[11px] font-bold ui-control ${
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
            placeholder="e.g. Read for 30 min, Take a walk, Practice guitar..."
            className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-xs sm:text-sm text-foreground outline-none ui-control placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
          />
          <button
            type="submit"
            disabled={saving || name.trim().length === 0}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 ui-control hover:bg-primary/95 disabled:opacity-45"
            aria-label="Create habit"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {destination === 'all_day' && <div className="app-glass-surface space-y-2 rounded-xl border border-border/60 bg-background/35 p-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Choose an icon</p>
          <HabitIconPicker value={icon} onChange={setIcon} />
        </div>}

        {destination === 'all_day' && (
          <div className="app-glass-surface rounded-xl border border-border/60 bg-background/35 p-2.5 space-y-2.5">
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
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-bold ui-control ${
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
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Target rule</label>
                  <select value={targetOperator} onChange={(event) => setTargetOperator(event.target.value as HabitTargetOperator)} className="ui-control h-8 w-full rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary">
                    <option value="at_least">At least</option>
                    <option value="at_most">At most</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Target minutes</label>
                  <input
                    type="number"
                    min={5}
                    step={5}
                    value={targetFocusMinutes}
                    onChange={(e) => setTargetFocusMinutes(Number(e.target.value))}
                    className="ui-control w-full h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs font-mono text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                    Category Match
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="ui-control w-full h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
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
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Target rule</label>
                  <select value={targetOperator} onChange={(event) => setTargetOperator(event.target.value as HabitTargetOperator)} className="ui-control h-8 w-full rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary">
                    <option value="at_least">At least</option>
                    <option value="at_most">At most</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Target value</label>
                  <input
                    type="number"
                    min={0}
                    value={targetOperator === 'at_least' ? targetAtLeast : targetAtMost}
                    onChange={(event) => targetOperator === 'at_least' ? setTargetAtLeast(Number(event.target.value)) : setTargetAtMost(Number(event.target.value))}
                    className="ui-control h-8 w-full rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>
                <input
                  type="text"
                  value={unit}
                  onChange={(event) => setUnit(event.target.value)}
                  placeholder="Unit (e.g. questions, pages)"
                  className="ui-control h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                />
                {targetOperator === 'at_least' && <div className="app-glass-surface col-span-2 flex flex-col gap-2 rounded-lg border border-border/50 bg-background/40 p-2">
                  <label className="flex cursor-pointer items-center justify-between gap-3">
                    <span className="text-xs font-bold text-foreground">Deficit backlog tracking</span>
                    <input
                      type="checkbox"
                      checked={backlogEnabled}
                      onChange={(event) => setBacklogEnabled(event.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                  </label>
                </div>}
              </div>
            )}

            {/* Minimum Target for tough days */}
            {(type === 'numerical' || type === 'time_based') && targetOperator === 'at_least' && (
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
                  className="ui-control w-full h-8 rounded-lg border border-border bg-muted/50 px-2 text-xs font-mono text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
                />
              </div>
            )}

            {/* Schedule */}
            <div className="pt-1">
              <SchedulePicker schedule={schedule} onChange={setSchedule} />
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <label className="app-glass-surface flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/50 px-3.5 py-3">
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground">Track streaks</span>
                  <span className="block text-[11px] text-muted-foreground">Include this habit in daily and weekly streak calculations</span>
                </span>
                <input type="checkbox" checked={trackStreaks} onChange={(event) => setTrackStreaks(event.target.checked)} className="h-4 w-4 shrink-0 accent-primary" />
              </label>

              <label className="app-glass-surface flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/50 px-3.5 py-3">
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground">Show in site header</span>
                  <span className="block text-[11px] text-muted-foreground">Add a quick edit shortcut badge in the top app navigation</span>
                </span>
                <input type="checkbox" checked={showInHeader} onChange={(event) => setShowInHeader(event.target.checked)} className="h-4 w-4 shrink-0 accent-primary" />
              </label>

              <div className="app-glass-surface grid gap-3 rounded-xl border border-border/60 bg-background/50 p-3.5 sm:grid-cols-2">
                <label className="grid content-start gap-1.5 text-xs font-semibold">Expected minutes
                  <input type="number" min={1} max={1440} step={1} placeholder="e.g. 30" value={expectedMinutes}
                    onChange={event => setExpectedMinutes(event.target.value)} className="h-10 w-full rounded-xl border border-border bg-background/80 px-3 text-xs sm:text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary" />
                  <span className="text-[11px] font-normal text-muted-foreground">Focus asks about completion at 90% duration.</span>
                </label>
                <label className="grid content-start gap-1.5 text-xs font-semibold">Habit notes &amp; reminders
                  <textarea rows={2} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)}
                    placeholder="Instructions, tips, or personal encouragement…" className="w-full resize-y rounded-xl border border-border bg-background/80 px-3 py-2 text-xs sm:text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground" />
                </label>
              </div>
            </div>
          </div>
        )}
      </form>
    </section>
  );
}
