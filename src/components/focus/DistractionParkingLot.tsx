import * as React from "react";
import { Plus, Trash2, BrainCircuit } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

interface DistractionParkingLotProps {
  distractions: string[];
  onAdd: (thought: string) => void;
  onRemove: (index: number) => void;
}

export function DistractionParkingLot({
  distractions,
  onAdd,
  onRemove,
}: DistractionParkingLotProps) {
  const [thought, setThought] = React.useState("");

  const handleAdd = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!thought.trim()) return;
    onAdd(thought.trim());
    setThought("");
  };

  return (
    <div className="app-section flex flex-col gap-3 border-t border-border/40 pt-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center">
            <BrainCircuit className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
            Distraction Parking Lot
          </span>
        </div>
        <span className="text-[11px] text-muted-foreground font-mono">
          {distractions.length} parked
        </span>
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">
        Got a random impulse or stray thought? Park it here so your brain can let go and stay in deep flow.
      </p>

      <form onSubmit={handleAdd} className="flex gap-2">
        <input
          data-focus-distraction-input
          aria-label="Thought to park for later"
          type="text"
          value={thought}
          onChange={(e) => setThought(e.target.value)}
          placeholder="e.g. Reply to a message, note an idea..."
          className="app-control min-w-0 flex-1 px-3 py-1.5 rounded-xl border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/60"
        />
        <button
          type="submit"
          disabled={!thought.trim()}
          className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shadow-sm hover:bg-primary/95 transition disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" />
          Park
        </button>
      </form>

      {distractions.length > 0 && (
        <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto pt-1">
          <AnimatePresence>
            {distractions.map((item, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -8 }}
                className="app-row group flex items-center justify-between gap-2 border-t border-border/30 py-2 text-xs text-foreground"
              >
                <span className="truncate flex-1">{item}</span>
                <button
                  type="button"
                  onClick={() => onRemove(idx)}
                  className="text-muted-foreground hover:text-destructive transition-opacity"
                  aria-label={`Remove parked thought: ${item}`}
                  title="Remove thought"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
