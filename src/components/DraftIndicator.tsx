import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, Save } from "lucide-react";

interface DraftIndicatorProps {
  savingState: 'idle' | 'saving' | 'saved';
}

export function DraftIndicator({ savingState }: DraftIndicatorProps) {
  return (
    <AnimatePresence mode="wait">
      {savingState !== 'idle' && (
        <motion.div
          key={savingState}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2 }}
          className="flex items-center gap-1.5 text-xs text-muted-foreground select-none"
        >
          {savingState === 'saving' && (
            <>
              <Save className="w-3.5 h-3.5 animate-pulse text-primary" />
              <span>Auto-saving draft...</span>
            </>
          )}
          {savingState === 'saved' && (
            <span className="flex items-center gap-1 text-emerald-500 font-medium">
              <Check className="w-3.5 h-3.5" />
              Saved
            </span>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
