// Shared, GPU-cheap completion checkbox and animated title components for tasks, subtasks, and habits.

import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type KeyboardEventHandler, type MouseEventHandler, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export type CompletionCheckboxSize = 'xs' | 'sm' | 'md' | 'lg';

const CHECKBOX_SIZE_CLASSES: Record<CompletionCheckboxSize, string> = {
  xs: 'size-3',
  sm: 'size-4',
  md: 'size-5 sm:size-6',
  lg: 'size-5 sm:size-7',
};

export interface CompletionCheckboxProps {
  checked: boolean;
  label: string;
  size?: CompletionCheckboxSize;
  /** Fixed square sizing (e.g. `size-6`) when responsive scaling isn't desired. */
  fixedSizeClass?: string;
  completing?: boolean;
  disabled?: boolean;
  /** Render a focusable span checkbox inside draggable cards where nested buttons interfere with pointer gestures. */
  asSpan?: boolean;
  className?: string;
  onClick?: MouseEventHandler<HTMLElement>;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
  tabIndex?: number;
  title?: string;
  'data-keyboard-complete'?: '' | boolean;
  'data-checked'?: boolean;
}

/**
 * Unified circular completion checkbox with smooth emerald fill and SVG tick stroke draw.
 * Shared across Today, Tasks List, Boards, Schedule, Subtasks, and Habit rows.
 */
export function CompletionCheckbox({
  checked,
  label,
  size = 'md',
  fixedSizeClass,
  completing = false,
  disabled = false,
  asSpan = false,
  className,
  onClick,
  onKeyDown,
  tabIndex,
  title,
  'data-keyboard-complete': dataKeyboardComplete,
}: CompletionCheckboxProps) {
  const sharedClass = cn(
    'completion-checkbox task-completion-checkbox task-status-control relative shrink-0 disabled:cursor-wait',
    fixedSizeClass ?? CHECKBOX_SIZE_CLASSES[size],
    disabled && asSpan ? 'cursor-wait opacity-55' : undefined,
    className,
  );

  if (asSpan) {
    return (
      <span
        role="checkbox"
        aria-checked={checked}
        aria-disabled={disabled || undefined}
        aria-label={label}
        data-completing={completing ? 'true' : undefined}
        tabIndex={tabIndex ?? 0}
        title={title}
        onClick={onClick}
        onKeyDown={onKeyDown}
        className={sharedClass}
      >
        <Check aria-hidden="true" />
      </span>
    );
  }

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      data-completing={completing ? 'true' : undefined}
      data-keyboard-complete={dataKeyboardComplete ? '' : undefined}
      disabled={disabled}
      tabIndex={tabIndex}
      title={title}
      onClick={onClick as ButtonHTMLAttributes<HTMLButtonElement>['onClick']}
      onKeyDown={onKeyDown as ButtonHTMLAttributes<HTMLButtonElement>['onKeyDown']}
      className={sharedClass}
    >
      <Check aria-hidden="true" />
    </button>
  );
}

export interface CompletionTitleProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  as?: 'button' | 'span';
  /** Visual completed/dropped state — drives the smooth left-to-right center cut without snapping `text-decoration`. */
  completed?: boolean;
  /** Transient settling window right after marking done. */
  completing?: boolean;
  /** Enable consistent purplish hover and smooth left-to-right bottom underline wipe. */
  interactive?: boolean;
  type?: 'button' | 'submit' | 'reset';
  children: ReactNode;
}

/**
 * Unified task/subtask/habit title supporting:
 * - smooth left-to-right center strike sweep on completion (zero instant line-through snap)
 * - smooth left-to-right bottom underline wipe + purplish hover on interactive parent and subtask titles
 */
export const CompletionTitle = forwardRef<HTMLElement, CompletionTitleProps>(function CompletionTitle(
  {
    as = 'span',
    completed = false,
    completing = false,
    interactive = as === 'button',
    className,
    type = 'button',
    children,
    ...rest
  },
  ref,
) {
  const activeStrike = completed || completing;
  const classes = cn(
    'completion-title',
    interactive ? 'task-detail-trigger focus-visible:outline-none' : undefined,
    activeStrike ? 'text-muted-foreground' : 'text-foreground',
    className,
  );

  if (as === 'button') {
    return (
      <button
        ref={ref as React.Ref<HTMLButtonElement>}
        type={type}
        data-completed={completed ? 'true' : undefined}
        data-completing={completing ? 'true' : undefined}
        className={classes}
        {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)}
      >
        {children}
      </button>
    );
  }

  return (
    <span
      ref={ref as React.Ref<HTMLSpanElement>}
      data-completed={completed ? 'true' : undefined}
      data-completing={completing ? 'true' : undefined}
      className={classes}
      {...rest}
    >
      {children}
    </span>
  );
});
