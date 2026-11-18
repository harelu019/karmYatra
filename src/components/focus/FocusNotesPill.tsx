import { useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { DistractionParkingLot } from './DistractionParkingLot';
import type { FocusTimer } from './FocusStage';
import { ImmersivePopover } from './ImmersivePopover';

export function FocusNotesPill({ timer, immersive = false }: { timer: FocusTimer; immersive?: boolean }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const session = timer.activeSession;
  const trigger = <><FileText className="size-3.5" aria-hidden="true" />Notes &amp; distractions</>;
  const fields = <div className="space-y-5">
    <label className="block">
      <span className="mb-2 block text-xs font-semibold">Session notes</span>
      <textarea rows={4} value={session?.notes || ''} onChange={event => timer.updateNotes(event.target.value)}
        placeholder="Insights, references, or what to pick up next…"
        className="app-control w-full resize-y rounded-xl border border-border bg-background p-3 text-sm text-foreground outline-none focus:ring-1 focus:ring-primary" />
    </label>
    <DistractionParkingLot distractions={session?.distractions || []} onAdd={timer.addDistraction} onRemove={timer.removeDistraction} />
  </div>;

  if (immersive) return <ImmersivePopover label="Notes and distractions" width="480px" trigger={trigger}>
    <div className="space-y-4 p-4">
      <h2 className="text-sm font-semibold">Notes &amp; distractions</h2>
      {fields}
    </div>
  </ImmersivePopover>;

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger ref={triggerRef} className="focus-utility-pill">{trigger}</DialogTrigger>
    <DialogContent contextual anchorElement={triggerRef.current} overlayClassName="z-[10030] bg-black/70"
      className="z-[10031] max-h-[90dvh] w-[min(94vw,680px)] max-w-none overflow-y-auto rounded-3xl [--contextual-max-width:680px]">
      <div className="pr-8">
        <DialogTitle className="font-serif text-2xl">Notes &amp; distractions</DialogTitle>
        <DialogDescription className="mt-1 text-xs">Keep a note or park a thought for later.</DialogDescription>
      </div>
      {fields}
    </DialogContent>
  </Dialog>;
}
