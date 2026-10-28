import { AnimatePresence, motion } from 'framer-motion';
import { Keyboard, X } from 'lucide-react';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { NAV_SHORTCUTS, SEQUENCE_KEY } from '@/hooks/useKeyboardShortcuts';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function ShortcutRow({ keys, label }: { keys: string[]; label: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <span className="text-sm text-foreground">{label}</span>
      <KbdGroup>
        {keys.map((k, i) => (
          <span key={i} className="flex items-center gap-1">
            <Kbd>{k}</Kbd>
            {i < keys.length - 1 && (
              <span className="text-[10px] text-muted-foreground">then</span>
            )}
          </span>
        ))}
      </KbdGroup>
    </div>
  );
}

export function KeyboardShortcutsModal({ isOpen, onClose }: KeyboardShortcutsModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            data-shortcuts-help="true"
            className="fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-hidden rounded-t-2xl border border-border bg-popover shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-primary" />
                <h2 className="text-base font-bold text-foreground">Keyboard Shortcuts</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Close keyboard shortcuts"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[calc(85vh-73px)] overflow-y-auto p-5">
              <section>
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Jump to a tab
                </p>
                <p className="mb-2 text-xs text-muted-foreground">
                  Press <Kbd>{SEQUENCE_KEY}</Kbd> then a letter.
                </p>
                <div className="divide-y divide-border/60">
                  {NAV_SHORTCUTS.map((s) => (
                    <ShortcutRow key={s.href} keys={[SEQUENCE_KEY, s.key]} label={s.label} />
                  ))}
                </div>
              </section>

              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Daily blocks page
                </p>
                <div className="divide-y divide-border/60">
                  <ShortcutRow keys={['←']} label="Switch to Today" />
                  <ShortcutRow keys={['→']} label="Switch to Tomorrow" />
                </div>
              </section>

              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Schedule tab
                </p>
                <div className="divide-y divide-border/60">
                  <ShortcutRow keys={['D']} label="Switch to Day view" />
                  <ShortcutRow keys={['W']} label="Switch to Week view" />
                  <ShortcutRow keys={['M']} label="Switch to Month view" />
                </div>
              </section>

              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Focus Ecosystem
                </p>
                <div className="divide-y divide-border/60">
                  <ShortcutRow keys={['Shift', 'F']} label="Toggle Focus workspace (press again to return)" />
                  <ShortcutRow keys={['Space']} label="Start / Pause timer" />
                  <ShortcutRow keys={['S']} label="Skip phase" />
                  <ShortcutRow keys={['E']} label="End early" />
                  <ShortcutRow keys={['M']} label="Switch mode (Pomodoro / Ultradian)" />
                </div>
              </section>
              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  General
                </p>
                <div className="divide-y divide-border/60">
                  <ShortcutRow keys={['?']} label="Show this menu" />
                  <ShortcutRow keys={['Esc']} label="Close this menu" />
                </div>
              </section>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
