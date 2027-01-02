import { DateField } from '@/components/ui/date-field';
import { CssCollapse } from '@/components/ui/css-motion';
import { FloatingSyntaxGuide } from '@/components/ui/FloatingSyntaxGuide';
import { insertTextIntoInput } from '@/components/ui/workspace-search-input';
import { useSettings } from '@/context/SettingsContext';
import { toast } from '@/lib/toast';
import { useAuth } from '@/context/AuthContext';
import { captureDraftSignature, captureDraftKey, captureDefaultsKey, readCaptureDraft, readCaptureDefaults, reusableCaptureFields, type CaptureFields } from '@/lib/taskCaptureStorage';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { formatTaskDate } from '@/utils/taskLists';
import { TASK_CAPTURE_SYNTAX_GROUPS } from '@/utils/taskSearchQuery';
import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useId } from "react";
import {
  Calendar,
  Clock,
  Tag,
  FolderGit2,
  AlertCircle,
  Repeat,
  FileText,
  X,
  ArrowRight,
  SlidersHorizontal,
  ChevronRight,
  Flag,
  Layers,
  ListTree,
  CornerDownRight,
} from "lucide-react";
import {
  buildDefaultCaptureSeed,
  parseSmartCapture,
  ParsedCaptureResult,
  ParsedCaptureToken,
} from "../../utils/captureParser";
import { useCategories } from "../../hooks/useCategories";
import { useHabits } from "../../hooks/useHabits";
import { TimeSegment } from "../../types/habits";
import { NewSegmentTask, SegmentTask } from "../../types/tasks";
import { getRecurrenceLabel } from "../../utils/taskRecurrence";
import { DurationDialModal } from "../modals/DurationDialModal";
import { RecurrencePickerModal } from "../modals/RecurrencePickerModal";
import { CategoryManagerModal } from "../modals/CategoryManagerModal";
import { SegmentPickerModal } from "../modals/SegmentPickerModal";
import { PriorityPickerModal } from "../modals/PriorityPickerModal";

interface SmartCaptureInputProps {
  captureScope?: string;
  placeholder?: string;
  defaultDateId?: string;
  defaultSegmentId?: string;
  defaultSegmentName?: string;
  defaultCategoryId?: string;
  defaultScheduledTime?: string;
  initialValue?: string;
  onAddTask?: (task: NewSegmentTask) => Promise<any>;
  onAddTaskWithSubtasks?: (
    parent: NewSegmentTask,
    subtasks: readonly NewSegmentTask[],
  ) => Promise<{ parent: SegmentTask; subtasks: SegmentTask[] } | any>;
  onClose?: () => void;
  closeOnSuccess?: boolean;
  autoFocus?: boolean;
  compact?: boolean;
  appearance?: 'panel' | 'inline';
  className?: string;
}

const tokenColors: Record<ParsedCaptureToken['type'], string> = {
  time: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  date: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  duration: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  category: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  segment: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  priority: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  recurrence: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  note: 'bg-muted text-muted-foreground',
  subtask: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
};
// Inside [subtask] spans, keep the outer purple tint seamless and mark recognized tokens
// with matching text color and underline only (zero padding/border so input caret stays aligned).
const subtaskInnerTokenStyles: Record<ParsedCaptureToken['type'], string> = {
  time: 'text-cyan-700 dark:text-cyan-300 underline decoration-cyan-500/80 dark:decoration-cyan-400/80 decoration-2 underline-offset-2',
  date: 'text-sky-700 dark:text-sky-300 underline decoration-sky-500/80 dark:decoration-sky-400/80 decoration-2 underline-offset-2',
  duration: 'text-amber-800 dark:text-amber-300 underline decoration-amber-500/80 dark:decoration-amber-400/80 decoration-2 underline-offset-2',
  category: 'text-violet-700 dark:text-violet-300 underline decoration-violet-500/80 dark:decoration-violet-400/80 decoration-2 underline-offset-2',
  segment: 'text-emerald-700 dark:text-emerald-300 underline decoration-emerald-500/80 dark:decoration-emerald-400/80 decoration-2 underline-offset-2',
  priority: 'text-rose-700 dark:text-rose-300 underline decoration-rose-500/80 dark:decoration-rose-400/80 decoration-2 underline-offset-2',
  recurrence: 'text-purple-700 dark:text-purple-300 underline decoration-purple-500/80 dark:decoration-purple-400/80 decoration-2 underline-offset-2',
  note: 'text-muted-foreground underline decoration-muted-foreground/60 decoration-2 underline-offset-2',
  subtask: 'text-indigo-700 dark:text-indigo-300 underline decoration-indigo-500/80 decoration-2 underline-offset-2',
};
const tokenIcons: Record<ParsedCaptureToken['type'], typeof Clock> = {
  time: Clock,
  date: Calendar,
  duration: Clock,
  category: Tag,
  segment: Layers,
  priority: Flag,
  recurrence: Repeat,
  note: FileText,
  subtask: ListTree,
};

export function SmartCaptureInput({
  captureScope = 'task-list',
  placeholder = "e.g. Draft proposal @today @14:30 ~1h30m #work >morning !1",
  defaultDateId,
  defaultSegmentId,
  defaultSegmentName,
  defaultCategoryId,
  defaultScheduledTime,
  initialValue = "",
  onAddTask,
  onAddTaskWithSubtasks,
  onClose,
  closeOnSuccess = true,
  autoFocus = false,
  compact = false,
  appearance = 'panel',
  className = "",
}: SmartCaptureInputProps) {
  const inline = appearance === 'inline';
  const [captureFocused, setCaptureFocused] = useState(false);
  const [entryHovered, setEntryHovered] = useState(false);
  const { user } = useAuth();
  const { settings } = useSettings();
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const activityTodayId = dayCycle?.activeDayId ?? clockTodayId;
  const defaultSeed = useMemo(
    () =>
      buildDefaultCaptureSeed({
        initialValue,
        defaultDateId,
        activityTodayId,
        defaultTaskDuration: settings.defaultTaskDuration,
      }),
    [initialValue, defaultDateId, activityTodayId, settings.defaultTaskDuration],
  );
  const promptEndIndex = initialValue.trim().length;
  const detailsId = useId();
  const uid = user?.uid ?? '';
  const draftKey = captureDraftKey(uid, captureScope);
  const [restored] = useState(() => readCaptureDraft(draftKey));
  const restoredMatchesSeed = Boolean(
    restored && restored.rawText === defaultSeed && Object.keys(restored.fields).length === 0 && !restored.showDetails,
  );
  const hasRestoredDraft = Boolean(restored && !restoredMatchesSeed);
  const [rawText, setRawText] = useState(() => (hasRestoredDraft && restored ? restored.rawText : defaultSeed));
  const [showDetails, setShowDetails] = useState((hasRestoredDraft ? restored?.showDetails : undefined) ?? Boolean(defaultScheduledTime));
  const [fields, setFields] = useState<CaptureFields>((hasRestoredDraft ? restored?.fields : undefined) ?? {});
  const [remembered, setRemembered] = useState<CaptureFields>(() => readCaptureDefaults(uid));
  const [draftRestored, setDraftRestored] = useState(hasRestoredDraft);
  const lastSeedRef = useRef(defaultSeed);
  const storageWarning = useRef(false);
  const currentDraft = useRef({ rawText, fields });
  currentDraft.current = { rawText, fields };
  useEffect(() => {
    const prevSeed = lastSeedRef.current;
    if (prevSeed !== defaultSeed) {
      lastSeedRef.current = defaultSeed;
      if (!draftRestored && Object.keys(fields).length === 0 && rawText === prevSeed) {
        setRawText(defaultSeed);
      }
    }
  }, [defaultSeed, draftRestored, fields, rawText]);
  useLayoutEffect(() => {
    if (!uid) return;
    const isUntouchedSeed = rawText === defaultSeed && Object.keys(fields).length === 0 && !showDetails;
    try {
      if (!isUntouchedSeed && (rawText || Object.keys(fields).length)) {
        localStorage.setItem(draftKey, JSON.stringify({ rawText, fields, showDetails, savedAt: Date.now() }));
      } else {
        localStorage.removeItem(draftKey);
      }
    } catch {
      if (!storageWarning.current) { storageWarning.current = true; toast.error('Task draft could not be saved on this device. Keep this form open until you save the task.'); }
    }
  }, [draftKey, uid, rawText, defaultSeed, fields, showDetails]);
  useEffect(() => {
    const refresh = () => setRemembered(readCaptureDefaults(uid));
    const changed = (event: StorageEvent) => { if (event.key === captureDefaultsKey(uid)) refresh(); };
    window.addEventListener('karmyatra:capture-defaults', refresh);
    window.addEventListener('storage', changed);
    return () => { window.removeEventListener('karmyatra:capture-defaults', refresh); window.removeEventListener('storage', changed); };
  }, [uid]);
  const remember = (value: CaptureFields) => {
    setRemembered(value);
    try { localStorage.setItem(captureDefaultsKey(uid), JSON.stringify(value)); window.dispatchEvent(new Event('karmyatra:capture-defaults')); }
    catch { toast.error('Task attributes could not be remembered on this device.'); }
  };

  // Spotlight Modals state
  const [isDurationModalOpen, setIsDurationModalOpen] = useState(false);
  const [isRecurrenceModalOpen, setIsRecurrenceModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isSegmentModalOpen, setIsSegmentModalOpen] = useState(false);
  const [isPriorityModalOpen, setIsPriorityModalOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const feedbackId = useId();
  const { categories, addCategory } = useCategories();
  const { segments } = useHabits();
  const availableSegments = useMemo<TimeSegment[]>(() => segments ?? [], [segments]);

  const placeCaretAtPromptStart = () => {
    const input = inputRef.current;
    if (!input) return;
    input.setSelectionRange(promptEndIndex, promptEndIndex);
  };

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
      if (!draftRestored && rawText === defaultSeed) {
        placeCaretAtPromptStart();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus]);

  // Parse on the fly
  const parsed: ParsedCaptureResult = useMemo(() => {
    return parseSmartCapture(rawText, {
      referenceDate: new Date(`${activityTodayId}T12:00:00`),
      availableCategories: categories,
      availableSegments,
    });
  }, [rawText, categories, availableSegments, activityTodayId]);

  // Date & estimate defaults are visibly seeded into the input box; deleting their tokens omits them instead of silently re-applying defaults.
  const effectiveEstimatedMinutes =
    fields.estimatedMinutes ?? parsed.estimatedMinutes;
  // Recurrence must always be chosen explicitly per task (inline ^token or picker), never inherited from prior tasks.
  const effectiveRecurrence = fields.recurrence !== undefined ? fields.recurrence ?? undefined : parsed.recurrence ?? undefined;
  const effectiveCategoryId =
    fields.categoryId ?? (parsed.isNewCategory ? undefined : parsed.categoryId ?? defaultCategoryId ?? (categories.some(category => category.id === remembered.categoryId && !category.archivedAt) ? remembered.categoryId : undefined));
  const effectiveCategory = categories.find((c) => c.id === effectiveCategoryId);
  const effectivePriority = fields.priority !== undefined ? fields.priority ?? undefined : parsed.priority ?? remembered.priority ?? undefined;
  const effectiveSegmentId =
    fields.segmentId ?? parsed.segmentId ?? defaultSegmentId ?? (availableSegments.some(segment => segment.id === remembered.segmentId) ? remembered.segmentId : undefined);
  const effectiveSegment = availableSegments.find((s) => s.id === effectiveSegmentId);

  const effectiveDateId = fields.dateId ?? parsed.dateId ?? 'inbox';
  const effectiveScheduledTime = fields.scheduledTime ?? parsed.scheduledTime ?? defaultScheduledTime ?? remembered.scheduledTime;
  const inheritedAttributes = [
    { key: 'scheduledTime' as keyof CaptureFields, label: remembered.scheduledTime && fields.scheduledTime === undefined && !parsed.scheduledTime && !defaultScheduledTime ? effectiveScheduledTime : '' },
    { key: 'categoryId' as keyof CaptureFields, label: remembered.categoryId === effectiveCategoryId && !fields.categoryId && !parsed.categoryId && !parsed.isNewCategory ? effectiveCategory?.name : '' },
    { key: 'priority' as keyof CaptureFields, label: remembered.priority && fields.priority === undefined && !parsed.priority ? `Priority ${effectivePriority}` : '' },
    { key: 'segmentId' as keyof CaptureFields, label: remembered.segmentId === effectiveSegmentId && !fields.segmentId && !parsed.segmentId ? effectiveSegment?.name : '' },
  ].filter(attribute => Boolean(attribute.label));
  const inheritedLabels = inheritedAttributes.map(attribute => attribute.label);

  const tokenFeedback = useMemo(() => parsed.tokens.map((token, index) => {
    let label = token.type === 'note' ? 'Note added' : token.type === 'recurrence' ? getRecurrenceLabel(token.value) : token.label;
    if (token.type === 'date') label = `${token.label} · ${token.value}`;
    if (token.warning) return { token, label: token.warning, state: 'warning' as const };
    const replacement = parsed.tokens.slice(index + 1).reverse().find(item => item.type === token.type && !item.warning);
    if (replacement) return { token, label: `Replaced by ${replacement.raw}`, state: 'overridden' as const };
    const override = {
      time: fields.scheduledTime,
      date: fields.dateId,
      duration: fields.estimatedMinutes,
      category: fields.categoryId,
      segment: fields.segmentId,
      priority: fields.priority,
      recurrence: fields.recurrence,
      note: fields.notes,
      subtask: undefined,
    }[token.type];
    if (override !== undefined && JSON.stringify(override) !== JSON.stringify(token.value)) {
      const labels: Partial<Record<ParsedCaptureToken['type'], string>> = {
        time: fields.scheduledTime,
        date: fields.dateId,
        duration: `${fields.estimatedMinutes}m`,
        category: effectiveCategory?.name ?? 'No category',
        segment: effectiveSegment?.name ?? 'No time block',
        priority: fields.priority == null ? 'No priority' : fields.priority === 1 ? 'High' : fields.priority === 2 ? 'Medium' : 'Low',
        recurrence: getRecurrenceLabel(fields.recurrence),
        note: 'Note',
      };
      return { token, label: `${labels[token.type]} (set in Attributes)`, state: 'overridden' as const };
    }
    return { token, label, state: 'applied' as const };
  }), [parsed.tokens, fields, effectiveCategory, effectiveSegment]);

  const parentTokenFeedback = useMemo(
    () => tokenFeedback.filter(({ token }) => token.type !== 'subtask'),
    [tokenFeedback],
  );

  // Per-subtask preview: inherits ONLY planned date and category from the parent when omitted in `[...]`.
  const subtaskPreviews = useMemo(() => {
    const parentCatName = fields.categoryId === ''
      ? undefined
      : effectiveCategory?.name ?? (parsed.isNewCategory && fields.categoryId === undefined ? parsed.categoryName : undefined);
    const parentDateLabel = effectiveDateId === 'inbox'
      ? 'Plan later'
      : effectiveDateId === activityTodayId
        ? 'Today'
        : formatTaskDate(effectiveDateId);

    return parsed.subtasks.map((sub, index) => {
      const hasOwnDate = Boolean(sub.dateId && sub.dateId !== effectiveDateId);
      const hasOwnCategory = Boolean(sub.categoryId || sub.isNewCategory);
      const resolvedDateId = effectiveDateId;
      const inheritedDate = parentDateLabel;
      const inheritedCategory = parentCatName;
      const ownBadges = sub.tokens.map((tok, tokIndex) => {
        let label = tok.type === 'note' ? 'Note added' : tok.type === 'recurrence' ? getRecurrenceLabel(tok.value) : tok.label;
        if (tok.type === 'date') {
          if (hasOwnDate) {
            return { token: tok, label: `Uses parent day (${parentDateLabel})`, state: 'warning' as const };
          }
          label = `${tok.label} · ${tok.value}`;
        }
        if (tok.type === 'category' && hasOwnCategory) {
          return { token: tok, label: 'Inherits parent category', state: 'warning' as const };
        }
        if (tok.type === 'priority') {
          return { token: tok, label: 'Inherits parent priority', state: 'warning' as const };
        }
        if (tok.type === 'recurrence') {
          return { token: tok, label: effectiveRecurrence ? 'Mirrors parent repeat' : 'Repeat applies to parent', state: 'warning' as const };
        }
        if (tok.warning) return { token: tok, label: tok.warning, state: 'warning' as const };
        const replacement = sub.tokens.slice(tokIndex + 1).reverse().find((item) => item.type === tok.type && !item.warning);
        if (replacement) return { token: tok, label: `Replaced by ${replacement.raw}`, state: 'overridden' as const };
        return { token: tok, label, state: 'applied' as const };
      });
      return {
        index,
        sub,
        resolvedDateId,
        inheritedDate,
        inheritedCategory,
        ownBadges,
      };
    });
  }, [parsed.subtasks, parsed.isNewCategory, parsed.categoryName, fields.categoryId, effectiveCategory, effectiveDateId, activityTodayId, effectiveRecurrence]);

  const hasEmptySubtask = parsed.subtasks.some((sub) => !sub.title);

  // Keep the painted text aligned with the native input when long titles scroll.
  // The input still owns selection, caret movement, IME, and keyboard behavior.
  const syncHighlightScroll = () => {
    if (highlightRef.current && inputRef.current) highlightRef.current.scrollLeft = inputRef.current.scrollLeft;
  };
  useLayoutEffect(syncHighlightScroll, [rawText]);
  const highlightedText = useMemo(() => {
    const pieces: React.ReactNode[] = [];
    let cursor = 0;
    for (const { token, state } of [...tokenFeedback].sort((a, b) => a.token.start - b.token.start)) {
      pieces.push(rawText.slice(cursor, token.start));
      if (token.type === 'subtask') {
        const sub = token.value as ParsedCaptureResult | undefined;
        const innerTokens = sub?.tokens ? [...sub.tokens].sort((a, b) => a.start - b.start) : [];
        const contentStart = token.start + 1;
        const outerColor = state === 'warning' ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
          : state === 'overridden' ? 'bg-muted/70 text-muted-foreground' : tokenColors.subtask;
        if (innerTokens.length === 0) {
          pieces.push(<mark key={token.start} className={`rounded-sm ${outerColor}`} style={{ font: 'inherit' }}>{rawText.slice(token.start, token.end)}</mark>);
        } else {
          const innerPieces: React.ReactNode[] = [];
          let innerCursor = token.start;
          for (let idx = 0; idx < innerTokens.length; idx += 1) {
            const innerTok = innerTokens[idx];
            const absStart = contentStart + innerTok.start;
            const absEnd = Math.min(token.end, contentStart + innerTok.end);
            if (absStart < innerCursor || absStart >= token.end) continue;
            innerPieces.push(rawText.slice(innerCursor, absStart));
            const replaced = innerTokens.slice(idx + 1).some((later) => later.type === innerTok.type && !later.warning);
            const innerStyle = innerTok.warning
              ? 'text-amber-800 dark:text-amber-300 underline decoration-amber-500/80 decoration-wavy underline-offset-2'
              : replaced
                ? 'text-muted-foreground/80 underline decoration-muted-foreground/50 decoration-dotted underline-offset-2'
                : subtaskInnerTokenStyles[innerTok.type];
            innerPieces.push(
              <span key={absStart} className={innerStyle} style={{ font: 'inherit' }}>
                {rawText.slice(absStart, absEnd)}
              </span>,
            );
            innerCursor = absEnd;
          }
          innerPieces.push(rawText.slice(innerCursor, token.end));
          pieces.push(
            <mark key={token.start} className={`rounded-sm ${outerColor}`} style={{ font: 'inherit' }}>
              {innerPieces}
            </mark>,
          );
        }
      } else {
        const color = state === 'warning' ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
          : state === 'overridden' ? 'bg-muted/70 text-muted-foreground' : tokenColors[token.type];
        pieces.push(<mark key={token.start} className={`rounded-sm ${color}`} style={{ font: 'inherit' }}>{rawText.slice(token.start, token.end)}</mark>);
      }
      cursor = token.end;
    }
    pieces.push(rawText.slice(cursor));
    return pieces;
  }, [rawText, tokenFeedback]);

  const insertBracketSubtask = () => {
    const input = inputRef.current;
    if (input) {
      input.focus({ preventScroll: true });
      const start = input.selectionStart ?? rawText.length;
      const beforeChar = start > 0 ? rawText[start - 1] : '';
      const prefix = beforeChar && !/\s/.test(beforeChar) ? ' ' : '';
      insertTextIntoInput(input, `${prefix}[ ]`, prefix.length + 1);
      return;
    }
    setRawText((prev) => `${prev}${prev.length > 0 && !prev.endsWith(' ') ? ' ' : ''}[ ]`);
  };

  const insertSymbol = (sym: string) => {
    // Also trigger modal immediately if relevant
    if (sym === "~") setIsDurationModalOpen(true);
    else if (sym === "^") setIsRecurrenceModalOpen(true);
    else if (sym === "#") setIsCategoryModalOpen(true);
    else if (sym === ">") setIsSegmentModalOpen(true);
    else if (sym === "!") setIsPriorityModalOpen(true);
    else if (sym === "[") insertBracketSubtask();
    else {
      setRawText((prev) => {
        const spacer = prev.length > 0 && !prev.endsWith(" ") ? " " : "";
        return `${prev}${spacer}${sym}`;
      });
      if (inputRef.current) {
        inputRef.current.focus();
      }
    }
  };

  const [savingTask, setSavingTask] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    // Recognized metadata alone must not become the task's literal title.
    const finalTitle = parsed.title;
    if (!finalTitle || hasEmptySubtask || (!onAddTask && !onAddTaskWithSubtasks) || savingTask) return;

    const isUnscheduled = effectiveDateId === 'inbox';
    const finalSegmentId = isUnscheduled ? '' : (effectiveSegmentId ?? "");
    const finalSegmentName = isUnscheduled ? '' : (effectiveSegment?.name ?? fields.segmentName ?? parsed.segmentName ?? defaultSegmentName ?? "");

    const newTask: NewSegmentTask = {
      title: finalTitle,
      dateId: effectiveDateId,
      ...(isUnscheduled ? { isInbox: true } : {}),
      scheduledTime: isUnscheduled ? undefined : effectiveScheduledTime,
      estimatedMinutes: effectiveEstimatedMinutes,
      segmentId: finalSegmentId,
      segmentName: finalSegmentName,
      categoryId: fields.categoryId ?? effectiveCategoryId,
      priority: effectivePriority,
      notes: fields.notes ?? parsed.notes,
      // Preserve repeat intent on unscheduled Inbox tasks so they remain visible in Recurring & Plan later.
      recurrence: effectiveRecurrence,
    };

    const submittedState = captureDraftSignature(rawText, fields);
    setSavingTask(true); setSaveError('');
    try {
      const categoryIdsByName = new Map(
        categories
          .filter((category) => !category.archivedAt)
          .map((category) => [category.name.trim().toLowerCase(), category.id] as const),
      );
      const ensureCategoryId = async (rawName: string): Promise<string> => {
        const trimmed = rawName.trim();
        const key = trimmed.toLowerCase();
        const existingId = categoryIdsByName.get(key);
        if (existingId) return existingId;
        const createdCategory = await addCategory({ name: trimmed, color: '#8b5cf6', icon: 'Bookmark', isSubject: false });
        categoryIdsByName.set(key, createdCategory.id);
        return createdCategory.id;
      };

      if (parsed.isNewCategory && parsed.categoryName && fields.categoryId === undefined) {
        newTask.categoryId = await ensureCategoryId(parsed.categoryName);
      }

      const subtaskPayloads: NewSegmentTask[] = [];
      for (const sub of parsed.subtasks) {
        if (!sub.title) continue;
        // Keep linked subtasks anchored to their parent's day so they never split into orphan rows.
        const childDateId = effectiveDateId;
        const childUnscheduled = childDateId === 'inbox';
        subtaskPayloads.push({
          title: sub.title,
          dateId: childDateId,
          ...(childUnscheduled ? { isInbox: true } : {}),
          scheduledTime: childUnscheduled ? undefined : sub.scheduledTime,
          estimatedMinutes: sub.estimatedMinutes,
          segmentId: childUnscheduled ? '' : (sub.segmentId ?? ''),
          segmentName: childUnscheduled ? '' : (sub.segmentName ?? ''),
          notes: sub.notes,
        });
      }

      if (subtaskPayloads.length > 0 && onAddTaskWithSubtasks) {
        await onAddTaskWithSubtasks(newTask, subtaskPayloads);
      } else if (onAddTask) {
        const createdParent = await onAddTask(newTask);
        if (subtaskPayloads.length > 0 && createdParent && typeof createdParent === 'object' && 'id' in createdParent) {
          for (let idx = 0; idx < subtaskPayloads.length; idx++) {
            await onAddTask({
              ...subtaskPayloads[idx],
              parentTaskId: String((createdParent as SegmentTask).id),
              order: idx,
            });
          }
        }
      } else if (onAddTaskWithSubtasks) {
        await onAddTaskWithSubtasks(newTask, subtaskPayloads);
      }
      remember(reusableCaptureFields(newTask));
      try {
        const stored = readCaptureDraft(draftKey);
        if (stored && captureDraftSignature(stored.rawText, stored.fields) === submittedState) localStorage.removeItem(draftKey);
      } catch { /* Keep recoverable content when storage is unavailable. */ }
      if (captureDraftSignature(currentDraft.current.rawText, currentDraft.current.fields) === submittedState) {
        setDraftRestored(false);
        setRawText(defaultSeed);
        setFields({});
        if (onClose && closeOnSuccess) onClose();
        else if (autoFocus || document.activeElement === inputRef.current) {
          inputRef.current?.focus();
          requestAnimationFrame(() => placeCaretAtPromptStart());
        }
      } else if (newTask.recurrence) {
        // Never leave a previously selected repeat rule armed for the next task typed mid-save.
        setFields((prev) => {
          if (!prev.recurrence) return prev;
          const next = { ...prev };
          delete next.recurrence;
          return next;
        });
      }
    } catch (error) { setSaveError(error instanceof Error ? error.message : 'Could not save the task. Please try again.'); }
    finally { setSavingTask(false); }
  };

  const priorityLabel =
    effectivePriority === 1
      ? "P1 · High"
      : effectivePriority === 2
      ? "P2 · Medium"
      : effectivePriority === 3
      ? "P3 · Low"
      : "No Priority";

  const showLiveFeedback = captureFocused || rawText !== defaultSeed || Object.keys(fields).length > 0;
  const trimmedDefaultSeed = defaultSeed.trim();
  const userTypedLength = rawText === defaultSeed
    ? 0
    : trimmedDefaultSeed && rawText.endsWith(trimmedDefaultSeed)
      ? rawText.slice(0, rawText.length - trimmedDefaultSeed.length).trim().length
      : rawText.trim().length;

  return (
    <>
      {saveError && <p role="alert" className="mb-2 text-xs text-destructive">{saveError}</p>}
      <div
        className={`${inline ? 'capture-inline' : 'app-glass-surface rounded-2xl border border-border/70 bg-card/90 surface-tint p-3 shadow-xl transition-all'} ${className}`}
        onFocusCapture={() => setCaptureFocused(true)}
        onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setCaptureFocused(false); }}
      >
        <CssCollapse open={draftRestored}><div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground"><span>Draft restored · continue where you left off</span><button type="button" onClick={() => { setRawText(defaultSeed); setFields({}); setShowDetails(false); setDraftRestored(false); inputRef.current?.focus(); requestAnimationFrame(() => placeCaretAtPromptStart()); }} className="rounded-lg px-2 py-1 font-semibold hover:bg-muted hover:text-foreground">Discard draft</button></div></CssCollapse>
        {!inline && inheritedLabels.length > 0 && <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground"><span className="font-semibold">Last used attributes</span>{inheritedLabels.map((label, index) => <span key={index} className="rounded-md border border-primary/20 bg-primary/5 px-1.5 py-1 text-primary">{label}</span>)}<button type="button" onClick={() => remember({})} title="Stop applying last used attributes to new tasks" aria-label="Reset last used task attributes" className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-muted hover:text-foreground"><X className="h-3 w-3" />Reset</button></div>}
        <form onSubmit={handleSave} className={compact ? 'space-y-1.5' : 'space-y-2.5'}>
          <div
            className="capture-entry relative flex items-center"
            onMouseEnter={() => setEntryHovered(true)}
            onMouseLeave={() => setEntryHovered(false)}
          >
            <div
              ref={highlightRef}
              aria-hidden="true"
              className={`capture-highlight pointer-events-none absolute inset-0 overflow-hidden whitespace-pre rounded-xl border border-transparent px-3.5 py-2.5 text-sm font-medium text-foreground ${compact ? 'pr-28' : 'pr-10'}`}
            >{highlightedText}</div>
            <input
              ref={inputRef}
              type="text"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              onFocus={(e) => {
                if (rawText === defaultSeed && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === rawText.length) {
                  requestAnimationFrame(() => placeCaretAtPromptStart());
                }
              }}
              onMouseUp={(e) => {
                if (
                  rawText === defaultSeed
                  && !initialValue.trim()
                  && defaultSeed.startsWith(' ')
                  && e.currentTarget.selectionStart === 1
                  && e.currentTarget.selectionEnd === 1
                ) {
                  e.currentTarget.setSelectionRange(0, 0);
                }
              }}
              onScroll={syncHighlightScroll}
              onCompositionEnd={syncHighlightScroll}
              placeholder={placeholder}
              aria-label="Task title and shortcuts"
              aria-describedby={feedbackId}
              autoComplete="off"
              spellCheck={false}
              className={`capture-input relative w-full rounded-xl bg-transparent border border-border/50 px-3.5 py-2.5 text-sm font-medium text-transparent caret-foreground selection:bg-primary/25 placeholder:text-muted-foreground/60 focus:border-primary/70 focus:outline-none focus:ring-2 focus:ring-primary/20 transition ${compact ? 'pr-28' : 'pr-10'}`}
            />
            {compact && <button type="button" aria-expanded={showDetails} aria-controls={detailsId} aria-label="Task attributes"
              title="Task attributes" onClick={() => setShowDetails(!showDetails)}
              className="absolute right-[3.65rem] grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring">
              <SlidersHorizontal aria-hidden="true" className="size-4" />
            </button>}
            {(compact || rawText.trim().length > 0) && (
              <button
                type="submit"
                disabled={savingTask || !parsed.title || hasEmptySubtask}
                aria-label="Add task"
                className="absolute right-2 p-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
                title="Add task (Enter)"
              >
                {compact ? <span className="px-2 text-xs font-semibold">Add</span> : <ArrowRight className="w-4 h-4" />}
              </button>
            )}
            <FloatingSyntaxGuide
              title="Task Capture Shortcuts"
              subtitle="Type tokens anywhere in the title or click one to insert it cleanly."
              groups={TASK_CAPTURE_SYNTAX_GROUPS}
              typedLength={userTypedLength}
              active={entryHovered || captureFocused}
              badgeLabel="Capture syntax"
              align="right"
              onInsertToken={(token) => {
                const input = inputRef.current;
                if (input) {
                  input.focus({ preventScroll: true });
                  const start = input.selectionStart ?? rawText.length;
                  const beforeChar = start > 0 ? rawText[start - 1] : '';
                  const prefix = beforeChar && !/\s/.test(beforeChar) ? ' ' : '';
                  const inserted = `${prefix}${token}`;
                  const caretOffset = token === '[ ]' ? prefix.length + 1 : inserted.length;
                  insertTextIntoInput(input, inserted, caretOffset);
                } else {
                  setRawText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
                }
              }}
            />
          </div>

          <CssCollapse open={Boolean(inline && inheritedAttributes.length > 0 && showLiveFeedback)}>
            <div className="capture-inline-defaults" aria-label="Remembered task attributes">
              <span>Using</span>
              {inheritedAttributes.map(({ key, label }) => <button key={key} type="button" aria-label={`Stop remembering ${label}`}
                title={`Remove remembered ${label}`} onClick={() => {
                  const next = { ...remembered };
                  delete next[key];
                  if (key === 'segmentId') delete next.segmentName;
                  remember(next);
                }}>
                {label}<X aria-hidden="true" className="h-3 w-3" />
              </button>)}
              <button type="button" className="capture-reset" onClick={() => remember({})}>Clear defaults</button>
            </div>
          </CssCollapse>

          <div id={feedbackId} className="space-y-2 empty:hidden" aria-live="polite" aria-atomic="true">
            {compact && showLiveFeedback && <p className="px-1 text-xs text-muted-foreground">
              {effectiveDateId === 'inbox'
                ? 'Saved as unscheduled (plan later).'
                : `Planned for ${effectiveDateId === activityTodayId ? 'today' : formatTaskDate(effectiveDateId)}.`}
            </p>}
            {parentTokenFeedback.length > 0 && (!inline || showLiveFeedback) && <div className="flex flex-wrap gap-1.5">
              {parentTokenFeedback.map(({ token, label, state }) => {
                const Icon = tokenIcons[token.type];
                const color = state === 'warning' ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  : state === 'overridden' ? 'border-border bg-muted/50 text-muted-foreground' : `border-transparent ${tokenColors[token.type]}`;
                return <span key={token.start} className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors ${color}`}>
                  <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words"><code className="font-mono">{token.type === 'note' ? (token.raw.endsWith('//') && token.raw.length > 2 ? '// … //' : '//') : token.raw}</code><span aria-hidden="true"> → </span><span>{label}</span></span>
                </span>;
              })}
            </div>}
            {subtaskPreviews.length > 0 && (!inline || showLiveFeedback) && (
              <div className="space-y-1.5 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.04] p-2">
                <div className="flex items-center justify-between gap-2 px-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-700/80 dark:text-indigo-300/80">
                  <span className="inline-flex items-center gap-1">
                    <ListTree className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{subtaskPreviews.length} {subtaskPreviews.length === 1 ? 'Subtask' : 'Subtasks'} to create</span>
                  </span>
                  <span className="font-normal normal-case text-muted-foreground">Inherits date &amp; category if omitted</span>
                </div>
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                  {subtaskPreviews.map(({ index, sub, inheritedDate, inheritedCategory, ownBadges }) => (
                    <div
                      key={`${sub.start}-${index}`}
                      className="flex flex-col gap-1 rounded-lg border border-border/50 bg-background/70 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <CornerDownRight className="h-3 w-3 shrink-0 text-indigo-500" aria-hidden="true" />
                        <span className="font-mono text-[10px] text-muted-foreground">#{index + 1}</span>
                        <span className={sub.title ? 'font-medium text-foreground' : 'italic text-amber-700 dark:text-amber-300'}>
                          {sub.title || 'Add a subtask title…'}
                        </span>
                        {!sub.closed && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                            Close with ]
                          </span>
                        )}
                      </div>
                      {(ownBadges.length > 0 || inheritedDate || inheritedCategory) && (
                        <div className="flex flex-wrap items-center gap-1 pl-4">
                          {ownBadges.map(({ token, label, state }) => {
                            const Icon = tokenIcons[token.type];
                            const color = state === 'warning'
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                              : state === 'overridden'
                                ? 'border-border bg-muted/50 text-muted-foreground'
                                : `border-transparent ${tokenColors[token.type]}`;
                            return (
                              <span key={token.start} className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition-colors ${color}`}>
                                <Icon className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                <span className="truncate"><code className="font-mono">{token.type === 'note' ? '//' : token.raw}</code> → {label}</span>
                              </span>
                            );
                          })}
                          {inheritedDate && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              <Calendar className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                              <span>Inherited: {inheritedDate}</span>
                            </span>
                          )}
                          {inheritedCategory && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              <Tag className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                              <span>Inherited: #{inheritedCategory}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {parsed.warnings.map((warning, index) => <p key={index} className="flex items-start gap-1.5 text-[11px] text-amber-800 dark:text-amber-300"><AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />{warning}</p>)}
            {rawText.trim() && rawText !== defaultSeed && !parsed.title && <p className="text-[11px] text-muted-foreground">Add a task title before saving. Shortcuts only set its details.</p>}
            {hasEmptySubtask && parsed.title && <p className="text-[11px] text-amber-800 dark:text-amber-300">Add a title inside [ ] for each subtask or remove empty brackets before saving.</p>}
          </div>

          {/* Feature-Full Attribute Grid */}
          <CssCollapse open={showDetails}>
            <div id={detailsId} className={`${inline ? 'capture-inline-details grid gap-3 py-3' : 'app-glass-surface grid gap-2 rounded-2xl border border-border/60 bg-background/45 p-3'} sm:grid-cols-2 lg:grid-cols-4`}>
              {/* Day input */}
              <div className="space-y-1 text-[11px] font-semibold text-muted-foreground">
                <div className="flex items-center justify-between gap-2">
                  <span>Scheduled Day</span>
                  <button
                    type="button"
                    aria-pressed={effectiveDateId === 'inbox'}
                    onClick={() =>
                      setFields((f) => ({
                        ...f,
                        dateId: effectiveDateId === 'inbox' ? activityTodayId : 'inbox',
                      }))
                    }
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition ${
                      effectiveDateId === 'inbox'
                        ? 'bg-primary/15 text-primary'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {effectiveDateId === 'inbox' ? 'Pick a date' : 'Plan later'}
                  </button>
                </div>
                {effectiveDateId === 'inbox' ? (
                  <button
                    type="button"
                    onClick={() => setFields((f) => ({ ...f, dateId: activityTodayId }))}
                    className="flex h-9 w-full items-center justify-between rounded-xl border border-primary/40 bg-primary/10 px-2.5 text-xs font-semibold text-primary transition hover:bg-primary/15"
                  >
                    <span>Unscheduled · Plan later</span>
                    <Calendar className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                  </button>
                ) : (
                  <DateField
                    aria-label="Scheduled Day"
                    value={effectiveDateId}
                    onChange={(e) =>
                      setFields((f) => ({
                        ...f,
                        dateId: e.target.value || activityTodayId,
                      }))
                    }
                    className="h-9 w-full rounded-xl border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                  />
                )}
              </div>

              {/* Start time */}
              <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">
                Start Time
                <input
                  type="time"
                  value={effectiveScheduledTime ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, scheduledTime: e.target.value }))
                  }
                  className="h-9 w-full rounded-xl border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </label>

              {/* Estimated Duration Dial Trigger */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Estimated Duration
                </span>
                <button
                  type="button"
                  onClick={() => setIsDurationModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                    effectiveEstimatedMinutes
                      ? "border-amber-500/50 bg-amber-500/10 text-amber-400 font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {effectiveEstimatedMinutes
                        ? `${effectiveEstimatedMinutes}m (~${(
                            effectiveEstimatedMinutes / 25
                          ).toFixed(1)} Pomo)`
                        : "Set duration..."}
                    </span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>

              {/* Recurrence Rule Trigger */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Recurrence
                </span>
                <button
                  type="button"
                  onClick={() => setIsRecurrenceModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition truncate ${
                    effectiveRecurrence
                      ? "border-purple-500/50 bg-purple-500/10 text-purple-400 font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Repeat className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                    <span className="truncate">
                      {getRecurrenceLabel(effectiveRecurrence)}
                    </span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </button>
              </div>

              {/* Category Manager Trigger */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Category
                </span>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                    effectiveCategory
                      ? "border-purple-500/50 bg-purple-500/10 text-foreground font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    {effectiveCategory ? (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: effectiveCategory.color }}
                      />
                    ) : (
                      <Tag className="w-3.5 h-3.5 text-muted-foreground" />
                    )}
                    <span className="truncate">
                      {effectiveCategory ? effectiveCategory.name : "Select category..."}
                    </span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>

              {/* Priority Picker Trigger */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Priority
                </span>
                <button
                  type="button"
                  onClick={() => setIsPriorityModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                    effectivePriority
                      ? effectivePriority === 1
                        ? "border-rose-500/50 bg-rose-500/10 text-rose-400 font-bold"
                        : effectivePriority === 2
                        ? "border-amber-500/50 bg-amber-500/10 text-amber-400 font-bold"
                        : "border-sky-500/50 bg-sky-500/10 text-sky-400 font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Flag className="w-3.5 h-3.5" />
                    <span>{priorityLabel}</span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>

              {/* Segment Picker Trigger */}
              <div className="space-y-1 sm:col-span-2">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Time Segment
                </span>
                <button
                  type="button"
                  onClick={() => setIsSegmentModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                    effectiveSegment
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400 font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Layers className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="truncate">
                      {effectiveSegment
                        ? `${effectiveSegment.name} (${effectiveSegment.startTime} - ${effectiveSegment.endTime})`
                        : "No segment attached"}
                    </span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>

              {/* Note input */}
              <label className="space-y-1 text-[11px] font-semibold text-muted-foreground sm:col-span-2 lg:col-span-4">
                Task Note
                <textarea
                  rows={2}
                  value={fields.notes ?? parsed.notes ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, notes: e.target.value }))
                  }
                  placeholder="Context, formulas, or links for future you…"
                  className="w-full resize-y rounded-xl border border-border bg-card p-2 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </label>
            </div>
          </CssCollapse>

          {/* Quick Symbol Toolbar for Touch/Mobile & Desktop */}
          {!compact && <div className="flex flex-wrap items-center gap-1.5 pb-1 text-xs text-muted-foreground">
            <span className="text-[10px] uppercase font-semibold text-muted-foreground/60 mr-1 select-none">
              Options · @14:30 start time:
            </span>
            {[
              { id: 'date', icon: Calendar, label: `@${effectiveDateId === activityTodayId ? 'today' : effectiveDateId || 'date'}`, active: Boolean(effectiveDateId), action: () => setShowDetails(true) },
              { id: 'time', icon: Clock, label: effectiveScheduledTime || 'Start time', active: Boolean(effectiveScheduledTime), action: () => setShowDetails(true) },
              { id: 'duration', icon: Clock, label: effectiveEstimatedMinutes ? `~${effectiveEstimatedMinutes}m` : '~time dial', active: Boolean(effectiveEstimatedMinutes), action: () => insertSymbol('~') },
              { id: 'category', icon: Tag, label: parsed.isNewCategory && fields.categoryId === undefined ? `#${parsed.categoryName} · new` : effectiveCategory ? `#${effectiveCategory.name}` : '#category', active: Boolean(effectiveCategory || parsed.isNewCategory), action: () => insertSymbol('#') },
              { id: 'segment', icon: FolderGit2, label: effectiveSegment ? `>${effectiveSegment.name}` : '>segment', active: Boolean(effectiveSegment), action: () => insertSymbol('>') },
              { id: 'priority', icon: Flag, label: effectivePriority ? `!${effectivePriority} ${priorityLabel}` : '!priority', active: Boolean(effectivePriority), action: () => insertSymbol('!') },
              { id: 'repeat', icon: Repeat, label: effectiveRecurrence ? getRecurrenceLabel(effectiveRecurrence) : '^repeat', active: Boolean(effectiveRecurrence), action: () => insertSymbol('^') },
              { id: 'subtask', icon: ListTree, label: parsed.subtasks.length ? `[${parsed.subtasks.length} subtask${parsed.subtasks.length > 1 ? 's' : ''}]` : '[subtask]', active: parsed.subtasks.length > 0, action: () => insertSymbol('[') },
              { id: 'note', icon: FileText, label: '//note//', active: Boolean((fields.notes ?? parsed.notes)?.trim()), action: () => setShowDetails(true) },
            ].map(({ id, icon: Icon, label, active, action }) => <button key={id} type="button" onClick={action}
              aria-label={`Edit ${id}${active ? ' (set)' : ''}`} title={`Edit ${id}${active ? ' · already set' : ''}`}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${active ? 'border-primary/30 bg-primary/15 text-primary hover:bg-primary/25' : 'border-transparent bg-muted/60 hover:bg-muted hover:text-foreground'}`}>
              <Icon className="h-3 w-3 shrink-0" /><span className="max-w-48 truncate">{label}</span>
            </button>)}

            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                aria-expanded={showDetails}
                aria-controls={detailsId}
                onClick={() => setShowDetails(!showDetails)}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition flex items-center gap-1 ${
                  showDetails
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground"
                }`}
                title="Toggle full details panel"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{showDetails ? "Collapse" : "Attributes"}</span>
                {(parsed.tokens.length > 0 || fields.dateId ||
                  fields.scheduledTime ||
                  fields.priority ||
                  fields.recurrence ||
                  fields.notes ||
                  fields.estimatedMinutes ||
                  fields.categoryId ||
                  fields.segmentId) && (
                  <span className="rounded-full bg-white/20 px-1 text-[9px]">
                    Set
                  </span>
                )}
              </button>

              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition"
                  title="Close"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>}
        </form>
      </div>

      {/* Spotlight Modals */}
      <DurationDialModal
        isOpen={isDurationModalOpen}
        initialMinutes={effectiveEstimatedMinutes || 25}
        onClose={() => setIsDurationModalOpen(false)}
        onSave={(mins) => {
          setFields((f) => ({ ...f, estimatedMinutes: mins }));
        }}
      />

      <RecurrencePickerModal
        isOpen={isRecurrenceModalOpen}
        initialRecurrence={effectiveRecurrence}
        onClose={() => setIsRecurrenceModalOpen(false)}
        onSave={(rec) => {
          setFields((f) => ({ ...f, recurrence: rec ?? null }));
        }}
      />

      <CategoryManagerModal
        isOpen={isCategoryModalOpen}
        selectedCategoryId={effectiveCategoryId}
        onClose={() => setIsCategoryModalOpen(false)}
        onSelectCategory={(catId) => {
          setFields((f) => ({ ...f, categoryId: catId ?? '' }));
        }}
      />

      <SegmentPickerModal
        isOpen={isSegmentModalOpen}
        availableSegments={availableSegments}
        selectedSegmentId={effectiveSegmentId}
        onClose={() => setIsSegmentModalOpen(false)}
        onSelectSegment={(segId, segName) => {
          setFields((f) => ({ ...f, segmentId: segId, segmentName: segName }));
        }}
      />

      <PriorityPickerModal
        isOpen={isPriorityModalOpen}
        selectedPriority={effectivePriority}
        onClose={() => setIsPriorityModalOpen(false)}
        onSelectPriority={(prio) => {
          setFields((f) => ({ ...f, priority: prio ?? null }));
        }}
      />
    </>
  );
}
