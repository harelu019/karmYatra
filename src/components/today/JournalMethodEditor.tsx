import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  ExternalLink,
  GripVertical,
  Palette,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { CssCollapse } from '@/components/ui/css-motion';
import {
  areJournalMethodsEqual,
  JOURNAL_ACCENT_PALETTE,
  journalPresets,
  journalPresetSources,
  normalizeJournalMethod,
  type JournalMethod,
  type JournalMethodApplyPayload,
  type JournalRatingMigration,
} from '@/utils/journalMethods';

interface EditablePromptRow {
  id: string;
  heading: string;
  color: string;
  originIndex: number | null;
}

export interface JournalLossSummary {
  droppedPrompts: Array<{ index: number; heading: string; answer: string }>;
  ratingMigration: JournalRatingMigration;
  keptCount: number;
  targetName: string;
  onDismiss: () => void;
  onConfirm: () => void;
}

export interface JournalMethodEditorProps {
  current: JournalMethod;
  disabled?: boolean;
  mode?: 'modal' | 'settings';
  onCancel: () => void;
  onApply: (payload: JournalMethodApplyPayload) => void;
  pendingLossSummary?: JournalLossSummary | null;
  onMethodDraftChange?: () => void;
}

let rowCounter = 0;
function nextRowId(): string {
  rowCounter += 1;
  return `prompt-row-${rowCounter}`;
}

function buildRowsFromMethod(
  method: JournalMethod,
  sourcePromptCount: number,
): EditablePromptRow[] {
  return method.prompts.map((prompt, index) => ({
    id: nextRowId(),
    heading: prompt.heading,
    color: prompt.color,
    originIndex: index < sourcePromptCount ? index : null,
  }));
}

function formatMethodMeta(method: JournalMethod): string {
  const count = method.prompts.length;
  const promptLabel = count === 1 ? '1 prompt' : `${count} prompts`;
  const ratingLabel = method.stars === 0 ? 'No rating' : `${method.stars}-star rating`;
  return `${promptLabel} · ${ratingLabel}`;
}

export function JournalMethodEditor({
  current,
  disabled = false,
  mode = 'modal',
  onCancel,
  onApply,
  pendingLossSummary = null,
  onMethodDraftChange,
}: JournalMethodEditorProps) {
  const { settings, updateSettings } = useSettings();
  const baseId = useId();
  const [name, setName] = useState(current.name);
  const [stars, setStars] = useState<JournalMethod['stars']>(current.stars);
  const [rows, setRows] = useState<EditablePromptRow[]>(() =>
    buildRowsFromMethod(current, current.prompts.length),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [openColorRowId, setOpenColorRowId] = useState<string | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const dragIndex = useRef<number | null>(null);
  const builderRef = useRef<HTMLDivElement>(null);

  const savedMethods = settings.customJournalMethods;

  // Sync if the external `current` method changes (e.g. from Settings reload or outside update)
  useEffect(() => {
    setName(current.name);
    setStars(current.stars);
    setRows(buildRowsFromMethod(current, current.prompts.length));
    setSelectedId(null);
    setDeleteId(null);
    setOpenColorRowId(null);
  }, [current]);

  const draftMethod = useMemo<JournalMethod>(
    () => ({
      name,
      stars,
      prompts: rows.map(({ heading, color }) => ({ heading, color })),
    }),
    [name, stars, rows],
  );

  const valid =
    Boolean(name.trim()) &&
    rows.length > 0 &&
    rows.every(row => Boolean(row.heading.trim()));

  const normalizedDraft = useMemo(
    () => (valid ? normalizeJournalMethod(draftMethod) : draftMethod),
    [draftMethod, valid],
  );

  const notifyDraftChanged = () => {
    onMethodDraftChange?.();
  };

  const selectTemplate = (next: JournalMethod, id: string | null = null) => {
    notifyDraftChanged();
    setName(next.name);
    setStars(next.stars);
    setRows(buildRowsFromMethod(next, current.prompts.length));
    setSelectedId(id);
    setDeleteId(null);
    setOpenColorRowId(null);
  };

  const reorderRows = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return;
    notifyDraftChanged();
    setRows(previous => {
      const next = [...previous];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setAnnouncement(`Prompt moved to position ${to + 1}.`);
  };

  const updateRow = (rowId: string, patch: Partial<Pick<EditablePromptRow, 'heading' | 'color'>>) => {
    notifyDraftChanged();
    setRows(previous => previous.map(row => (row.id === rowId ? { ...row, ...patch } : row)));
  };

  const addPromptRow = () => {
    if (rows.length >= 30) return;
    notifyDraftChanged();
    const nextColor = JOURNAL_ACCENT_PALETTE[rows.length % JOURNAL_ACCENT_PALETTE.length].hex;
    const newRow: EditablePromptRow = {
      id: nextRowId(),
      heading: '',
      color: nextColor,
      originIndex: null,
    };
    setRows(previous => [...previous, newRow]);
    setOpenColorRowId(null);
  };

  const removePromptRow = (rowId: string) => {
    if (rows.length <= 1) return;
    notifyDraftChanged();
    setRows(previous => previous.filter(row => row.id !== rowId));
    if (openColorRowId === rowId) setOpenColorRowId(null);
  };

  const saveTemplate = async (asNew = false) => {
    if (!valid) return;
    setSavingTemplate(true);
    try {
      const id = !asNew && selectedId ? selectedId : crypto.randomUUID();
      const saved = { id, method: normalizeJournalMethod(draftMethod) };
      await updateSettings({
        customJournalMethods: savedMethods.some(item => item.id === id)
          ? savedMethods.map(item => (item.id === id ? saved : item))
          : [...savedMethods, saved],
      });
      setSelectedId(id);
      toast.success(asNew || !selectedId ? 'Custom journal method saved' : 'Template changes saved');
    } catch {
      toast.error('Could not save this method. Your edits are still here.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const deleteTemplate = async () => {
    if (!deleteId) return;
    setSavingTemplate(true);
    try {
      await updateSettings({
        customJournalMethods: savedMethods.filter(item => item.id !== deleteId),
      });
      if (selectedId === deleteId) setSelectedId(null);
      setDeleteId(null);
      toast.success('Custom method deleted');
    } catch {
      toast.error('Could not delete this method. Try again.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleApplyClick = () => {
    if (!valid) return;
    onApply({
      method: normalizeJournalMethod(draftMethod),
      originIndices: rows.map(row => row.originIndex),
    });
  };

  const isBusy = disabled || savingTemplate;

  return (
    <div className="space-y-6">
      {/* Presets */}
      <section aria-labelledby={`${baseId}-presets`} className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id={`${baseId}-presets`} className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Guided methods
          </h3>
          <span className="text-xs text-muted-foreground">
            {mode === 'modal'
              ? 'Your existing responses carry over automatically when compatible'
              : 'Sets the default structure for new journal entries'}
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          {journalPresets.map((preset, index) => {
            const isSelected = !selectedId && valid && areJournalMethodsEqual(normalizedDraft, preset);
            const sourceUrl = journalPresetSources[index];
            return (
              <div
                key={preset.name}
                className={`group flex flex-col justify-between rounded-2xl border p-3.5 transition-colors ${
                  isSelected
                    ? 'border-primary/60 bg-primary/[0.07]'
                    : 'border-border/70 bg-card/50 hover:border-border hover:bg-muted/30'
                }`}
              >
                <button
                  type="button"
                  disabled={isBusy}
                  aria-pressed={isSelected}
                  onClick={() => selectTemplate(preset)}
                  className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground leading-snug">
                      {preset.name}
                    </span>
                    {isSelected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                    {formatMethodMeta(preset)}
                  </p>
                  <div className="mt-2.5 flex items-center gap-1.5" aria-hidden="true">
                    {preset.prompts.map((prompt, pIdx) => (
                      <span
                        key={pIdx}
                        className="h-1.5 flex-1 rounded-full opacity-85"
                        style={{ backgroundColor: prompt.color }}
                      />
                    ))}
                  </div>
                </button>

                {sourceUrl && (
                  <div className="mt-2.5 border-t border-border/40 pt-2">
                    <a
                      href={sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary"
                    >
                      <span>Research basis</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Saved Custom Methods */}
      {savedMethods.length > 0 && (
        <section aria-labelledby={`${baseId}-saved`} className="space-y-2.5">
          <h3 id={`${baseId}-saved`} className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Saved templates
          </h3>
          <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/70 bg-card/40">
            {savedMethods.map(item => {
              const isSelected = selectedId === item.id;
              const isDeleting = deleteId === item.id;
              return (
                <div key={item.id} className="transition-colors">
                  <div
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                      isSelected ? 'bg-primary/[0.07]' : 'hover:bg-muted/30'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={isSelected}
                      onClick={() => selectTemplate(item.method, item.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                    >
                      <span className="flex items-center gap-1 shrink-0" aria-hidden="true">
                        {item.method.prompts.slice(0, 4).map((prompt, idx) => (
                          <span
                            key={idx}
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: prompt.color }}
                          />
                        ))}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {item.method.name}
                        </span>
                        <span className="block text-xs tabular-nums text-muted-foreground">
                          {formatMethodMeta(item.method)}
                        </span>
                      </span>
                      {isSelected && (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Delete ${item.method.name}`}
                      onClick={() => setDeleteId(prev => (prev === item.id ? null : item.id))}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <CssCollapse open={isDeleting}>
                    <div
                      role="group"
                      aria-label={`Confirm deleting ${item.method.name}`}
                      className="flex flex-wrap items-center justify-between gap-3 border-t border-border/50 bg-destructive/[0.05] px-3.5 py-2.5"
                    >
                      <p className="text-xs text-muted-foreground">
                        Delete <strong className="font-semibold text-foreground">{item.method.name}</strong>? Past journal entries keep their own snapshots.
                      </p>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => setDeleteId(null)}
                        >
                          Keep
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void deleteTemplate()}
                        >
                          Delete template
                        </Button>
                      </div>
                    </div>
                  </CssCollapse>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Custom Builder */}
      <section ref={builderRef} aria-labelledby={`${baseId}-builder`} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${baseId}-builder`} className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Customize structure
          </h3>
          {!selectedId && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                notifyDraftChanged();
                setName(prev => (prev === 'Custom journal' ? prev : 'Custom journal'));
                setSelectedId(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary transition-colors hover:text-primary/80 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Start custom name</span>
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">Method name</span>
            <input
              type="text"
              disabled={isBusy}
              value={name}
              maxLength={80}
              placeholder="e.g. Evening Reflection"
              onChange={event => {
                notifyDraftChanged();
                setName(event.target.value);
              }}
              className="w-full rounded-xl border border-border/75 bg-background/80 px-3.5 py-2 text-sm font-medium text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:opacity-50"
            />
          </label>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-muted-foreground">Day rating</span>
            <div
              role="group"
              aria-label="Day rating scale"
              className="inline-flex items-center gap-1 rounded-xl border border-border/75 bg-muted/40 p-1"
            >
              {([
                { value: 0, label: 'Off' },
                { value: 3, label: '3 stars' },
                { value: 5, label: '5 stars' },
              ] as const).map(option => {
                const active = stars === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    disabled={isBusy}
                    aria-pressed={active}
                    onClick={() => {
                      notifyDraftChanged();
                      setStars(option.value);
                    }}
                    className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {option.value > 0 && (
                      <Star className={`h-3 w-3 ${active ? 'fill-amber-400 text-amber-400' : ''}`} />
                    )}
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Prompts List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Prompts — drag handles or use ↑ and ↓ keys to reorder</span>
            <span className="font-mono tabular-nums">{rows.length}/30</span>
          </div>
          <p className="sr-only" aria-live="polite">{announcement}</p>

          <div className="space-y-2">
            {rows.map((row, index) => {
              const colorOpen = openColorRowId === row.id;
              const isDragging = draggingIndex === index;
              return (
                <div
                  key={row.id}
                  data-prompt-index={index}
                  style={{
                    backgroundColor: `color-mix(in srgb, ${row.color} 7%, transparent)`,
                    borderColor: isDragging
                      ? 'hsl(var(--primary))'
                      : `color-mix(in srgb, ${row.color} 28%, transparent)`,
                  }}
                  className="rounded-xl border transition-colors"
                >
                  <div className="flex items-center gap-2 px-2.5 py-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      data-prompt-handle={index}
                      aria-label={`Move prompt ${index + 1}: ${row.heading || 'Untitled'}`}
                      className="touch-none flex h-8 w-8 shrink-0 cursor-grab items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing disabled:opacity-50"
                      onKeyDown={event => {
                        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                        event.preventDefault();
                        const to = index + (event.key === 'ArrowUp' ? -1 : 1);
                        if (to < 0 || to >= rows.length) return;
                        reorderRows(index, to);
                        requestAnimationFrame(() =>
                          builderRef.current
                            ?.querySelector<HTMLButtonElement>(`[data-prompt-handle="${to}"]`)
                            ?.focus(),
                        );
                      }}
                      onPointerDown={event => {
                        if (event.button !== 0 || isBusy) return;
                        dragIndex.current = index;
                        setDraggingIndex(index);
                        event.currentTarget.setPointerCapture(event.pointerId);
                      }}
                      onPointerMove={event => {
                        if (dragIndex.current === null) return;
                        const targetRow = document
                          .elementFromPoint(event.clientX, event.clientY)
                          ?.closest<HTMLElement>('[data-prompt-index]');
                        if (!targetRow || !builderRef.current?.contains(targetRow)) return;
                        const to = Number(targetRow.dataset.promptIndex);
                        if (to !== dragIndex.current) {
                          reorderRows(dragIndex.current, to);
                          dragIndex.current = to;
                          setDraggingIndex(to);
                        }
                      }}
                      onPointerUp={() => {
                        dragIndex.current = null;
                        setDraggingIndex(null);
                      }}
                      onPointerCancel={() => {
                        dragIndex.current = null;
                        setDraggingIndex(null);
                      }}
                      onLostPointerCapture={() => {
                        dragIndex.current = null;
                        setDraggingIndex(null);
                      }}
                    >
                      <GripVertical className="h-4 w-4" />
                    </button>

                    <span className="w-5 shrink-0 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                      {String(index + 1).padStart(2, '0')}
                    </span>

                    <input
                      type="text"
                      disabled={isBusy}
                      aria-label={`Heading for prompt ${index + 1}`}
                      placeholder="Write a reflection question…"
                      value={row.heading}
                      maxLength={180}
                      onChange={event => updateRow(row.id, { heading: event.target.value })}
                      className="min-w-0 flex-1 rounded-lg border border-transparent bg-background/60 px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:bg-background focus:outline-none disabled:opacity-50"
                    />

                    <button
                      type="button"
                      disabled={isBusy}
                      aria-expanded={colorOpen}
                      aria-label={`Accent color for prompt ${index + 1}`}
                      onClick={() => setOpenColorRowId(prev => (prev === row.id ? null : row.id))}
                      className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border/60 bg-background/70 px-2 text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground disabled:opacity-50"
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: row.color }}
                      />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || rows.length === 1}
                      aria-label={`Remove prompt ${index + 1}`}
                      onClick={() => removePromptRow(row.id)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <CssCollapse open={colorOpen}>
                    <div className="flex flex-wrap items-center gap-2 border-t border-border/40 bg-background/50 px-3 py-2.5">
                      <span className="text-[11px] font-medium text-muted-foreground mr-1">Accent</span>
                      {JOURNAL_ACCENT_PALETTE.map(swatch => {
                        const selected = row.color.toLowerCase() === swatch.hex.toLowerCase();
                        return (
                          <button
                            key={swatch.hex}
                            type="button"
                            disabled={isBusy}
                            aria-label={`${swatch.label} color`}
                            aria-pressed={selected}
                            onClick={() => updateRow(row.id, { color: swatch.hex })}
                            className={`flex h-6 w-6 items-center justify-center rounded-full border transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              selected
                                ? 'border-foreground ring-2 ring-foreground/25 scale-105'
                                : 'border-black/15 dark:border-white/20'
                            }`}
                            style={{ backgroundColor: swatch.hex }}
                          >
                            {selected && <Check className="h-3 w-3 text-white drop-shadow" />}
                          </button>
                        );
                      })}
                      <label className="relative ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border/60 bg-background/80 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-border hover:text-foreground">
                        <Palette className="h-3.5 w-3.5" />
                        <span>Custom</span>
                        <input
                          type="color"
                          disabled={isBusy}
                          aria-label={`Custom color for prompt ${index + 1}`}
                          value={row.color}
                          onChange={event => updateRow(row.id, { color: event.target.value })}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </CssCollapse>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isBusy || rows.length >= 30}
            onClick={addPromptRow}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/[0.04] hover:text-foreground disabled:pointer-events-none disabled:opacity-45"
          >
            <Plus className="h-4 w-4" />
            <span>Add prompt</span>
          </button>
        </div>
      </section>

      {/* Content-loss confirmation card (only when non-empty content would be lost) */}
      <CssCollapse open={Boolean(pendingLossSummary)}>
        {pendingLossSummary && (
          <div
            role="group"
            aria-label="Confirm journal method migration"
            className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/[0.06] p-4"
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Review changes before switching to {pendingLossSummary.targetName}
                </p>
                <p className="text-xs text-muted-foreground">
                  {pendingLossSummary.keptCount > 0
                    ? `${pendingLossSummary.keptCount} ${pendingLossSummary.keptCount === 1 ? 'response' : 'responses'} will stay intact. `
                    : ''}
                  Only the items listed below cannot be carried into this structure:
                </p>
              </div>
            </div>

            <ul className="space-y-2 pl-11 text-xs">
              {pendingLossSummary.droppedPrompts.map(item => (
                <li
                  key={`${item.index}-${item.heading}`}
                  className="rounded-xl border border-border/60 bg-background/75 px-3 py-2"
                >
                  <p className="font-medium text-foreground">{item.heading}</p>
                  <p className="mt-0.5 line-clamp-2 text-muted-foreground">
                    “{item.answer}”
                  </p>
                </li>
              ))}
              {pendingLossSummary.ratingMigration.kind === 'cleared' && (
                <li className="rounded-xl border border-border/60 bg-background/75 px-3 py-2 text-muted-foreground">
                  Day rating (<strong className="font-medium text-foreground">{pendingLossSummary.ratingMigration.from} stars</strong>) will be cleared because ratings are off in this method.
                </li>
              )}
              {pendingLossSummary.ratingMigration.kind === 'clamped' && (
                <li className="rounded-xl border border-border/60 bg-background/75 px-3 py-2 text-muted-foreground">
                  Day rating will adjust from{' '}
                  <strong className="font-medium text-foreground">{pendingLossSummary.ratingMigration.from}</strong> to{' '}
                  <strong className="font-medium text-foreground">{pendingLossSummary.ratingMigration.to}/{pendingLossSummary.ratingMigration.max}</strong>.
                </li>
              )}
            </ul>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={pendingLossSummary.onDismiss}
              >
                Keep editing
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={isBusy}
                onClick={pendingLossSummary.onConfirm}
              >
                Drop listed &amp; apply
              </Button>
            </div>
          </div>
        )}
      </CssCollapse>

      {/* Footer */}
      <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isBusy || !valid}
            onClick={() => void saveTemplate(false)}
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>{savingTemplate ? 'Saving…' : selectedId ? 'Update template' : 'Save template'}</span>
          </Button>
          {selectedId && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isBusy || !valid}
              onClick={() => void saveTemplate(true)}
            >
              Save as new
            </Button>
          )}
        </div>

        {!pendingLossSummary && (
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={isBusy}
              onClick={onCancel}
            >
              {mode === 'settings' ? 'Reset' : 'Cancel'}
            </Button>
            <Button
              type="button"
              disabled={isBusy || !valid}
              onClick={handleApplyClick}
            >
              {mode === 'settings' ? 'Save default method' : 'Apply method'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
