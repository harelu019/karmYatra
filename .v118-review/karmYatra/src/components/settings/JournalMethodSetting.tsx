import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { JournalMethodEditor } from '@/components/today/JournalMethodEditor';
import { toast } from '@/lib/toast';
import type { JournalMethod, JournalMethodApplyPayload } from '@/utils/journalMethods';

export function JournalMethodSetting({
  value,
  onApply,
}: {
  value: JournalMethod;
  onApply: (method: JournalMethod) => Promise<void>;
}) {
  const [isSaving, setIsSaving] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);

  const apply = async (payload: JournalMethodApplyPayload) => {
    setIsSaving(true);
    try {
      await onApply(payload.method);
      toast.success(`Default journal method updated to ${payload.method.name}`);
    } catch {
      toast.error('Could not update your default journal method. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-muted/25 px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <BookOpen className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Active default method
            </p>
            <p className="truncate text-sm font-semibold text-foreground">{value.name}</p>
          </div>
        </div>
        <p className="text-xs tabular-nums text-muted-foreground">
          {value.prompts.length === 1 ? '1 prompt' : `${value.prompts.length} prompts`} ·{' '}
          {value.stars === 0 ? 'No rating' : `${value.stars}-star rating`}
        </p>
      </div>

      <JournalMethodEditor
        key={`${JSON.stringify(value)}:${editorRevision}`}
        mode="settings"
        current={value}
        disabled={isSaving}
        onCancel={() => setEditorRevision(revision => revision + 1)}
        onApply={payload => void apply(payload)}
      />
    </div>
  );
}
