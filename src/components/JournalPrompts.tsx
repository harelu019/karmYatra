import type { JournalContent } from '@/utils/journalMethods';

export function JournalPrompts({ content, onChange }: { content: JournalContent; onChange?: (content: JournalContent) => void }) {
  return <div className="space-y-3">
    {content.method.prompts.map(({ heading, color }, index) => <label key={index}
      style={{ backgroundColor: `color-mix(in srgb, ${color} 9%, transparent)`, borderColor: `color-mix(in srgb, ${color} 30%, transparent)` }}
      className="block space-y-2 rounded-xl border p-3">
      <span className="block text-sm font-medium">{heading}</span>
      {onChange ? <textarea rows={3} maxLength={4000} value={content.answers[index] ?? ''}
        onChange={event => {
          const answers = [...content.answers];
          answers[index] = event.target.value;
          onChange({ ...content, answers });
        }}
        className="w-full resize-y rounded-lg border border-border/60 bg-background/70 px-3 py-2 text-sm focus-visible:outline-ring" /> :
        <span className="block whitespace-pre-wrap break-words text-sm text-muted-foreground">{content.answers[index] || 'No response'}</span>}
    </label>)}
  </div>;
}
