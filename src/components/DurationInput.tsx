interface DurationInputProps {
  /** undefined = no estimate set */
  value: number | undefined;
  onChange: (minutes: number | undefined) => void;
  /** compact renders a smaller inline version for use inside an existing task row's edit state */
  compact?: boolean;
}

const QUICK_PICKS = [15, 30, 45, 60, 90] as const;

export function DurationInput({ value, onChange, compact = false }: DurationInputProps) {
  function handleInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    if (raw === '') {
      onChange(undefined);
      return;
    }
    const parsed = Math.max(0, Math.round(Number(raw)));
    onChange(Number.isFinite(parsed) ? parsed : undefined);
  }

  function handleChipClick(minutes: number) {
    onChange(minutes);
  }

  // Prevent the chip button from stealing/dropping focus via mousedown before its
  // click fires. Without this, clicking a chip blurs whatever was previously focused
  // (e.g. a task title input) first — and on browsers/platforms where blur's
  // relatedTarget isn't reliably populated (notably Safari/iOS for non-text-input
  // elements), an ancestor's "commit on blur-outside" handler can't tell this click
  // apart from a genuine focus-away, and collapses an in-progress edit before the
  // chip's own onClick has a chance to run.
  function preventFocusSteal(event: React.MouseEvent) {
    event.preventDefault();
  }

  const inputClass = compact
    ? 'h-9 w-full rounded-xl border border-border bg-background/70 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary'
    : 'h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary';

  const chipClass = (minutes: number) => {
    const isActive = value === minutes;
    const base = compact
      ? 'h-7 rounded-full border px-2.5 text-[11px] font-semibold transition-colors'
      : 'h-8 rounded-full border px-3 text-xs font-semibold transition-colors';
    const tone = isActive
      ? 'bg-primary text-primary-foreground border-primary'
      : 'border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-foreground';
    return `${base} ${tone}`;
  };

  return (
    <div className="flex flex-col gap-1.5">
      <input
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        value={value ?? ''}
        onChange={handleInputChange}
        placeholder="Minutes (optional)"
        className={inputClass}
      />
      <div className="flex flex-wrap gap-1.5">
        {QUICK_PICKS.map((minutes) => (
          <button
            key={minutes}
            type="button"
            onMouseDown={preventFocusSteal}
            onClick={() => handleChipClick(minutes)}
            className={chipClass(minutes)}
          >
            {minutes}m
          </button>
        ))}
      </div>
    </div>
  );
}
