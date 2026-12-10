import { useEffect, useId, useRef, useState } from 'react';
import { Info, Sparkles, X } from 'lucide-react';
import type { SyntaxGuideGroup } from '@/utils/taskSearchQuery';

export interface FloatingSyntaxGuideProps {
  title: string;
  subtitle: string;
  groups: readonly SyntaxGuideGroup[];
  /** Number of user-typed characters; floating guide fades out smoothly past threshold (default 5). */
  typedLength: number;
  maxVisibleTypedChars?: number;
  /** Controlled hover/focus state from the parent input container. */
  active: boolean;
  /** Called when the user clicks a syntax snippet to insert it into the input. */
  onInsertToken: (token: string) => void;
  /** Alignment of the expanded floating palette relative to the wrapper. */
  align?: 'left' | 'right';
  /** Visual label for the floating hover badge. */
  badgeLabel?: string;
}

/**
 * Floating syntax info badge + expandable cheat-sheet card.
 * Uses opacity and transform transitions only, and smoothly disappears once
 * the user types past `maxVisibleTypedChars` (default 5 letters).
 */
export function FloatingSyntaxGuide({
  title,
  subtitle,
  groups,
  typedLength,
  maxVisibleTypedChars = 5,
  active,
  onInsertToken,
  align = 'right',
  badgeLabel = 'Syntax',
}: FloatingSyntaxGuideProps) {
  const [open, setOpen] = useState(false);
  const [hoveredSelf, setHoveredSelf] = useState(false);
  const [delayedActive, setDelayedActive] = useState(active);
  const containerRef = useRef<HTMLDivElement>(null);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelId = useId();
  const suppressedByTyping = typedLength > maxVisibleTypedChars;

  useEffect(() => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    if (active || hoveredSelf || open) {
      setDelayedActive(true);
      return;
    }
    leaveTimerRef.current = setTimeout(() => {
      setDelayedActive(false);
      leaveTimerRef.current = null;
    }, 150);
    return () => {
      if (leaveTimerRef.current) {
        clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
    };
  }, [active, hoveredSelf, open]);

  // Smoothly collapse when the user types more than 5 characters.
  useEffect(() => {
    if (suppressedByTyping && open) {
      setOpen(false);
    }
  }, [suppressedByTyping, open]);

  // Dismiss on outside pointerdown or Escape when pinned open.
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const badgeVisible = !suppressedByTyping && (active || hoveredSelf || open || delayedActive);
  const cardVisible = !suppressedByTyping && open;

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setHoveredSelf(true)}
      onMouseLeave={() => setHoveredSelf(false)}
      className="pointer-events-none"
    >
      {/* Floating info trigger positioned cleanly above the upper-right edge of the input */}
      <div
        ref={(node) => {
          if (node) node.inert = !badgeVisible;
        }}
        className={`absolute -top-7 right-0 z-40 transition-[opacity,transform] duration-200 ease-out ${
          badgeVisible
            ? 'pointer-events-auto opacity-100 translate-y-0 scale-100'
            : 'pointer-events-none opacity-0 translate-y-1 scale-95'
        }`}
      >
        <button
          type="button"
          aria-expanded={cardVisible}
          aria-controls={panelId}
          aria-label={`Toggle ${title}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpen((prev) => !prev)}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            open
              ? 'border-primary/60 bg-primary text-primary-foreground'
              : 'border-border/80 bg-popover/95 text-muted-foreground hover:border-primary/45 hover:text-foreground'
          }`}
        >
          <Info className="size-3 shrink-0" aria-hidden="true" />
          <span>{badgeLabel}</span>
        </button>
      </div>

      {/* Expandable floating syntax cheat-sheet */}
      <div
        id={panelId}
        role="region"
        aria-label={title}
        aria-hidden={!cardVisible}
        ref={(node) => {
          if (node) node.inert = !cardVisible;
        }}
        className={`absolute top-full mt-2 z-50 w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-border/85 bg-popover text-popover-foreground shadow-xl transition-[opacity,transform] duration-200 ease-out app-popup-surface ${
          align === 'right' ? 'right-0' : 'left-0'
        } ${
          cardVisible
            ? 'pointer-events-auto opacity-100 translate-y-0 scale-100'
            : 'pointer-events-none opacity-0 -translate-y-1.5 scale-[0.98]'
        }`}
      >
        <div className="flex items-start justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Sparkles className="size-3.5 text-primary shrink-0" aria-hidden="true" />
              <span>{title}</span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">{subtitle}</p>
          </div>
          <button
            type="button"
            aria-label={`Close ${title}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setOpen(false)}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[min(56dvh,22rem)] overflow-y-auto overscroll-contain p-3 space-y-3">
          {groups.map((group) => (
            <div key={group.title} className="space-y-1.5">
              <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                {group.title}
              </h3>
              <div className="grid gap-1">
                {group.items.map((item) => (
                  <button
                    key={item.token}
                    type="button"
                    tabIndex={cardVisible ? 0 : -1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onInsertToken(item.insertText);
                    }}
                    className="group flex w-full items-center justify-between gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border/70 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <code className="shrink-0 rounded border border-primary/25 bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                      {item.token}
                    </code>
                    <span className="min-w-0 flex-1 text-right text-[11px] text-muted-foreground group-hover:text-foreground">
                      {item.description}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-border/50 px-3.5 py-2 text-[10px] text-muted-foreground">
          Click any token to insert · Fades automatically after 5+ typed characters
        </div>
      </div>
    </div>
  );
}
