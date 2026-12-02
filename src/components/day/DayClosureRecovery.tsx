import { Suspense, lazy, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { RotateCcw, BookOpen } from 'lucide-react';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useSettings } from '@/context/SettingsContext';
import { notificationMotion } from '@/lib/uiMotion';
import { toast } from '@/lib/toast';

const EndDayModal = lazy(() => import('./EndDayModal').then((module) => ({ default: module.EndDayModal })));

/** Mounted below the focus timer provider, independently of the current page. */
export function DayClosureRecovery() {
  const { pendingReviews, reviewRecoveryError, retryPendingReview } = useDayCycle();
  const { settings } = useSettings();
  const systemReducedMotion = useReducedMotion();
  const reducedMotion = Boolean(settings.reduceMotion || systemReducedMotion);
  const [reviewDate, setReviewDate] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const showBanner = pendingReviews.length > 0 || Boolean(reviewRecoveryError);
  return <>
    <AnimatePresence initial={false}>
      {showBanner && (
        <motion.aside
          key="day-closure-recovery"
          {...notificationMotion(reducedMotion)}
          aria-label="Saved day reviews"
          className="app-glass-surface fixed top-16 right-3 z-40 max-h-[40vh] w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-amber-500/30 bg-card p-4 shadow-xl sm:top-20 sm:right-5"
        >
          <p className="text-xs font-bold text-foreground">Saved day reviews</p>
          {reviewRecoveryError && <p role="alert" className="mt-2 text-xs text-rose-500">{reviewRecoveryError}</p>}
          <div className="mt-2 space-y-3">{pendingReviews.map(review => <div key={review.id} className="space-y-2 border-t border-border/50 pt-2">
            <p role="status" className="text-xs leading-relaxed text-muted-foreground"><strong className="font-semibold text-foreground">{review.dateId}</strong> · {review.state === 'pending' ? 'Saving your review and task decisions together.' : review.error || 'Your review is kept on this device and needs another save attempt.'}</p>
            {review.state !== 'pending' && <div className="flex flex-wrap gap-2">
              {review.state !== 'conflict' && <button type="button" disabled={retrying === review.id} onClick={async () => {
                setRetrying(review.id);
                try { await retryPendingReview(review); toast.success('Day review saved.'); }
                catch { toast.error('Your review is still kept safely. Check the message and try again.'); }
                finally { setRetrying(null); }
              }} className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" />{retrying === review.id ? 'Saving…' : 'Retry save'}</button>}
              <button type="button" onClick={() => setReviewDate(review.dateId)} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground"><BookOpen className="h-3.5 w-3.5" />Review changes</button>
            </div>}
          </div>)}</div>
        </motion.aside>
      )}
    </AnimatePresence>
    {reviewDate && (
      <Suspense fallback={null}>
        <EndDayModal isOpen dateId={reviewDate} onClose={() => setReviewDate(null)} />
      </Suspense>
    )}
  </>;
}

