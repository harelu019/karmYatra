import { NotebookPen } from 'lucide-react';
import { useState } from 'react';
import { AnchoredToolPanel } from '@/components/ui/anchored-tool-panel';
import { useFocusToolShortcuts } from '@/hooks/useFocusToolShortcuts';

export function ChillNotesPill({ notes, onChange, immersive = false }: {
  notes: string;
  onChange: (notes: string) => void;
  immersive?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shortcuts = useFocusToolShortcuts(immersive, [{ id: 'focus:notes', focusSelector: 'textarea' }]);
  return <AnchoredToolPanel {...shortcuts} label="Session notes & remarks" immersive={immersive}
    trigger={<><NotebookPen aria-hidden="true" className="size-3.5 shrink-0" /><span className="focus-utility-pill-label truncate">Session notes &amp; remarks</span></>}>
    <textarea aria-label="Session notes and remarks" rows={3} maxLength={5000} value={draft ?? notes}
      onChange={event => { const value = event.target.value; setDraft(value); onChange(value); }} onBlur={() => setDraft(null)}
      className="app-control w-full resize-y rounded-xl border border-border bg-background p-2.5 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary sm:p-3 sm:text-sm"
      placeholder="Insights, mindful reflections, or what to pick up next…" />
  </AnchoredToolPanel>;
}
