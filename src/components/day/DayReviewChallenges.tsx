// Shows challenge outcomes during Day Closure and applies edits through shared challenge controls.

import { useRef, useState } from 'react';
import { Award } from 'lucide-react';
import { ChallengeDateActions, ChallengeOutcome, ChallengeOutcomeControls } from '@/components/challenges/ChallengeOutcome';
import { Button } from '@/components/ui/button';
import { useChallengeActions, useDayChallenges } from '@/hooks/useDayChallenges';
import { formatTaskDate } from '@/utils/taskLists';
import { formatChallengesSectionPreview } from '@/utils/dayClosurePresentation';
import { DayReviewGrid, DayReviewItem } from './DayReviewItem';
import { DayReviewSection } from './DayReviewSection';

export function DayReviewChallenges({
  dateId,
  todayId,
  onBusyChange,
  open,
  onOpenChange,
}: {
  dateId: string;
  todayId: string;
  onBusyChange: (busy: boolean) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { challenges, loading, error, reload, pendingChanges, queuedChangeErrors } = useDayChallenges(dateId);
  const actions = useChallengeActions();
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [feedback, setFeedback] = useState('');
  const saving = useRef(false);
  const statusMessage = useRef<HTMLParagraphElement>(null);
  const updateFeedback = (message: string) => { setSaveError(''); setFeedback(message); };

  const metCount = challenges.filter((c) => c.status === 'met').length;
  const openCount = challenges.filter((c) => c.status === 'open').length;
  const summary = formatChallengesSectionPreview({
    loading,
    error: error ? 'Could not load' : null,
    total: challenges.length,
    met: metCount,
    open: openCount,
  });

  const save = async (action: () => Promise<void>, errorMsg: string) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    onBusyChange(true);
    setSaveError('');
    setFeedback('');
    try {
      await action();
      return true;
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : errorMsg);
    } finally {
      saving.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  };

  return (
    <DayReviewSection
      title="Challenges"
      icon={Award}
      tone="primary"
      summary={summary}
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
    >
      {saveError && <p role="alert" className="text-xs text-destructive">{saveError}</p>}
      {pendingChanges > 0 && <p role="status" className="text-xs text-muted-foreground">Challenge moves are saved on this device, awaiting confirmation.</p>}
      {queuedChangeErrors.map(message => <p role="alert" key={message} className="text-xs text-destructive">{message} Review queued changes in Sync status.</p>)}
      <p role="status" ref={statusMessage} tabIndex={-1} className={feedback ? 'text-xs font-medium text-primary' : 'sr-only'}>{feedback}</p>
      {busy && <p role="status" className="text-xs text-muted-foreground">Saving challenge…</p>}
      {error ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-xs text-muted-foreground">Could not load challenges for this day.</p>
          <Button type="button" size="sm" variant="outline" onClick={reload}>Retry</Button>
        </div>
      ) : loading ? (
        <p role="status" className="text-xs text-muted-foreground">Loading challenges…</p>
      ) : challenges.length ? (
        <DayReviewGrid>
          {challenges.map(challenge => (
            <DayReviewItem
              key={challenge.id}
              title={challenge.title}
              notes={challenge.notes}
              className={`day-review-result day-review-result--${challenge.status === 'met' ? 'success' : challenge.status === 'unmet' ? 'skipped' : 'pending'}`}
              detail={<ChallengeOutcome status={challenge.status} />}
              actions={
                <div className="space-y-1 sm:space-y-1.5">
                  <ChallengeOutcomeControls
                    title={challenge.title}
                    status={challenge.status}
                    busy={busy}
                    onChange={status => save(() => actions.setStatus(challenge.id, status), 'Could not save the challenge outcome. Please retry.')}
                  />
                  <ChallengeDateActions
                    challenge={challenge}
                    isToday={dateId === todayId}
                    busy={busy}
                    onKeep={() => updateFeedback(dateId === todayId ? 'Challenge kept for today.' : `Challenge kept on ${formatTaskDate(dateId)}.`)}
                    onMove={nextDate => {
                      void save(() => actions.reschedule(challenge, nextDate), 'Could not reschedule this challenge. Please retry.')
                        .then(saved => {
                          if (!saved) return;
                          updateFeedback(`Challenge scheduled for ${formatTaskDate(nextDate)}.`);
                          if (challenge.status === 'open') statusMessage.current?.focus({ preventScroll: true });
                        });
                    }}
                  />
                </div>
              }
            />
          ))}
        </DayReviewGrid>
      ) : (
        <p className="text-xs text-muted-foreground">No challenges saved for this day.</p>
      )}
    </DayReviewSection>
  );
}
