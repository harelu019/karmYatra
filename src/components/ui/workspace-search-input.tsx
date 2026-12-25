import * as React from 'react';
import { Search, X } from 'lucide-react';
import { focusWorkspaceShell } from '@/utils/workspaceKeyboardFocus';

export const DOUBLE_SLASH_ESCAPE_DELAY_MS = 280;

export function insertTextIntoInput(input: HTMLInputElement, text: string, cursorOffset = text.length) {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  const nextValue = input.value.slice(0, start) + text + input.value.slice(end);
  const nativeSetter =
    typeof window !== 'undefined'
      ? Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
      : undefined;
  if (nativeSetter) {
    nativeSetter.call(input, nextValue);
  } else {
    input.value = nextValue;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const nextCursor = start + Math.max(0, Math.min(text.length, cursorOffset));
  try {
    input.setSelectionRange(nextCursor, nextCursor);
  } catch {
    // Ignore non-selectable input types
  }
}

export interface SlashSearchKeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  preventDefault: () => void;
}

export interface SlashSearchControllerOptions {
  enabled?: boolean;
  delayMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
  isActive: () => boolean;
  onExit: () => void;
  onInsertSlash: () => void;
}

export type SlashSearchOutcome = 'ignored' | 'escaped' | 'pending-exit' | 'inserted-slash';

/**
 * Pure state machine for `/` toggle + `//` literal escape in search inputs.
 * Single `/` schedules exit after `delayMs`; a second `/` within `delayMs`
 * cancels the exit and inserts one literal `/`.
 */
export function createSlashSearchController(options: SlashSearchControllerOptions) {
  let lastSlashTime = 0;
  let blurTimer: ReturnType<typeof setTimeout> | null = null;
  let enabled = options.enabled !== false;

  const delayMs = options.delayMs ?? DOUBLE_SLASH_ESCAPE_DELAY_MS;
  const now = options.now ?? (() => Date.now());
  const schedule = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = options.clearTimer ?? ((id: ReturnType<typeof setTimeout>) => clearTimeout(id));

  const clearBlurTimer = () => {
    if (blurTimer !== null) {
      cancel(blurTimer);
      blurTimer = null;
    }
  };

  return {
    setEnabled(next: boolean) {
      enabled = next;
      if (!enabled) {
        clearBlurTimer();
        lastSlashTime = 0;
      }
    },
    clearBlurTimer,
    handleKeyDown(event: SlashSearchKeyLike): SlashSearchOutcome {
      if (!enabled || event.isComposing) return 'ignored';

      if (event.key === 'Escape') {
        clearBlurTimer();
        lastSlashTime = 0;
        options.onExit();
        return 'escaped';
      }

      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        const currentTime = now();
        const diff = currentTime - lastSlashTime;

        if (diff < delayMs && blurTimer !== null) {
          clearBlurTimer();
          lastSlashTime = 0;
          event.preventDefault();
          options.onInsertSlash();
          return 'inserted-slash';
        }

        event.preventDefault();
        lastSlashTime = currentTime;
        clearBlurTimer();
        blurTimer = schedule(() => {
          blurTimer = null;
          lastSlashTime = 0;
          if (options.isActive()) {
            options.onExit();
          }
        }, delayMs);
        return 'pending-exit';
      }

      return 'ignored';
    },
    dispose() {
      clearBlurTimer();
      lastSlashTime = 0;
    },
  };
}

/**
 * Hook to handle `/` toggle behavior in search inputs:
 * - Single `/` keypress blurs the search input back to workspace (or dialog).
 * - Double `/` in rapid succession (< 280ms) inserts a literal `/` character.
 * - Escape key blurs immediately.
 */
export function useSearchSlashHandler(
  inputRef: React.RefObject<HTMLInputElement | null>,
  options?: {
    onSlashExit?: () => void;
    enabled?: boolean;
  },
) {
  const optionsRef = React.useRef(options);
  optionsRef.current = options;

  const returnFocusFromSearch = React.useCallback((el: HTMLInputElement) => {
    const dialog = el.closest<HTMLElement>(
      '[data-keyboard-primary-overlay], [data-shortcuts-help], [role="dialog"], [aria-modal="true"]',
    );
    el.blur();
    optionsRef.current?.onSlashExit?.();
    if (dialog) {
      if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1;
      dialog.focus({ preventScroll: true });
    } else {
      focusWorkspaceShell();
    }
  }, []);

  const controllerRef = React.useRef<ReturnType<typeof createSlashSearchController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createSlashSearchController({
      enabled: options?.enabled,
      isActive: () => Boolean(inputRef.current && document.activeElement === inputRef.current),
      onExit: () => {
        const el = inputRef.current;
        if (el) returnFocusFromSearch(el);
      },
      onInsertSlash: () => {
        const el = inputRef.current;
        if (el) insertTextIntoInput(el, '/');
      },
    });
  }

  React.useEffect(() => {
    controllerRef.current?.setEnabled(options?.enabled !== false);
  }, [options?.enabled]);

  React.useEffect(() => {
    return () => controllerRef.current?.dispose();
  }, []);

  const handleKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    const outcome = controllerRef.current?.handleKeyDown({
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      isComposing: event.nativeEvent.isComposing,
      preventDefault: () => event.preventDefault(),
    });
    // Exiting search via Escape must never accidentally dismiss an enclosing modal dialog.
    if (outcome === 'escaped') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopPropagation();
    }
  }, []);

  const clearBlurTimer = React.useCallback(() => {
    controllerRef.current?.clearBlurTimer();
  }, []);

  return { handleKeyDown, clearBlurTimer };
}

export interface WorkspaceSearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  value: string;
  onValueChange?: (value: string) => void;
  onClear?: () => void;
  variant?: 'default' | 'compact' | 'hero';
  showSlashHint?: boolean;
  containerClassName?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}

export const WorkspaceSearchInput = React.forwardRef<HTMLInputElement, WorkspaceSearchInputProps>(
  function WorkspaceSearchInput(
    {
      value,
      onValueChange,
      onClear,
      onChange,
      onKeyDown,
      placeholder = 'Search…',
      className = '',
      containerClassName = '',
      variant = 'default',
      showSlashHint = true,
      disabled,
      inputRef: externalInputRef,
      ...rest
    },
    forwardedRef,
  ) {
    const internalRef = React.useRef<HTMLInputElement | null>(null);

    // Merge internal ref, forwardedRef, and externalInputRef
    const setRefs = React.useCallback(
      (element: HTMLInputElement | null) => {
        internalRef.current = element;
        if (typeof forwardedRef === 'function') forwardedRef(element);
        else if (forwardedRef && 'current' in forwardedRef) {
          (forwardedRef as React.MutableRefObject<HTMLInputElement | null>).current = element;
        }
        if (typeof externalInputRef === 'function') externalInputRef(element);
        else if (externalInputRef && 'current' in externalInputRef) {
          (externalInputRef as React.MutableRefObject<HTMLInputElement | null>).current = element;
        }
      },
      [forwardedRef, externalInputRef],
    );

    const { handleKeyDown } = useSearchSlashHandler(internalRef, { enabled: !disabled });

    const handleClear = () => {
      if (onClear) {
        onClear();
      } else if (onValueChange) {
        onValueChange('');
      } else if (internalRef.current) {
        insertTextIntoInput(internalRef.current, '');
        internalRef.current.value = '';
      }
      internalRef.current?.focus({ preventScroll: true });
    };

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      onValueChange?.(event.target.value);
      onChange?.(event);
    };

    const combinedKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      handleKeyDown(event);
      if (!event.defaultPrevented) {
        onKeyDown?.(event);
      }
    };

    const heightClass =
      variant === 'compact'
        ? 'h-8 text-xs'
        : variant === 'hero'
        ? 'h-11 text-sm'
        : 'h-9 text-xs sm:text-sm';

    const roundedClass =
      variant === 'hero' ? 'rounded-2xl' : variant === 'compact' ? 'rounded-lg' : 'rounded-xl';

    return (
      <div
        className={`relative flex items-center min-w-0 ${containerClassName}`}
        data-filled={Boolean(value) || undefined}
      >
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground shrink-0"
        />
        <input
          ref={setRefs}
          type="search"
          data-keyboard-search
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          onChange={handleChange}
          onKeyDown={combinedKeyDown}
          maxLength={200}
          className={`w-full border border-border/70 bg-background/80 pl-9 ${showSlashHint ? 'pr-9 sm:pr-14' : 'pr-9'} text-foreground placeholder:text-muted-foreground/60 transition-[border-color,box-shadow,background-color] duration-150 focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50 ${heightClass} ${roundedClass} ${className}`}
          {...rest}
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {Boolean(value) && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear search"
              className="flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
          {showSlashHint && (
            <span
              title="Press / to focus or exit (// to type /)"
              aria-hidden="true"
              className="pointer-events-none hidden sm:inline-flex items-center gap-0.5 rounded border border-border/70 bg-muted/60 px-1 py-0.5 text-[10px] font-mono font-semibold text-muted-foreground shadow-2xs select-none"
            >
              /
            </span>
          )}
        </div>
      </div>
    );
  },
);
