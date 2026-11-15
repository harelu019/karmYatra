import { surfaceMotion, UI_TRANSITION } from '@/lib/uiMotion';
import { promiseHealLimit, promiseBreakCount, promiseHealCount } from '@/utils/promiseHealing';
import { motion } from 'framer-motion';
import { formatCommitmentDate } from '@/utils/commitmentDates';
import { CommitmentCarousel } from './CommitmentCarousel';
import { useState, type CSSProperties, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, Pencil, RotateCcw, Unplug, X } from 'lucide-react';
import type { WallItem } from '@/utils/goalWall';

/** The same accessible detail and action surface for both walls. */
export type HeaderSpotlightAnchor = { x: number; top: number; trigger: HTMLButtonElement };

export function CommitmentSpotlight<T extends WallItem>({ item, kind, onClose, onEdit, onStatus, onHeal, statusNeedsConnection = false, anchor, children }: {
  item: T; kind: 'goal' | 'promise'; onClose: () => void; onEdit: (item: T) => void;
  onStatus: (item: T, status: 'active' | 'completed' | 'broken') => Promise<void>;
  statusNeedsConnection?: boolean;
  onHeal?: (item: T) => Promise<void>;
  anchor?: HeaderSpotlightAnchor;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const changeStatus = async (status: 'active' | 'completed' | 'broken') => {
    setBusy(true); setError('');
    try { await onStatus(item, status); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save this change. Please try again.'); }
    finally { setBusy(false); }
  };
  const broken = item.status === 'broken';
  const heals = promiseHealCount(item);
  const healLimit = promiseHealLimit(item);
  const heal = async () => {
    if (!onHeal || busy) return;
    setBusy(true); setError('');
    try { await onHeal(item); }
    catch (failure) {
      const offline = failure instanceof Error && 'code' in failure && ['unavailable', 'failed-precondition'].includes(String(failure.code));
      setError(offline ? 'Cloud promises need an internet connection to heal. Please reconnect and try again.' : failure instanceof Error ? failure.message : 'Could not heal this promise. Please try again.');
    }
    finally { setBusy(false); }
  };
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal forceMount>
      <Dialog.Overlay forceMount asChild><motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={anchor ? surfaceMotion().transition : UI_TRANSITION} className={anchor ? "fixed inset-0 z-[105] bg-black/40" : "fixed inset-0 z-50 bg-black/75 surface-tint"} /></Dialog.Overlay>
      <Dialog.Content forceMount asChild aria-describedby="commitment-notes" onCloseAutoFocus={event => {
        event.preventDefault();
        if (anchor?.trigger.isConnected) { anchor.trigger.focus({ preventScroll: true }); return; }
        document.querySelector<HTMLElement>(`[data-goal-id="${CSS.escape(item.id)}"] button`)?.focus();
      }}>
      <motion.div {...surfaceMotion()} {...(anchor ? {
        initial: { y: '-1.5rem', opacity: 0, scale: .97 }, animate: { y: 0, opacity: 1, scale: 1 }, exit: { y: '-1rem', opacity: 0 },
        transition: surfaceMotion().transition,
        style: { '--header-goal-x': anchor.x + 'px', '--header-goal-top': anchor.top + 'px' } as CSSProperties,
      } : {})} className={`app-popup-surface fixed overflow-y-auto overscroll-contain border border-border bg-card p-5 shadow-xl sm:p-8 ${anchor ? 'header-goal-drawer z-[106]' : 'app-glass-surface inset-x-0 top-[5dvh] z-50 mx-auto max-h-[90dvh] w-[min(94vw,900px)] rounded-[var(--app-radius-panel)]'}`}>
        {!!item.images?.length && <CommitmentCarousel images={item.images} title={item.title} broken={broken} className="mb-5 h-[min(32dvh,300px)]" />}
        <div className="flex items-start justify-between gap-4">
          <div><p className={`mb-2 text-[10px] font-bold uppercase tracking-[.2em] ${broken ? 'text-muted-foreground' : 'text-primary'}`}>{kind} · {item.status === 'active' ? ['at-risk', 'off-track', 'medium'].includes(item.health) ? 'At risk' : 'On track' : item.status}</p>
            <Dialog.Title className="break-words font-serif text-3xl font-bold leading-tight">{item.title}</Dialog.Title></div>
          <Dialog.Close disabled={busy} aria-label={`Close expanded ${kind}`} className="shrink-0 rounded-xl p-2 hover:bg-muted"><X className="h-5 w-5" /></Dialog.Close>
        </div>
        <p id="commitment-notes" className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{item.description || 'No notes added yet.'}</p>
        {kind === 'promise' && <p className="mt-3 text-xs font-medium text-muted-foreground">Breaks: {promiseBreakCount(item)} · Lifetime heals used: {heals}/{healLimit}{item.healedAt?.length ? ` · Last healed ${formatCommitmentDate(item.healedAt[item.healedAt.length - 1])}` : ''}</p>}
        {broken && <p className="mt-4 rounded-xl border border-border bg-muted/30 p-3 text-xs text-muted-foreground">{kind === 'promise' ? heals >= healLimit ? 'This promise has reached its lifetime heal limit and stays broken. Settings changes apply only to new promises.' : `A fresh start is still possible. Healing uses one of this promise’s allowed heals. ${healLimit - heals} ${healLimit - heals === 1 ? 'heal remains' : 'heals remain'}.` : 'A broken commitment is still part of your journey. Restore it whenever you are ready to try again.'}</p>}
        <dl className="mt-5 grid gap-4 rounded-2xl border border-border/60 bg-background/35 p-4 sm:grid-cols-2">
          <div><dt className="mb-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Added</dt><dd className="text-sm leading-relaxed"><time dateTime={item.createdAt}>{formatCommitmentDate(item.createdAt)}</time></dd></div>
          <div><dt className="mb-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Finished</dt><dd className="text-sm leading-relaxed">{item.completedAt ? <time dateTime={item.completedAt}>{formatCommitmentDate(item.completedAt)}</time> : item.status === 'completed' ? 'Completion date not recorded' : 'Not finished yet'}</dd></div>
        </dl>
        {children}
        {statusNeedsConnection && <p role="status" className="mt-4 text-xs leading-relaxed text-muted-foreground">{busy ? 'Confirming this change with the server…' : 'Status changes and healing require an internet connection.'}</p>}
        {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
        <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-4">
          <button disabled={busy} type="button" onClick={() => { onClose(); onEdit(item); }} className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-xs font-semibold hover:bg-muted disabled:opacity-50"><Pencil className="h-4 w-4" />Edit {kind}</button>
          {broken && kind === 'promise' ? <button disabled={busy || heals >= healLimit || !onHeal} type="button" onClick={() => void heal()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"><RotateCcw className="h-4 w-4" />{busy ? 'Healing…' : heals >= healLimit ? 'No heals remaining' : `Heal promise · ${healLimit - heals} left`}</button> : <button disabled={busy} type="button" onClick={() => void changeStatus(item.status === 'completed' || broken ? 'active' : 'completed')} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">{item.status === 'completed' || broken ? <RotateCcw className="h-4 w-4" /> : <Check className="h-4 w-4" />}{busy ? 'Saving…' : broken ? `Restore ${kind}` : item.status === 'completed' ? `Reopen ${kind}` : `Complete ${kind}`}</button>}
          {item.status === 'active' && <button disabled={busy} type="button" onClick={() => void changeStatus('broken')} className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:opacity-50"><Unplug className="h-4 w-4" />Mark as broken</button>}
        </div>
      </motion.div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
