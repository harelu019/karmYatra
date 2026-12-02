import * as React from "react";
import { Check, Cloud, Loader2 } from "lucide-react";

interface DraftIndicatorProps {
  savingState: 'idle' | 'saving' | 'saved';
  isSaved?: boolean;
}

export function DraftIndicator({ savingState, isSaved }: DraftIndicatorProps) {
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground select-none">
      {savingState === 'saving' && (
        <div
          key="saving"
          className="ui-enter-fade flex items-center gap-1.5 text-primary font-medium"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
          <span>Auto-saving in background...</span>
        </div>
      )}
      {savingState === 'saved' && (
        <div
          key="saved"
          className="ui-enter-fade flex items-center gap-1 text-emerald-500 font-medium"
        >
          <Check className="w-3.5 h-3.5" />
          <span>Saved to journal</span>
        </div>
      )}
      {savingState === 'idle' && isSaved && (
        <div
          key="synced"
          className="ui-enter-fade flex items-center gap-1.5 text-[11px] text-muted-foreground/80 font-medium"
        >
          <Cloud className="w-3.5 h-3.5 text-emerald-500" />
          <span>Auto-saved & synced</span>
        </div>
      )}
    </div>
  );
}
