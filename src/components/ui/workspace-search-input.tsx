import * as React from 'react';
import { Search, X } from 'lucide-react';
import { focusWorkspaceShell } from '@/utils/workspaceKeyboardFocus';

export const DOUBLE_SLASH_ESCAPE_DELAY_MS = 280;

export function insertTextIntoInput(input: HTMLInputElement, text: string) {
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
  const nextCursor = start + text.length;
  try {
    input.setSelectionRange(nextCursor, nextCursor);
  } catch {
    // Ignore non-selectable input types
  }
}

/**
 * Hook to handle `/` toggle behavior in search inputs:
 * - Single `/` keypress blurs the search input back to workspace.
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
  const lastSlashTime = React.useRef<number>(0);
  const blurTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBlurTimer = React.useCallback(() => {
    if (blurTimer.current !== null) {
      clearTimeout(blurTimer.current);
      blurTimer.current = null;
    }
  }, []);

  React.useEffect(() => {
    return () => clearBlurTimer();
  }, [clearBlurTimer]);

  const returnFocusFromSearch = React.useCallback((el: HTMLInputElement) => {
    const dialog = el.closest<HTMLElement>(
      '[data-keyboard-primary-overlay], [data-shortcuts-help], [role="dialog"], [aria-modal="true"]',
    );
    el.blur();
    options?.onSlashExit?.();
    if (dialog) {
      if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1;
      dialog.focus({ preventScroll: true });
    } else {
      focusWorkspaceShell();
    }
  }, [options]);

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (options?.enabled === false || event.nativeEvent.isComposing) return;

      if (event.key === 'Escape') {
        clearBlurTimer();
        returnFocusFromSearch(event.currentTarget);
        return;
      }

      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        const now = Date.now();
        const diff = now - lastSlashTime.current;

        if (diff < DOUBLE_SLASH_ESCAPE_DELAY_MS && blurTimer.current !== null) {
          // Double slash detected: cancel blur and insert a single literal '/'
          clearBlurTimer();
          lastSlashTime.current = 0;
          event.preventDefault();
          const target = event.currentTarget;
          insertTextIntoInput(target, '/');
          return;
        }

        // First slash: start pending window to either blur or await a second slash
        event.preventDefault();
        lastSlashTime.current = now;
        clearBlurTimer();
        blurTimer.current = setTimeout(() => {
          blurTimer.current = null;
          lastSlashTime.current = 0;
          const el = inputRef.current;
          if (el && document.activeElement === el) {
            returnFocusFromSearch(el);
          }
        }, DOUBLE_SLASH_ESCAPE_DELAY_MS);
      }
    },
    [clearBlurTimer, inputRef, options?.enabled, returnFocusFromSearch],
  );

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
          className={`w-full border border-border/70 bg-background/80 pl-9 pr-14 text-foreground placeholder:text-muted-foreground/60 transition-[border-color,box-shadow,background-color] duration-150 focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50 ${heightClass} ${roundedClass} ${className}`}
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
