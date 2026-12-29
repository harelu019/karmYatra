import { FileText } from 'lucide-react';
import { DistractionParkingLot } from './DistractionParkingLot';
import type { FocusTimer } from './FocusStage';
import { AnchoredToolPanel } from '@/components/ui/anchored-tool-panel';
import { useFocusToolShortcuts } from '@/hooks/useFocusToolShortcuts';

export function FocusNotesPill({ timer, immersive = false }: { timer: FocusTimer; immersive?: boolean }) {
  const session = timer.activeSession;
  const shortcuts = useFocusToolShortcuts(immersive, [
    { id: 'focus:notes', focusSelector: 'textarea' },
    { id: 'focus:distraction', focusSelector: '[data-focus-distraction-input]' },
  ]);
  const trigger = <><FileText className="size-3.5 shrink-0" aria-hidden="true" /><span className="focus-utility-pill-label truncate">Notes &amp; distractions</span></>;
  return <AnchoredToolPanel {...shortcuts} label="Notes & distractions" description="Keep a note or park a thought for later." trigger={trigger} immersive={immersive}>
    <div className="space-y-3 sm:space-y-5">
      <label className="block">
        <span className="mb-1.5 block text-xs font-semibold sm:mb-2">Session notes</span>
        <textarea rows={3} value={session?.notes || ''} onChange={event => timer.updateNotes(event.target.value)}
          placeholder="Insights, references, or what to pick up next…"
          className="app-control w-full resize-y rounded-xl border border-border bg-background p-2.5 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary sm:p-3 sm:text-sm" />
      </label>
      <DistractionParkingLot distractions={session?.distractions || []} onAdd={timer.addDistraction} onRemove={timer.removeDistraction} />
    </div>
  </AnchoredToolPanel>;
}
