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
    emoji: "💭",
    label: "Where I Fell Short",
    sublabel: "Be honest — growth starts with clarity",
    placeholder: "What tripped you up today? What would you undo if you could...",
    accentHex: "#f43f5e",
    textClass: "text-rose-600 dark:text-rose-400",
    borderAccent: "border-l-rose-500 dark:border-l-rose-400",
    bgClass: "bg-rose-50/50 dark:bg-rose-950/20",
    borderClass: "border-rose-200/70 dark:border-rose-900/50",
    iconBg: "bg-rose-100 dark:bg-rose-900/50",
    charClass: "text-rose-400/70 dark:text-rose-500/60",
  },
  good: {
    emoji: "⭐",
    label: "What I'm Proud Of",
    sublabel: "Celebrate every win — big or small",
    placeholder: "What did you do well today? What made you smile...",
    accentHex: "#f59e0b",
    textClass: "text-amber-600 dark:text-amber-400",
    borderAccent: "border-l-amber-500 dark:border-l-amber-400",
    bgClass: "bg-amber-50/50 dark:bg-amber-950/20",
    borderClass: "border-amber-200/70 dark:border-amber-900/50",
    iconBg: "bg-amber-100 dark:bg-amber-900/50",
    charClass: "text-amber-400/70 dark:text-amber-500/60",
  },
  improve: {
    emoji: "🌱",
    label: "Tomorrow's Intentions",
    sublabel: "One small step is all it takes",
    placeholder: "What's one thing you'll do differently tomorrow...",
    accentHex: "#10b981",
    textClass: "text-emerald-600 dark:text-emerald-400",
    borderAccent: "border-l-emerald-500 dark:border-l-emerald-400",
    bgClass: "bg-emerald-50/50 dark:bg-emerald-950/20",
    borderClass: "border-emerald-200/70 dark:border-emerald-900/50",
    iconBg: "bg-emerald-100 dark:bg-emerald-900/50",
    charClass: "text-emerald-400/70 dark:text-emerald-500/60",
  },
};

export function ReflectionCard({ type, value, onChange, index }: ReflectionCardProps) {
  const c = config[type];
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;

    requestAnimationFrame(() => {
      el.style.height = "auto";
      el.style.height = `${Math.max(el.scrollHeight, 120)}px`;
    });
  };

  React.useEffect(() => {
    autoResize();
  }, [value]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: index * 0.1, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        "relative rounded-2xl border border-l-[5px] overflow-hidden shadow-sm hover:shadow-md transition-shadow duration-300 h-full flex flex-col",
        c.bgClass,
        c.borderClass,
        c.borderAccent
      )}
    >
      {/* Header */}
      <div className="flex items-start gap-3.5 px-5 pt-5 pb-3.5 flex-shrink-0">
        <div className={cn(
          "w-10 h-10 rounded-xl flex items-center justify-center text-xl flex-shrink-0 shadow-sm",
          c.iconBg
        )}>
          {c.emoji}
        </div>
        <div className="min-w-0 pt-0.5">
          <h2 className={cn("font-bold text-base sm:text-[17px] leading-tight tracking-tight", c.textClass)}>
            {c.label}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
            {c.sublabel}
          </p>
        </div>
      </div>

      {/* Divider */}
      <div className="h-px mx-5 bg-border/40 flex-shrink-0" />

      {/* Textarea */}
      <div className="relative px-5 pt-4 pb-5 flex-1 flex flex-col">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => { onChange(e.target.value); autoResize(); }}
          placeholder={c.placeholder}
          data-testid={`textarea-${type}`}
          rows={4}
          className={cn(
            "w-full resize-none bg-transparent text-[15px] leading-relaxed flex-1",
            "text-foreground placeholder:text-muted-foreground/45",
            "outline-none focus:outline-none border-none ring-0 focus:ring-0",
            "font-normal min-h-[120px]"
          )}
          style={{ caretColor: c.accentHex, height: "auto" }}
        />
        {value.length > 0 && (
          <span className={cn(
            "absolute bottom-5 right-5 text-[11px] font-medium tabular-nums pointer-events-none",
            c.charClass
          )}>
            {value.length}
          </span>
        )}
      </div>
    </motion.div>
  );
}
