import { DayRating } from '@/components/DayRating';
import type { JournalContent } from '@/utils/journalMethods';

export function JournalPrompts({ content, onChange }: { content: JournalContent; onChange?: (content: JournalContent) => void }) {
  return <div className="space-y-2 sm:space-y-3">
    {content.method.prompts.map(({ heading, color }, index) => {
      const response = content.answers[index] ?? '';
      const theme = { backgroundColor: `color-mix(in srgb, ${color} 9%, transparent)`, borderColor: `color-mix(in srgb, ${color} 30%, transparent)` };
      const card = 'neu-panel block space-y-1.5 rounded-xl border p-2.5 transition-colors focus-within:border-primary/60 sm:space-y-2 sm:p-3';
      const title = <span className="block text-xs font-semibold leading-snug sm:text-sm sm:font-medium">{heading}</span>;
      return onChange ? <label key={index} style={theme} className={card}>
        {title}
        <span className="journal-answer journal-answer-editor">
          <span className="invisible" aria-hidden="true">{response}{'\u00a0'}</span>
          <textarea rows={1} maxLength={4000} value={response} onChange={event => {
            const answers = [...content.answers];
            answers[index] = event.target.value;
            onChange({ ...content, answers });
          }} placeholder="Write a response…" />
        </span>
      </label> : <div key={index} style={theme} className={card}>
        {title}
        <p className="journal-answer">{response || 'No response'}</p>
      </div>;
    })}
  </div>;
}

export function JournalRatingRow({ value, max, onChange }: { value: number; max: 3 | 5; onChange?: (value: number) => void }) {
  return <div className="neu-panel flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 px-2.5 py-2 sm:gap-3 sm:px-3 sm:py-2.5">
    <p className="text-xs font-medium sm:text-sm">{onChange ? 'How did today feel?' : 'Day rating'}</p>
    <DayRating value={value} max={max} onChange={onChange} readOnly={!onChange} size="sm" />
  </div>;
}
