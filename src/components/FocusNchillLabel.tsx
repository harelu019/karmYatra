import * as React from 'react';

/** Branded label for the FocusNchill tab with a smaller connecting "N". */
export function FocusNchillLabel({ className }: { className?: string }) {
  return (
    <span className={className}>
      Focus
      <span className="mx-[0.02em] text-[0.72em] font-semibold opacity-85">N</span>
      chill
    </span>
  );
}
