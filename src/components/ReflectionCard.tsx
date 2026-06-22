import * as React from "react";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";

export type ReflectionType = "wrong" | "good" | "improve";

interface ReflectionCardProps {
  type: ReflectionType;
  value: string;
  onChange: (value: string) => void;
  index: number;
}

const config = {
  wrong: {
    icon: "⚠️",
    label: "What Went Wrong?",
    placeholder: "What held you back today? Be honest with yourself...",
    accent: "rose",
    accentHex: "#f43f5e",
    textClass: "text-rose-600 dark:text-rose-400",
    borderAccent: "border-l-rose-500 dark:border-l-rose-400",
    bgClass: "bg-rose-50/40 dark:bg-rose-950/20",
    borderClass: "border-rose-200/60 dark:border-rose-900/40",
    ringClass: "focus:ring-rose-400/30",
    tagBg: "bg-rose-100 dark:bg-rose-900/40",
  },
  good: {
    icon: "✨",
    label: "What Went Good?",
    placeholder: "What are you proud of today? Celebrate your wins...",
    accent: "amber",
    accentHex: "#f59e0b",
    textClass: "text-amber-600 dark:text-amber-400",
    borderAccent: "border-l-amber-500 dark:border-l-amber-400",
    bgClass: "bg-amber-50/40 dark:bg-amber-950/20",
    borderClass: "border-amber-200/60 dark:border-amber-900/40",
    ringClass: "focus:ring-amber-400/30",
    tagBg: "bg-amber-100 dark:bg-amber-900/40",
  },
  improve: {
    icon: "🚀",
    label: "Improve Tomorrow?",
    placeholder: "What one thing will you do differently tomorrow...",
    accent: "emerald",
    accentHex: "#10b981",
    textClass: "text-emerald-600 dark:text-emerald-400",
    borderAccent: "border-l-emerald-500 dark:border-l-emerald-400",
    bgClass: "bg-emerald-50/40 dark:bg-emerald-950/20",
    borderClass: "border-emerald-200/60 dark:border-emerald-900/40",
    ringClass: "focus:ring-emerald-400/30",
    tagBg: "bg-emerald-100 dark:bg-emerald-900/40",
  },
};

export function ReflectionCard({ type, value, onChange, index }: ReflectionCardProps) {
  const c = config[type];

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: index * 0.12, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        "relative rounded-2xl border border-l-4 flex flex-col gap-0 shadow-sm overflow-hidden",
        c.bgClass,
        c.borderClass,
        c.borderAccent
      )}
    >
      {/* Card header */}
      <div className="flex items-center gap-3 px-5 pt-5 pb-4">
        <span
          className={cn(
            "inline-flex items-center justify-center w-9 h-9 rounded-xl text-lg flex-shrink-0",
            c.tagBg
          )}
        >
          {c.icon}
        </span>
        <h2 className={cn("font-bold text-base sm:text-lg tracking-tight leading-tight", c.textClass)}>
          {c.label}
        </h2>
      </div>

      {/* Divider */}
      <div className={cn("h-px mx-5", "bg-border/40")} />

      {/* Textarea */}
      <div className="relative flex-1 px-5 pt-4 pb-5">
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={c.placeholder}
          data-testid={`textarea-${type}`}
          rows={6}
          className={cn(
            "w-full resize-none bg-transparent text-[15px] leading-relaxed",
            "text-foreground placeholder:text-muted-foreground/50",
            "outline-none focus:outline-none border-none ring-0 focus:ring-0",
            "font-normal"
          )}
          style={{ caretColor: c.accentHex }}
        />
        {value.length > 0 && (
          <div className="absolute bottom-5 right-5 text-[11px] font-medium text-muted-foreground/50 tabular-nums pointer-events-none">
            {value.length}
          </div>
        )}
      </div>
    </motion.div>
  );
}
