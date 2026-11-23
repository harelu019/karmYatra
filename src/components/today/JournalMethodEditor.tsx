import { useRef, useState } from 'react';
import { GripVertical, Pencil, Trash2 } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { journalPresets, journalPresetSources, normalizeJournalMethod, moveJournalPrompt, type JournalMethod } from '@/utils/journalMethods';

export function JournalMethodEditor({ current, disabled, onCancel, onApply }: {
  current: JournalMethod;
  disabled: boolean;
  onCancel: () => void;
  onApply: (method: JournalMethod) => void;
}) {
  const { settings, updateSettings } = useSettings();
  const [method, setMethod] = useState(current);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [dragging, setDragging] = useState<number | null>(null);
  const dragIndex = useRef<number | null>(null);
  const editorRef = useRef<HTMLFieldSetElement>(null);
  const savedMethods = settings.customJournalMethods;
  const selectMethod = (next: JournalMethod, id: string | null = null) => {
    setMethod(next); setSelectedId(id); setDeleteId(null);
  };
  const reorder = (from: number, to: number) => {
    setMethod(previous => moveJournalPrompt(previous, from, to));
    setAnnouncement(`Prompt moved to position ${to + 1}.`);
  };
  const saveTemplate = async (asNew = false) => {
    setSaving(true);
    try {
      const id = !asNew && selectedId ? selectedId : crypto.randomUUID();
      const saved = { id, method: normalizeJournalMethod(method) };
      await updateSettings({ customJournalMethods: savedMethods.some(item => item.id === id)
        ? savedMethods.map(item => item.id === id ? saved : item) : [...savedMethods, saved] });
      setSelectedId(id); toast.success('Custom journal method saved');
    } catch { toast.error('Could not save this method. Your edits are still here.'); }
    finally { setSaving(false); }
  };
  const deleteTemplate = async () => {
    setSaving(true);
    try {
      await updateSettings({ customJournalMethods: savedMethods.filter(item => item.id !== deleteId) });
      if (selectedId === deleteId) setSelectedId(null);
      setDeleteId(null); toast.success('Custom method deleted');
    } catch { toast.error('Could not delete this method. Try again.'); }
    finally { setSaving(false); }
  };
  const valid = method.name.trim() && method.prompts.every(prompt => prompt.heading.trim());
  return <fieldset ref={editorRef} disabled={disabled || saving} className="space-y-3 rounded-xl border border-border p-4">
    <legend className="px-1 text-sm font-semibold">Journal method</legend>
    <p className="text-xs text-muted-foreground">Choose a technique or build your own. Saved methods can be reused; existing entries keep their original prompts.</p>
    {savedMethods.length > 0 && <div className="space-y-2 rounded-xl bg-muted/40 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your methods</p>
      {savedMethods.map(item => <div key={item.id} className="flex items-center gap-2">
        <Button type="button" variant={selectedId === item.id ? 'secondary' : 'ghost'} className="min-w-0 flex-1 justify-start truncate" onClick={() => selectMethod(item.method, item.id)}>{item.method.name}</Button>
        <Button type="button" variant="ghost" size="icon" aria-label={`Edit ${item.method.name}`} onClick={() => selectMethod(item.method, item.id)}><Pencil className="h-4 w-4" /></Button>
        <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${item.method.name}`} onClick={() => setDeleteId(item.id)}><Trash2 className="h-4 w-4" /></Button>
      </div>)}
      {deleteId && <div role="group" aria-label="Confirm permanent deletion" className="space-y-2 rounded-lg border border-destructive/40 p-3">
        <p className="text-sm">Permanently delete <strong>{savedMethods.find(item => item.id === deleteId)?.method.name}</strong>? Existing entries, drafts and your current method are kept.</p>
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setDeleteId(null)}>Keep method</Button><Button type="button" variant="destructive" onClick={() => void deleteTemplate()}>Delete permanently</Button></div>
      </div>}
    </div>}
    <div className="grid gap-2 sm:grid-cols-3">
      {journalPresets.map((preset, index) => <div key={preset.name} className="flex flex-col items-start gap-1">
        <Button size="sm" variant="outline" type="button" onClick={() => selectMethod(preset)}>{preset.name}</Button>
        {journalPresetSources[index] && <a className="text-xs text-primary underline" href={journalPresetSources[index]} target="_blank" rel="noreferrer">Research</a>}
      </div>)}
    </div>
    <Button type="button" variant="secondary" size="sm" onClick={() => selectMethod({ ...method, name: 'Custom journal' })}>
      Create custom method from these prompts
    </Button>
    <label className="block text-sm">Name
      <input value={method.name} maxLength={80} onChange={event => setMethod({ ...method, name: event.target.value })}
        className="mt-1 w-full rounded-lg border bg-background px-2 py-1.5" />
    </label>
    <p className="text-xs text-muted-foreground">Drag a handle to reorder prompts, or focus it and use the ↑ and ↓ keys.</p>
    <p className="sr-only" aria-live="polite">{announcement}</p>
    {method.prompts.map((prompt, index) => <div key={index} data-prompt-index={index} className={`flex flex-wrap items-center gap-2 rounded-xl border p-2 transition-colors ${dragging === index ? 'border-primary bg-primary/10' : 'border-border/60'}`}>
      <button type="button" data-prompt-handle={index} aria-label={`Move prompt ${index + 1}: ${prompt.heading || 'Untitled'}`} className="touch-none rounded-lg p-2 text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary cursor-grab active:cursor-grabbing"
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          const to = index + (event.key === 'ArrowUp' ? -1 : 1);
          if (to < 0 || to >= method.prompts.length) return;
          reorder(index, to);
          requestAnimationFrame(() => editorRef.current?.querySelector<HTMLButtonElement>(`[data-prompt-handle="${to}"]`)?.focus());
        }}
        onPointerDown={event => { if (event.button !== 0) return; dragIndex.current = index; setDragging(index); event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={event => {
          if (dragIndex.current === null) return;
          const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-prompt-index]');
          if (!row || !editorRef.current?.contains(row)) return;
          const to = Number(row.dataset.promptIndex);
          if (to !== dragIndex.current) { reorder(dragIndex.current, to); dragIndex.current = to; setDragging(to); }
        }}
        onPointerUp={() => { dragIndex.current = null; setDragging(null); }}
        onPointerCancel={() => { dragIndex.current = null; setDragging(null); }}
        onLostPointerCapture={() => { dragIndex.current = null; setDragging(null); }}><GripVertical className="h-4 w-4" /></button>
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
    <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
      <Button type="button" variant="secondary" disabled={!valid} onClick={() => void saveTemplate()}>{saving ? 'Saving…' : selectedId ? 'Save method changes' : 'Save custom method'}</Button>
      {selectedId && <Button type="button" variant="ghost" disabled={!valid} onClick={() => void saveTemplate(true)}>Save as new method</Button>}
    </div>
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button type="button" disabled={!valid} onClick={() => onApply(normalizeJournalMethod(method))}>Apply method</Button>
    </div>
  </fieldset>;
}
