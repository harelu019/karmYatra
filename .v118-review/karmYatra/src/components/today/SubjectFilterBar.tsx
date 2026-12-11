import * as React from 'react';
import { useCategories } from '@/hooks/useCategories';
import { SegmentTask } from '@/types/tasks';

interface SubjectFilterBarProps {
  tasks: SegmentTask[];
  selectedCategoryId: string | null;
  onSelectCategory: (id: string | null) => void;
}

function formatMinutes(mins: number): string {
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function SubjectFilterBar({
  tasks,
  selectedCategoryId,
  onSelectCategory,
}: SubjectFilterBarProps) {
  const { categories } = useCategories();

  // Calculate minutes per category for pending tasks
  const statsByCategory = React.useMemo(() => {
    const map = new Map<string, number>();
    let totalAll = 0;

    tasks.forEach((t) => {
      const mins = t.estimatedMinutes || 25; // default 25m estimate
      totalAll += mins;
      if (t.categoryId) {
        map.set(t.categoryId, (map.get(t.categoryId) || 0) + mins);
      }
    });

    return { map, totalAll };
  }, [tasks]);

  const handleBarKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
      const currentIdx = buttons.indexOf(event.target as HTMLButtonElement);
      if (currentIdx === -1) return;
      event.preventDefault();
      const nextIdx = (currentIdx + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[nextIdx]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      (event.target as HTMLElement).blur();
    }
  };

  return (
    <div
      role="group"
      aria-label="Category filter"
      data-keyboard-filter-bar
      onKeyDown={handleBarKeyDown}
      className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none select-none"
    >
      {/* "All" button */}
      <button
        type="button"
        data-keyboard-filter-clear
        data-active-filter={selectedCategoryId === null ? 'true' : undefined}
        onClick={() => onSelectCategory(null)}
        className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border ${
          selectedCategoryId === null
            ? 'bg-foreground text-background border-foreground shadow-sm'
            : 'bg-muted/40 text-muted-foreground border-border/50 hover:bg-muted hover:text-foreground'
        }`}
      >
        <span>All Tasks</span>
        <span className="ml-1.5 opacity-80 font-normal">
          ({formatMinutes(statsByCategory.totalAll)})
        </span>
      </button>

      {/* Category Pills */}
      {categories.map((cat) => {
        const isSelected = selectedCategoryId === cat.id;
        const mins = statsByCategory.map.get(cat.id) || 0;

        return (
          <button
            key={cat.id}
            type="button"
            data-active-filter={isSelected ? 'true' : undefined}
            onClick={() => onSelectCategory(isSelected ? null : cat.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border flex items-center gap-1.5 ${
              isSelected
                ? 'bg-primary/20 border-primary text-primary shadow-sm'
                : 'bg-muted/40 text-muted-foreground border-border/50 hover:bg-muted hover:text-foreground'
            }`}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: cat.color || '#6366f1' }}
            />
            <span>{cat.name}</span>
            {mins > 0 && (
              <span className="opacity-80 font-normal">
                ({formatMinutes(mins)})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
