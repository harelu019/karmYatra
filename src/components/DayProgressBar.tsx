import { useEffect, useState } from 'react';

/** Fraction (0-1) of the current day elapsed, based on the local wall clock. */
function getDayProgress(): number {
  const now = new Date();
  const secondsElapsed =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  return secondsElapsed / 86400;
}

/**
 * Thin, full-width strip whose fill grows through the day (00:00 -> 100% at 23:59:59).
 * Meant to sit at the very top of the sticky Navbar header, above the main nav row.
 */
export function DayProgressBar() {
  const [progress, setProgress] = useState(getDayProgress);

  useEffect(() => {
    const tick = () => setProgress(getDayProgress());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <div
      className="h-[3px] w-full bg-muted/50"
      role="progressbar"
      aria-label="Progress through the day"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
    >
      <div
        className="h-full bg-gradient-to-r from-primary to-primary/60 transition-[width] duration-500 ease-linear"
        style={{ width: `${progress * 100}%` }}
      />
    </div>
  );
}
