import { AnimatePresence, motion } from 'framer-motion';
import { Keyboard, X } from 'lucide-react';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { REMAPPABLE_SHORTCUTS, shortcutBinding } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';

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
  const { settings } = useSettings();
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            className="fixed inset-0 z-50 bg-black/75 surface-tint"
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
            className="app-popup-surface fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-hidden rounded-t-2xl border border-border bg-popover shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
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
                  Press the displayed key sequence.
                </p>
                <div className="divide-y divide-border/60">
                  {REMAPPABLE_SHORTCUTS.filter(s => s.id.startsWith('nav:')).map((s) => (
                    <ShortcutRow key={s.id} keys={shortcutBinding(settings.keyboardBindings, s.id).split(/\s+then\s+/i)} label={s.label} />
                  ))}
                </div>
              </section>

              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Daily blocks page
                </p>
                <div className="divide-y divide-border/60">
                  {REMAPPABLE_SHORTCUTS.filter(s => s.id.startsWith('day:')).map(s => <ShortcutRow key={s.id} keys={[shortcutBinding(settings.keyboardBindings, s.id)]} label={s.label} />)}
                </div>
              </section>

              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Schedule tab
                </p>
                <div className="divide-y divide-border/60">
                  {REMAPPABLE_SHORTCUTS.filter(s => s.id.startsWith('schedule:')).map(s => <ShortcutRow key={s.id} keys={[shortcutBinding(settings.keyboardBindings, s.id)]} label={s.label} />)}
                </div>
              </section>

              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Tasks list</p>
                <div className="divide-y divide-border/60">
                  {REMAPPABLE_SHORTCUTS.filter(s => s.id.startsWith('tasks:')).map(s => <ShortcutRow key={s.id} keys={[shortcutBinding(settings.keyboardBindings, s.id)]} label={s.label} />)}
                </div>
              </section>

              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Task editing</p>
                <div className="divide-y divide-border/60">
                  {REMAPPABLE_SHORTCUTS.filter(s => s.id.startsWith('task:')).map(s => <ShortcutRow key={s.id} keys={[shortcutBinding(settings.keyboardBindings, s.id)]} label={s.label} />)}
                </div>
              </section>

              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Focus Ecosystem
                </p>
                <div className="divide-y divide-border/60">
                  {REMAPPABLE_SHORTCUTS.filter(s => s.id.startsWith('focus:') || ['focus', 'pomodoro', 'flow'].includes(s.id)).map(s => <ShortcutRow key={s.id} keys={[shortcutBinding(settings.keyboardBindings, s.id)]} label={s.label} />)}
                </div>
              </section>
              <section className="mt-5 border-t border-border pt-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  General
                </p>
                <div className="divide-y divide-border/60">
                  {REMAPPABLE_SHORTCUTS.filter(s => ['help', 'quickAdd', 'commandPalette'].includes(s.id) || s.id.startsWith('sidebar:')).map(s => <ShortcutRow key={s.id} keys={[shortcutBinding(settings.keyboardBindings, s.id)]} label={s.label} />)}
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
