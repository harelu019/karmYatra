import * as React from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

interface DayRatingProps {
  value: number;
  max?: 3 | 5;
  onChange?: (value: number) => void;
  readOnly?: boolean;
  size?: "sm" | "lg";
  className?: string;
}

const RATING_LABELS = ["Tap to rate", "Rough day", "Okay day", "Good day", "Great day", "Amazing day"];

const STAR_SIZE = { sm: "w-3.5 h-3.5", lg: "w-8 h-8 sm:w-9 sm:h-9" };
const GAP = { sm: "gap-0.5", lg: "gap-1.5 sm:gap-2" };
const HIT = { sm: "p-0.5", lg: "p-2.5 sm:p-3" };

export function DayRating({ value, max = 5, onChange, readOnly = false, size = "lg", className }: DayRatingProps) {
  const [hovered, setHovered] = React.useState<number | null>(null);
  const interactive = !readOnly && !!onChange;
  const display = hovered ?? value;

  return (
    <div className={cn("flex flex-col items-center gap-1.5", className)}>
      <div
        className={cn("flex items-center", GAP[size])}
        role={interactive ? "radiogroup" : undefined}
        aria-label="Rate your day"
      >
        {Array.from({ length: max }, (_, index) => index + 1).map((star) => {
          const filled = star <= display;
          if (!interactive) {
            return (
              <span
                key={star}
                data-testid={`star-rating-${star}`}
                className={cn("rounded-full touch-manipulation cursor-default inline-flex items-center justify-center", HIT[size])}
              >
                <Star
                  className={cn(
                    STAR_SIZE[size],
                    "transition-colors duration-150",
                    filled ? "fill-amber-400 text-amber-500" : "text-muted-foreground/30"
                  )}
                />
              </span>
            );
          }
          return (
            <button
              key={star}
              type="button"
              onClick={() => onChange?.(value === star ? 0 : star)}
              onMouseEnter={() => setHovered(star)}
              onMouseLeave={() => setHovered(null)}
              data-testid={`star-rating-${star}`}
              aria-label={`${star} star${star > 1 ? "s" : ""}`}
              aria-pressed={value >= star}
              className={cn(
                "rounded-full transition-transform touch-manipulation",
                HIT[size],
                "hover:scale-110 active:scale-90 cursor-pointer"
              )}
            >
              <Star
                className={cn(
                  STAR_SIZE[size],
                  "transition-colors duration-150",
                  filled ? "fill-amber-400 text-amber-500" : "text-muted-foreground/30"
                )}
              />
            </button>
          );
        })}
      </div>
      {interactive && size === "lg" && (
        <span className="text-xs font-medium text-muted-foreground h-4">
          {max === 3 && display ? `${display} of ${max} stars` : RATING_LABELS[display]}
        </span>
      )}
    </div>
  );
}
