import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { BrainCircuit, FileText, X } from 'lucide-react';
import { DistractionParkingLot } from './DistractionParkingLot';
import type { FocusTimer } from './FocusStage';
import './focus-notes.css';

export function FocusNotesPill({ timer, immersive = false }: { timer: FocusTimer; immersive?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const session = timer.activeSession;
  const descriptionId = React.useId();
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${immersive ? 'border-white/15 text-white/65 hover:bg-white/5 hover:text-white' : 'border-border/60 text-muted-foreground hover:text-foreground'}`}><FileText className="h-3.5 w-3.5" /><BrainCircuit className="h-3.5 w-3.5" />Notes & distractions</Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="focus-notes-overlay fixed inset-0 z-[10030] bg-black/70 surface-tint" />
      <Dialog.Content aria-describedby={descriptionId} className="app-popup-surface focus-notes-dialog outline-none fixed left-1/2 top-1/2 z-[10031] max-h-[90dvh] w-[min(94vw,680px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl border border-foreground/10 bg-card p-5 text-foreground sm:p-6">
        <div className="flex items-center justify-between"><Dialog.Title className="font-serif text-2xl font-semibold">Notes & distractions</Dialog.Title><Dialog.Close aria-label="Close notes" className="rounded-lg p-2 hover:bg-muted"><X className="h-4 w-4" /></Dialog.Close></div>
        <Dialog.Description id={descriptionId} className="mb-5 mt-1 text-xs text-muted-foreground">Keep a note or park a thought for later.</Dialog.Description>
        <div className="space-y-5"><label className="block"><span className="mb-3 block text-xs font-semibold">Session notes</span><textarea rows={4} value={session?.notes || ''} onChange={event => timer.updateNotes(event.target.value)} placeholder="Insights, references, or what to pick up next…" className="app-control w-full resize-y rounded-xl border border-border/50 bg-background/60 p-3 text-sm outline-none focus:ring-1 focus:ring-primary" /></label><DistractionParkingLot distractions={session?.distractions || []} onAdd={timer.addDistraction} onRemove={timer.removeDistraction} /></div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
