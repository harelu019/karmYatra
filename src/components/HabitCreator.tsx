import { useState } from 'react';
import { Hash, Plus } from 'lucide-react';
import type { HabitDefinition, HabitSchedule, HabitType } from '../types/habits';
import { SchedulePicker } from './SchedulePicker';

interface HabitCreatorProps {
  onAddWishlist: (habit: string) => Promise<void>;
  onAddAllDay: (habit: HabitDefinition) => Promise<void>;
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

export function HabitCreator({ onAddWishlist, onAddAllDay }: HabitCreatorProps) {
  const [destination, setDestination] = useState<HabitDestination>('wishlist');
  const [name, setName] = useState('');
  const [type, setType] = useState<HabitType>('checkmark');
  const [unit, setUnit] = useState('');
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
      if (destination === 'wishlist') {
        await onAddWishlist(trimmed);
      } else {
        await onAddAllDay({
          id: createHabitId(),
          name: trimmed,
          type,
          unit: type === 'numerical' ? unit.trim() || undefined : undefined,
          targetAtLeast: type === 'numerical' ? targetAtLeast : undefined,
          targetAtMost: type === 'numerical' ? Math.max(targetAtLeast, targetAtMost) : undefined,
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
      setSchedule({ type: 'daily' });
      setAllowSkipDays(false);
      setTargetAtLeast(1);
      setTargetAtMost(1);
      setBacklogEnabled(false);
      setBacklogCountSkipped(false);
      setBacklogStartDate(todayId());
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card/55 p-4 shadow-sm backdrop-blur-xl">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
              Habit Creator
            </p>
            <p className="truncate text-xs text-muted-foreground">
              Create once, then reuse in lists and time blocks
            </p>
          </div>
          <div className="grid shrink-0 grid-cols-2 rounded-xl border border-border bg-background/55 p-1">
            {[
              ['wishlist', 'Wishlist'],
              ['all_day', 'All Day'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setDestination(value as HabitDestination)}
                className={`h-8 rounded-lg px-2.5 text-[11px] font-bold transition-colors ${
                  destination === value
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={destination === 'wishlist' ? 'Read, stretch, meditate...' : 'Water, posture, steps...'}
            className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
          />
          <button
            type="submit"
            disabled={saving || name.trim().length === 0}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
            aria-label="Create habit"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {destination === 'all_day' && (
          <div className="rounded-xl border border-border/60 bg-background/35 p-2.5">
            <div className="grid grid-cols-2 gap-2">
              {(['checkmark', 'numerical'] as HabitType[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setType(item)}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold capitalize transition-colors ${
                    type === item
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item === 'numerical' && <Hash className="h-3 w-3" />}
                  {item}
                </button>
              ))}
            </div>

            {type === 'numerical' && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={targetAtLeast}
                  onChange={(event) => setTargetAtLeast(Number(event.target.value))}
                  aria-label="All-day atleast target"
                  className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                />
                <input
                  type="number"
                  min={0}
                  value={targetAtMost}
                  onChange={(event) => setTargetAtMost(Number(event.target.value))}
                  aria-label="All-day atmost target"
                  className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                />
                <input
                  type="text"
                  value={unit}
                  onChange={(event) => setUnit(event.target.value)}
                  placeholder="Unit, e.g. glasses"
                  className="col-span-2 h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
                />
                <div className="col-span-2 flex flex-col gap-2 rounded-lg border border-border/50 bg-background/40 p-2.5">
                  <label className="flex cursor-pointer items-center justify-between gap-3">
                    <span className="text-xs font-bold text-foreground">Backlog tracking</span>
                    <input
                      type="checkbox"
                      checked={backlogEnabled}
                      onChange={(event) => setBacklogEnabled(event.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                  </label>
                  {backlogEnabled && (
                    <div className="flex flex-col gap-1 border-t border-border/40 pt-2">
                      <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                        Start counting from
                      </span>
                      <input
                        type="date"
                        value={backlogStartDate}
                        max={todayId()}
                        onChange={(event) => setBacklogStartDate(event.target.value)}
                        className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                      />
                    </div>
                  )}
                  {backlogEnabled && (
                    <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-border/40 pt-2">
                      <span className="text-[11px] font-semibold text-foreground">Count skipped days</span>
                      <input
                        type="checkbox"
                        checked={backlogCountSkipped}
                        onChange={(event) => setBacklogCountSkipped(event.target.checked)}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                    </label>
                  )}
                </div>
              </div>
            )}

            <div className="mt-3 rounded-xl border border-border/50 bg-background/35 p-2.5">
              <SchedulePicker schedule={schedule} onChange={setSchedule} />
            </div>

            <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/50 bg-background/35 px-3 py-2.5">
              <span className="text-xs font-bold text-foreground">Allow skip days</span>
              <input
                type="checkbox"
                checked={allowSkipDays}
                onChange={(event) => setAllowSkipDays(event.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>
          </div>
        )}
      </form>
    </section>
  );
}
