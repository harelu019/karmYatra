import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, Cloud, Loader2 } from "lucide-react";

interface DraftIndicatorProps {
  savingState: 'idle' | 'saving' | 'saved';
  isSaved?: boolean;
}

export function DraftIndicator({ savingState, isSaved }: DraftIndicatorProps) {
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground select-none">
      <AnimatePresence mode="wait">
        {savingState === 'saving' && (
          <motion.div
            key="saving"
            initial={{ opacity: 0, y: -3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.15 }}
            className="flex items-center gap-1.5 text-primary font-medium"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
            <span>Auto-saving in background...</span>
          </motion.div>
        )}
        {savingState === 'saved' && (
          <motion.div
            key="saved"
            initial={{ opacity: 0, y: -3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.15 }}
            className="flex items-center gap-1 text-emerald-500 font-medium"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Saved to journal</span>
          </motion.div>
        )}
        {savingState === 'idle' && isSaved && (
          <motion.div
            key="synced"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex items-center gap-1.5 text-[11px] text-muted-foreground/80 font-medium"
          >
            <Cloud className="w-3.5 h-3.5 text-emerald-500" />
            <span>Auto-saved & synced</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
