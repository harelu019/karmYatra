import { useAuth } from "@/context/AuthContext";
import { toast } from "@/lib/toast";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Loader2, Save } from 'lucide-react';
import {
  EMPTY_WEEKLY_REVIEW_RESPONSES,
  type WeeklyReviewResponses,
} from '@/hooks/useWeeklyReview';

interface ReviewFormProps {
  weekId: string;
  initialResponses?: WeeklyReviewResponses;
  onSubmit: (responses: WeeklyReviewResponses) => Promise<void>;
  onCancel: () => void;
  onToggleAccomplishments?: () => void;
  showAccomplishmentsPanel?: boolean;
}

const FIELDS: Array<{
  key: keyof WeeklyReviewResponses;
  label: string;
  placeholder: string;
}> = [
  {
    key: 'goalsProgress',
    label: 'What goals did you progress on this week?',
    placeholder: 'Projects, routines, milestones, personal priorities...',
  },
  {
    key: 'habitAdherence',
    label: 'Which habits did you stick to?',
    placeholder: 'Focus blocks, sleep, exercise, phone boundaries...',
  },
  {
    key: 'challenges',
    label: 'What challenged you this week?',
    placeholder: 'Energy dips, distractions, tough topics, anxiety...',
  },
  {
    key: 'bigWin',
    label: "What's your biggest win this week?",
    placeholder: 'The moment you want future-you to remember.',
  },
];

export function ReviewForm({
  weekId,
  initialResponses,
  onSubmit,
  onCancel,
  onToggleAccomplishments,
  showAccomplishmentsPanel,
}: ReviewFormProps) {
  const { user } = useAuth();
  const draftKey = `lumina:${user?.uid ?? ""}:weekly-review-draft:${weekId}`;
  const pendingSave = useRef<(() => void) | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baseline = useMemo(
    () => initialResponses ?? EMPTY_WEEKLY_REVIEW_RESPONSES,
    [initialResponses]
  );
  const [responses, setResponses] = useState<WeeklyReviewResponses>(baseline);
  const [saving, setSaving] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<number | null>(null);

  useEffect(() => {
    let restored = false;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const draft = JSON.parse(raw) as Partial<WeeklyReviewResponses> & { savedAt?: number };
        setResponses({
          goalsProgress: draft.goalsProgress ?? baseline.goalsProgress,
          habitAdherence: draft.habitAdherence ?? baseline.habitAdherence,
          challenges: draft.challenges ?? baseline.challenges,
          bigWin: draft.bigWin ?? baseline.bigWin,
        });
        setLastDraftSavedAt(draft.savedAt ?? null);
        restored = true;
      }
    } catch {
      restored = false;
    }
    if (!restored) setResponses(baseline);
  }, [baseline, draftKey]);

  const updateResponses = (next: WeeklyReviewResponses) => {
    setResponses(next);
    setSavingDraft(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const save = () => {
      pendingSave.current = null;
      try {
        const savedAt = Date.now();
        localStorage.setItem(draftKey, JSON.stringify({ ...next, savedAt }));
        setLastDraftSavedAt(savedAt);
      } catch { toast.error('Review draft could not be saved. Copy your notes before leaving.'); }
      setSavingDraft(false);
    };
    pendingSave.current = save;
    saveTimer.current = setTimeout(save, 500);
  };

  useEffect(() => {
    const flush = () => { if (saveTimer.current) clearTimeout(saveTimer.current); pendingSave.current?.(); };
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hide);
    return () => {
      flush();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [draftKey]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await onSubmit(responses);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      pendingSave.current = null;
      try { localStorage.removeItem(draftKey); } catch { /* The submitted review is durable. */ }
    } catch {
      toast.error("Review could not be saved. Your draft is still available.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onToggleAccomplishments}
          className="flex h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Eye className="h-3.5 w-3.5" />
          {showAccomplishmentsPanel ? 'Hide' : 'View'} Accomplishments
        </button>
        <p className="text-[11px] text-muted-foreground">
          {savingDraft
            ? 'Saving draft...'
            : lastDraftSavedAt
              ? `Draft saved ${new Date(lastDraftSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'Draft saves as you write'}
        </p>
      </div>

      {FIELDS.map((field) => (
        <label key={field.key} className="flex flex-col gap-1.5">
          <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
            {field.label}
          </span>
          <textarea
            value={responses[field.key]}
            onChange={(event) =>
              updateResponses({
                ...responses,
                [field.key]: event.target.value,
              })
            }
            placeholder={field.placeholder}
            rows={3}
            className="min-h-[96px] rounded-xl border border-border bg-muted/45 px-3 py-2.5 text-sm leading-relaxed text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </label>
      ))}

      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="h-12 flex-1 rounded-xl border border-border text-sm font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex h-12 flex-[2] items-center justify-center gap-2 rounded-xl bg-primary text-sm font-bold text-primary-foreground shadow-lg shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save Review
        </button>
      </div>
    </form>
  );
}

