import * as React from 'react';
import { Keyboard } from 'lucide-react';
import { Kbd } from '@/components/ui/kbd';
import { splitBinding } from '@/utils/keyboardPolicy';
import type { ShortcutHintGroup } from '@/utils/shortcutHintsChart';

interface KeybindsHintsHudProps {
  groups: ShortcutHintGroup[];
  modifierLabel: string;
}

export function KeybindsHintsHud({ groups, modifierLabel }: KeybindsHintsHudProps) {
  if (!groups.length) return null;

  return (
    <aside
      aria-label="Keybind hints chart"
      role="status"
      data-keybinds-hints-hud
      className="fixed bottom-16 left-1/2 z-50 w-[min(50rem,calc(100%-2rem))] max-h-[58dvh] -translate-x-1/2 overflow-y-auto rounded-2xl border border-border bg-popover/98 p-4 text-popover-foreground shadow-xl animate-in fade-in slide-in-from-bottom-2 duration-150 motion-reduce:animate-none md:bottom-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Keyboard aria-hidden="true" className="size-3.5 text-primary" />
          <span>Keybind hints</span>
        </div>
        <span className="text-[11px] text-muted-foreground">
          Release {modifierLabel || 'modifier'} to dismiss · Press <Kbd className="mx-0.5 text-[10px]">?</Kbd> to customize
        </span>
      </div>

      <div
        className={`grid gap-4 ${
          groups.length >= 3
            ? 'sm:grid-cols-2 lg:grid-cols-3'
            : groups.length === 2
              ? 'sm:grid-cols-2'
              : 'grid-cols-1'
        }`}
      >
        {groups.map(group => (
          <section key={group.id} aria-label={group.title} className="min-w-0 space-y-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {group.title}
            </h3>
            <ul className="space-y-1 text-xs">
              {group.items.map(item => {
                const parts = splitBinding(item.binding);
                return (
                  <li key={item.id} className="flex items-center justify-between gap-2 py-0.5">
                    <span className="min-w-0 truncate text-foreground/90">{item.label}</span>
                    <span className="flex items-center gap-1 shrink-0">
                      {parts.map((part, idx) => (
                        <React.Fragment key={`${item.id}-${part}-${idx}`}>
                          {idx > 0 && <span className="text-[10px] text-muted-foreground">then</span>}
                          <Kbd className="text-[11px]">{part}</Kbd>
                        </React.Fragment>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}
