import React, { useState } from "react";
import { Link } from "wouter";
import { CheckCircle2, Circle, Compass, Play, Plus, Sparkles, X } from "lucide-react";

interface GettingStartedCardProps {
  uid: string;
  taskCount: number;
  sessionCount: number;
  hasStartedDay: boolean;
  onAddFirstTask: () => void;
}

function dismissKey(uid: string): string {
  return `karmyatra:onboarding-dismissed:${uid || "local"}`;
}

/**
 * Lightweight, one-time dismissible 3-step checklist shown on Today only when
 * a brand-new workspace has zero tasks and zero focus sessions. Returning or
 * power users never see it once they have data or dismiss it once.
 */
export function GettingStartedCard({
  uid,
  taskCount,
  sessionCount,
  hasStartedDay,
  onAddFirstTask,
}: GettingStartedCardProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(dismissKey(uid)) === "1";
    } catch {
      return false;
    }
  });

  if (dismissed || taskCount > 0 || sessionCount > 0) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(dismissKey(uid), "1");
    } catch {
      // Storage may be blocked in private browsing; local state still hides the card.
    }
  };

  const steps = [
    {
      id: "task",
      done: taskCount > 0,
      label: "Add your first task",
      detail: "Try typing naturally or use ~25m #work to add duration and a tag.",
      action: (
        <button
          type="button"
          onClick={onAddFirstTask}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add task</span>
        </button>
      ),
    },
    {
      id: "focus",
      done: sessionCount > 0,
      label: "Run a focus block",
      detail: "Pick a task and start a calm Pomodoro or stopwatch timer.",
      action: (
        <Link
          href="/focus"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Play className="h-3 w-3" />
          <span>Open Focus</span>
        </Link>
      ),
    },
    {
      id: "day",
      done: hasStartedDay,
      label: "Start and close your day",
      detail: "Choose top priorities in the morning and wrap up with a quick reflection.",
      action: (
        <Link
          href="/guide"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Compass className="h-3.5 w-3.5" />
          <span>Quick guide</span>
        </Link>
      ),
    },
  ];

  return (
    <section
      aria-label="Getting started"
      className="app-panel relative space-y-3 border border-primary/20 bg-primary/[0.03] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Getting started</h2>
            <p className="text-xs text-muted-foreground">Three simple steps to make today yours.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss getting started guide"
          className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <ol className="divide-y divide-border/50">
        {steps.map((step) => (
          <li key={step.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0">
            <div className="flex min-w-0 items-start gap-2.5">
              {step.done ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
              ) : (
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">{step.label}</p>
                <p className="text-[11px] text-muted-foreground">{step.detail}</p>
              </div>
            </div>
            {step.action}
          </li>
        ))}
      </ol>
    </section>
  );
}
