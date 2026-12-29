import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, Sparkles, X } from 'lucide-react';
import type { SyntaxGuideGroup } from '@/utils/taskSearchQuery';
import { FLOATING_LAYER_ATTRIBUTE } from '@/utils/floatingLayer';
import { computeFloatingSyntaxPosition, type FloatingSyntaxPositionResult } from '@/utils/floatingSyntaxPosition';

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
  /** Alignment of the expanded floating palette relative to the input anchor. */
  align?: 'left' | 'right';
  /** Visual label for the floating hover badge. */
  badgeLabel?: string;
}

const DEFAULT_PANEL_WIDTH = 416;
const DEFAULT_PANEL_HEIGHT = 440;

/**
 * Floating syntax info badge + portaled, collision-aware cheat-sheet card.
 * Portaling keeps the sheet unclipped inside overflow-hidden dialogs while
 * `data-floating-layer="true"` prevents parent dialogs from treating clicks
 * inside the sheet as outside dismissals.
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
  const [portalPos, setPortalPos] = useState<FloatingSyntaxPositionResult | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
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

  // Smoothly collapse when the user types more than maxVisibleTypedChars.
  useEffect(() => {
    if (suppressedByTyping && open) {
      setOpen(false);
    }
  }, [suppressedByTyping, open]);

  const cardVisible = !suppressedByTyping && open;

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const anchorEl = containerRef.current?.parentElement ?? triggerRef.current;
    if (!anchorEl) return;

    const anchorRect = anchorEl.getBoundingClientRect();
    const triggerRect = triggerRef.current?.getBoundingClientRect() ?? null;
    const measuredWidth = panelRef.current?.offsetWidth || DEFAULT_PANEL_WIDTH;
    const measuredHeight = panelRef.current?.scrollHeight || DEFAULT_PANEL_HEIGHT;
    const panelWidth = Math.min(DEFAULT_PANEL_WIDTH, Math.max(measuredWidth, 280));
    const panelHeight = Math.min(480, Math.max(200, measuredHeight));

    const next = computeFloatingSyntaxPosition({
      anchorRect,
      triggerRect,
      panelWidth,
      panelHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      align,
    });

    setPortalPos((prev) => {
      if (
        prev
        && prev.top === next.top
        && prev.left === next.left
        && prev.width === next.width
        && prev.maxHeight === next.maxHeight
        && prev.placement === next.placement
      ) {
        return prev;
      }
      return next;
    });
  }, [align]);

  useLayoutEffect(() => {
    if (!cardVisible) return;
    updatePosition();
    let rafId = 0;
    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updatePosition();
      });
    };
    window.addEventListener('resize', scheduleUpdate);
    // Capture-phase scroll catches scrolling inside dialogs and nested containers.
    window.addEventListener('scroll', scheduleUpdate, true);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate, true);
    };
  }, [cardVisible, updatePosition, groups]);

  // Dismiss on outside pointerdown or Escape (without closing parent dialogs).
  useEffect(() => {
    if (!cardVisible) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target
        && (containerRef.current?.contains(target) || panelRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [cardVisible]);

  const badgeVisible = !suppressedByTyping && (active || hoveredSelf || open || delayedActive);
  // Portal directly to document.body (sibling to Radix dialog portals) so modal
  // aria-hidden attributes never hide the cheat sheet from screen readers.
  const portalRoot = typeof document !== 'undefined' ? document.body : null;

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
        className={`absolute -top-7 right-0 z-40 transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${
          badgeVisible
            ? 'pointer-events-auto opacity-100 translate-y-0 scale-100'
            : 'pointer-events-none opacity-0 translate-y-1 scale-95'
        }`}
      >
        <button
          ref={triggerRef}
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

      {/* Portaled syntax cheat-sheet escapes dialog overflow clipping cleanly */}
      {cardVisible && portalRoot && createPortal(
        <div
          id={panelId}
          ref={panelRef}
          role="region"
          aria-label={title}
          data-placement={portalPos?.placement ?? 'bottom'}
          {...{ [FLOATING_LAYER_ATTRIBUTE]: 'true' }}
          onMouseEnter={() => setHoveredSelf(true)}
          onMouseLeave={() => setHoveredSelf(false)}
          style={portalPos ? {
            top: `${portalPos.top}px`,
            left: `${portalPos.left}px`,
            width: `${portalPos.width}px`,
            maxHeight: `${portalPos.maxHeight}px`,
          } : {
            top: '-9999px',
            left: '-9999px',
            width: `${DEFAULT_PANEL_WIDTH}px`,
            visibility: 'hidden',
          }}
          className="fixed z-[10050] flex flex-col overflow-hidden rounded-2xl border border-border/85 bg-popover text-popover-foreground shadow-xl transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none app-popup-surface pointer-events-auto opacity-100 translate-y-0 scale-100"
        >
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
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
              className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 space-y-3">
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

          <div className="shrink-0 border-t border-border/50 px-3.5 py-2 text-[10px] text-muted-foreground">
            Click any token to insert · Fades automatically after {maxVisibleTypedChars}+ typed characters
          </div>
        </div>,
        portalRoot,
      )}
    </div>
  );
}

