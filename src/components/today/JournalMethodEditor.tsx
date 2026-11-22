import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { journalPresets, journalPresetSources, normalizeJournalMethod, type JournalMethod } from '@/utils/journalMethods';

export function JournalMethodEditor({ current, disabled, onCancel, onApply }: {
  current: JournalMethod;
  disabled: boolean;
  onCancel: () => void;
  onApply: (method: JournalMethod) => void;
}) {
  const [method, setMethod] = useState(current);
  const valid = method.name.trim() && method.prompts.every(prompt => prompt.heading.trim());
  return <fieldset disabled={disabled} className="space-y-3 rounded-xl border border-border p-4">
    <legend className="px-1 text-sm font-semibold">Journal method</legend>
    <div className="grid gap-2 sm:grid-cols-3">
      {journalPresets.map((preset, index) => <div key={preset.name} className="flex flex-col items-start gap-1">
        <Button size="sm" variant="outline" type="button" onClick={() => setMethod(preset)}>{preset.name}</Button>
        {journalPresetSources[index] && <a className="text-xs text-primary underline" href={journalPresetSources[index]} target="_blank" rel="noreferrer">Research</a>}
      </div>)}
    </div>
    <Button type="button" variant="secondary" size="sm" onClick={() => setMethod({ ...method, name: 'Custom journal' })}>
      Create custom method from these prompts
    </Button>
    <label className="block text-sm">Name
      <input value={method.name} maxLength={80} onChange={event => setMethod({ ...method, name: event.target.value })}
        className="mt-1 w-full rounded-lg border bg-background px-2 py-1.5" />
    </label>
    {method.prompts.map((prompt, index) => <div key={index} className="flex items-center gap-2">
      <input aria-label={`Heading for prompt ${index + 1}`} placeholder="Prompt heading" value={prompt.heading} maxLength={180}
        onChange={event => setMethod({ ...method, prompts: method.prompts.map((item, i) => i === index ? { ...item, heading: event.target.value } : item) })}
        className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-1.5 text-sm" />
      <input type="color" aria-label={`Background color for prompt ${index + 1}`} value={prompt.color}
        onChange={event => setMethod({ ...method, prompts: method.prompts.map((item, i) => i === index ? { ...item, color: event.target.value } : item) })} />
      <Button type="button" variant="ghost" size="sm" disabled={method.prompts.length === 1}
        onClick={() => setMethod({ ...method, prompts: method.prompts.filter((_, i) => i !== index) })}>Remove</Button>
    </div>)}
    <Button type="button" variant="outline" size="sm" disabled={method.prompts.length >= 30}
      onClick={() => setMethod({ ...method, prompts: [...method.prompts, { heading: '', color: '#64748b' }] })}>Add prompt</Button>
    <label className="flex items-center justify-between gap-2 text-sm">Day rating
      <select className="rounded-lg border bg-background px-3 py-2" value={method.stars}
        onChange={event => setMethod({ ...method, stars: Number(event.target.value) as JournalMethod['stars'] })}>
        <option value={0}>Off</option><option value={3}>3 stars</option><option value={5}>5 stars</option>
      </select>
    </label>
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button type="button" disabled={!valid} onClick={() => onApply(normalizeJournalMethod(method))}>Apply method</Button>
    </div>
  </fieldset>;
}
