import { FEATURES } from '@/lib/features';
import { useRef, useState } from 'react';
import { Check, Keyboard } from 'lucide-react';
import { Link } from 'wouter';
import { Kbd } from '@/components/ui/kbd';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { REMAPPABLE_SHORTCUTS, shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { splitBinding } from '@/utils/keyboardPolicy';
import { useSettings } from '@/context/SettingsContext';

const sections: Record<string, string> = {
  '/': 'list', '/tasks': 'tasks', '/schedule': 'schedule', '/focus': 'focus', '/daily-blocks': 'day', '/analysis': 'analysis', '/accomplishments': 'archive',
};
const tabs = ['This screen', 'All shortcuts', 'Practice'] as const;
const samples = ['Read today’s plan', 'Review a sample task', 'Try the next item'];

export function KeyboardShortcutsModal({ isOpen, onClose, opener, route }: {
  isOpen: boolean; onClose: () => void; opener?: HTMLElement | null; route: string;
}) {
  const { settings } = useSettings();
  const [view, setView] = useState<typeof tabs[number]>('This screen');
  const [query, setQuery] = useState('');
  const [practice, setPractice] = useState(0);
  const [done, setDone] = useState<number[]>([]);
  const changing = useRef(false);
  const [announcement, setAnnouncement] = useState('');
  const bindings = settings.keyboardBindings;
  const practiceKey = (id: string, fallback: string) => shortcutBinding(bindings, id) || fallback;
  const keys = (id: string) => shortcutBinding(bindings, id);
  const scope = sections[route] ?? 'list';
  const rows = REMAPPABLE_SHORTCUTS.filter(action => {
    if (action.id === 'nav:b' && !FEATURES.taskBoards) return false;
    const text = query.toLowerCase().trim();
    if (text) return `${action.label} ${keys(action.id)}`.toLowerCase().includes(text);
    if (view === 'All shortcuts') return true;
    return ['nav:list', 'commandPalette', 'help', 'quickAdd', 'quickSchedule', 'tab:previous', 'tab:next'].includes(action.id) ||
      action.id.startsWith(`${scope}:`) || (scope === 'tasks' && action.id.startsWith('list:')) ||
      (route === '/' && ['nav:challenges', 'nav:start-day', 'nav:close-day'].includes(action.id));
  });

  function reset() {
    setView('This screen');
    setQuery('');
    setPractice(0);
    setDone([]);
    setAnnouncement('');
  }

  return <Dialog open={isOpen} onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent data-shortcuts-help className="max-h-[85dvh] max-w-xl overflow-hidden"
      onOpenAutoFocus={event => {
        const input = document.getElementById('shortcut-guide-search');
        if (input) { event.preventDefault(); input.focus(); }
      }}
      onCloseAutoFocus={event => {
        reset();
        if (changing.current) { changing.current = false; event.preventDefault(); return; }
        if (opener?.isConnected && opener.getClientRects().length) {
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }
      }}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Keyboard aria-hidden="true" className="size-5 text-primary" /> Keyboard shortcuts</DialogTitle>
        <DialogDescription>Find a shortcut, change its keys, or practise with sample tasks.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="Shortcut guide view">
        {tabs.map(tab => <button type="button" key={tab} aria-pressed={view === tab}
          onClick={() => { setQuery(''); setView(tab); }}
          className="rounded-lg px-2 py-2 text-sm font-medium transition-colors aria-pressed:bg-background aria-pressed:text-primary">{tab}</button>)}
      </div>
      {view === 'Practice' ? <section aria-label="Keyboard practice" className="space-y-3"
        onKeyDown={event => {
          if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute('data-practice-task')) return;
          if (shortcutMatches(event.nativeEvent, practiceKey('list:previous', 'ArrowUp')) || shortcutMatches(event.nativeEvent, practiceKey('list:next', 'ArrowDown'))) {
            const next = Math.max(0, Math.min(samples.length - 1, practice + (shortcutMatches(event.nativeEvent, practiceKey('list:previous', 'ArrowUp')) ? -1 : 1)));
            event.preventDefault();
            document.getElementById(`practice-task-${next}`)?.focus();
          } else if (shortcutMatches(event.nativeEvent, practiceKey('list:complete', 'Space'))) {
            event.preventDefault();
            setDone(previous => previous.includes(practice) ? previous.filter(index => index !== practice) : [...previous, practice]);
          }
        }}>
        <p className="text-sm text-muted-foreground">Focus a sample task. Use <Kbd>{keys('list:previous') || '↑'}</Kbd> and <Kbd>{keys('list:next') || '↓'}</Kbd> to move, <Kbd>Enter</Kbd> to inspect, and <Kbd>{keys('list:complete') || 'Space'}</Kbd> to complete it.</p>
        {samples.map((sample, index) => <button type="button" key={sample} id={`practice-task-${index}`} data-practice-task
          onFocus={() => setPractice(index)} onClick={() => setAnnouncement(`Sample details opened for “${sample}”.`)}
          className="app-row flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm">
          {done.includes(index) ? <><Check aria-hidden="true" className="size-4 text-emerald-600" /><span className="sr-only">Completed </span></> : <span aria-hidden="true" className="size-4 rounded-full border border-border" />}
          <span className={done.includes(index) ? 'line-through' : ''}>{sample}</span>
        </button>)}
        <p aria-live="polite" className="min-h-5 text-xs text-muted-foreground">{announcement || `${done.length} of ${samples.length} samples completed`}</p>
      </section> : <>
        <input id="shortcut-guide-search" type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Search actions or keys" aria-label="Search keyboard shortcuts"
          className="min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm" />
        <div className="max-h-[45dvh] divide-y divide-border/70 overflow-y-auto overscroll-contain" aria-label="Shortcut results">
          {rows.map(({ id, label }) => <div className="flex items-center gap-2 py-2" key={id}>
            <span className="min-w-0 flex-1 text-sm">{label}</span>
            {keys(id) ? splitBinding(keys(id)).map((key, index) => <span className="flex items-center gap-1" key={index}>
              {index > 0 && <span className="text-[10px] text-muted-foreground">then</span>}<Kbd>{key}</Kbd>
            </span>) : <span className="text-xs text-muted-foreground">Unassigned</span>}
            <Link href={`/settings?category=keyboard&shortcut=${encodeURIComponent(id)}`}
              onClick={() => { changing.current = true; onClose(); }} aria-label={`Change keys for ${label}`} className="rounded p-1 text-xs text-primary hover:underline">Change</Link>
          </div>)}
          {!rows.length && <p className="py-4 text-sm text-muted-foreground">No shortcuts match your search.</p>}
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
