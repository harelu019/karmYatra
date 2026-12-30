import { promiseHealLimit, promiseHealCount } from '@/utils/promiseHealing';
import { DateField } from '@/components/ui/date-field';
import { ResponsivePopup } from '@/components/ui/ResponsivePopup';
import { CommitmentImageEditor } from './goals/CommitmentImageEditor';
import type { CommitmentImage } from '@/utils/commitmentImages';
import { useState, useEffect } from 'react';
import { X, Star, Lock, Trash2, Save, Loader2, CheckCircle2 } from 'lucide-react';
import type { Promise as UserPromise, NewPromise } from '../types/promises';
import type { PromiseUpdate } from '../hooks/usePromises';
import { getLocalTodayId } from '../utils/localDate';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface PromiseEditModalProps {
  isOpen: boolean;
  statusNeedsConnection?: boolean;
  promise?: UserPromise | null;
  onSave: (promise: NewPromise) => Promise<void>;
  onUpdate: (promiseId: string, updates: PromiseUpdate) => Promise<void>;
  onDelete?: (promiseId: string) => Promise<void>;
  onClose: () => void;
}

export function PromiseEditModal({
  isOpen,
  statusNeedsConnection = false,
  promise,
  onSave,
  onUpdate,
  onDelete,
  onClose,
}: PromiseEditModalProps) {
  const isEditMode = Boolean(promise);
  const mustHeal = promise?.status === 'broken' || (promise?.status === 'archived' && promise.archivedStatus === 'broken');

  const [images, setImages] = useState<CommitmentImage[]>([]);
  const [imagesBusy, setImagesBusy] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<'committed' | 'stretch'>('committed');
  const [deadline, setDeadline] = useState('');
  const [status, setStatus] = useState<UserPromise['status']>('active');
  const [health, setHealth] = useState<UserPromise['health']>('on-track');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      if (promise) {
        setTitle(promise.title);
        setImages(promise.images ?? []);
        setDescription(promise.description ?? '');
        setType(promise.type);
        setDeadline(promise.deadline ?? '');
        setStatus(promise.status);
        setHealth(promise.health ?? 'on-track');
      } else {
        setTitle('');
        setImages([]);
        setDescription('');
        setType('committed');
        setDeadline('');
        setStatus('active');
        setHealth('on-track');
      }
      setError('');
      setImagesBusy(false);
    }
  }, [promise, isOpen]);

  function validate(): string | null {
    if (!title.trim()) return 'Promise title is required.';
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (imagesBusy) return;
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError('');

    try {
      if (isEditMode && promise) {
        const updates: PromiseUpdate = {};
        if (JSON.stringify(images) !== JSON.stringify(promise.images ?? [])) updates.images = images;
        
        if (title.trim() !== promise.title) updates.title = title.trim();
        
        const currentDesc = description.trim();
        const initialDesc = (promise.description ?? '').trim();
        if (currentDesc !== initialDesc) updates.description = currentDesc || null;
        
        if (type !== promise.type) updates.type = type;
        
        const currentDeadline = deadline;
        const initialDeadline = promise.deadline ?? '';
        if (currentDeadline !== initialDeadline) updates.deadline = currentDeadline || null;
        
        if (status !== promise.status) {
          updates.status = status;
          if (status === 'completed') {
            updates.completedAt = new Date().toISOString();
            updates.health = 'completed';
            updates.archivedAt = null;
          } else if (status === 'archived') {
            updates.archivedAt = new Date().toISOString();
            updates.completedAt = null;
          } else {
            updates.completedAt = null;
            updates.archivedAt = null;
            if (health === 'completed') {
              updates.health = 'on-track';
            }
          }
        }
        
        if (status !== 'completed' && health !== promise.health) {
          updates.health = health;
        }

        if (Object.keys(updates).length > 0) {
          await onUpdate(promise.id, updates);
        }
      } else {
        const payload: NewPromise = {
          title: title.trim(),
          images,
          description: description.trim() || undefined,
          type,
          status,
          health: status === 'completed' ? 'completed' : health,
          deadline: deadline || undefined,
        };
        await onSave(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  function handleDelete() {
    if (!promise || !onDelete) return;
    setConfirmDeleteOpen(true);
  }

  async function confirmDeletePromise() {
    if (!promise || !onDelete) return;
    setConfirmDeleteOpen(false);
    setDeleting(true);
    try {
      await onDelete(promise.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete promise.');
    } finally {
      setDeleting(false);
    }
  }

  const todayISO = getLocalTodayId();

  return (
    <>
      <ResponsivePopup.Root
        open={isOpen}
        onOpenChange={(next) => {
          if (!next && !confirmDeleteOpen && !saving && !deleting) onClose();
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            aria-describedby={undefined}
            onEscapeKeyDown={(event) => {
              if (confirmDeleteOpen || saving || deleting) event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if (confirmDeleteOpen || saving || deleting) event.preventDefault();
            }}
            className="z-50 items-end p-0 sm:items-center sm:p-5"
          >
            {/* Modal content */}
            <div className="ui-presence-surface app-popup-surface flex max-h-[90dvh] w-full max-w-[900px] flex-col overflow-hidden rounded-t-3xl border border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl sm:w-[min(94vw,900px)] sm:rounded-3xl sm:pb-0">
              {/* Header */}
              <ResponsivePopup.Header className="flex items-center justify-between border-b border-border px-5 pb-4 pt-5 sm:px-8 sm:pt-8">
                <ResponsivePopup.Title className="font-serif text-2xl font-bold text-[hsl(var(--foreground))]">
                  {isEditMode ? 'Edit Promise' : 'New Promise'}
                </ResponsivePopup.Title>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving || deleting}
                  aria-label="Close modal"
                  className="shrink-0 rounded-xl p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </ResponsivePopup.Header>

              {/* Form */}
              <form onSubmit={handleSubmit} className="responsive-popup-body grid grid-cols-1 items-start gap-4 p-5 sm:grid-cols-2 sm:px-8 sm:pb-8">
                {error && (
                  <div className="sm:col-span-2 px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs font-semibold rounded-xl">
                    {error}
                  </div>
                )}

                <div className="sm:col-span-2">
                  <CommitmentImageEditor key={promise?.id ?? "new-promise"} images={images} onChange={setImages} onBusyChange={setImagesBusy} disabled={saving} />
                </div>

                {/* Title */}
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Title</label>
                  <input
                    type="text"
                    required
                    placeholder="I promise to..."
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="h-11 px-4 rounded-xl border border-[hsl(var(--border))] bg-transparent text-[15px] focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary text-foreground"
                  />
                </div>

                {/* Description */}
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Description (Optional)</label>
                  <textarea
                    placeholder="Details, parameters, or rules..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={2}
                    className="p-3 rounded-xl border border-[hsl(var(--border))] bg-transparent text-[15px] focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary text-foreground resize-none"
                  />
                </div>

                {/* Type Grid */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setType('committed')}
                    className={`h-11 rounded-xl font-semibold text-xs border transition-colors flex items-center justify-center gap-1.5 ${
                      type === 'committed'
                        ? 'border-primary bg-primary/10 text-primary font-bold'
                        : 'border-[hsl(var(--border))] hover:bg-muted text-muted-foreground'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Committed
                  </button>
                  <button
                    type="button"
                    onClick={() => setType('stretch')}
                    className={`h-11 rounded-xl font-semibold text-xs border transition-colors flex items-center justify-center gap-1.5 ${
                      type === 'stretch'
                        ? 'border-primary bg-primary/10 text-primary font-bold'
                        : 'border-[hsl(var(--border))] hover:bg-muted text-muted-foreground'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    Stretch Goal
                  </button>
                </div>

                {/* Health Tracker (Only if not completed) */}
                {status !== 'completed' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Current Health</label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        { val: 'on-track', label: 'On Track', color: 'bg-emerald-500 text-emerald-500' },
                        { val: 'medium', label: 'Medium', color: 'bg-amber-500 text-amber-500' },
                        { val: 'at-risk', label: 'At Risk', color: 'bg-rose-500 text-rose-500' },
                        { val: 'off-track', label: 'Off Track', color: 'bg-purple-500 text-purple-500' },
                      ].map((item) => (
                        <button
                          key={item.val}
                          type="button"
                          onClick={() => setHealth(item.val as any)}
                          className={`h-10 rounded-lg text-[10px] font-bold border transition-colors flex flex-col items-center justify-center gap-1 ${
                            health === item.val
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-[hsl(var(--border))] hover:bg-muted text-muted-foreground'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${item.color}`} />
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Deadline */}
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Deadline (Optional)</label>
                  <DateField
                    min={todayISO}
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="h-11 px-4 rounded-xl border border-[hsl(var(--border))] bg-transparent text-[15px] focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary text-foreground"
                  />
                </div>

                {/* Edit Status Row */}
                {isEditMode && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Status</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as any)}
                      className="h-11 px-3.5 rounded-xl border border-[hsl(var(--border))] bg-transparent text-[15px] focus:outline-none focus:border-primary text-foreground"
                    >
                      <option value="active" disabled={mustHeal} className="bg-[hsl(var(--popover))] text-foreground">Active</option>
                      <option value="broken" className="bg-popover text-foreground">Broken</option>
                      <option value="completed" disabled={mustHeal} className="bg-[hsl(var(--popover))] text-foreground">Completed</option>
                      <option value="archived" className="bg-[hsl(var(--popover))] text-foreground">Archived</option>
                    </select>
                    {statusNeedsConnection && <p className="text-xs leading-relaxed text-muted-foreground">Offline status changes are saved on this device and confirmed when you reconnect.</p>}
                    {mustHeal && <p className="text-xs leading-relaxed text-muted-foreground">{promiseHealCount(promise!) >= promiseHealLimit(promise!) ? 'This promise has reached its lifetime heal limit. Settings changes apply only to new promises.' : 'To try again, open this promise on the wall and choose Heal promise.'}</p>}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="sm:col-span-2 flex items-center gap-3 mt-2 shrink-0">
                  {isEditMode && onDelete && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={imagesBusy || saving || deleting}
                      className="w-12 h-12 rounded-xl border border-rose-500/30 bg-rose-500/5 hover:bg-rose-500/10 text-rose-500 transition-colors flex items-center justify-center shrink-0"
                    >
                      {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={imagesBusy || saving || deleting}
                    className="flex-1 h-12 rounded-xl bg-primary hover:bg-primary/95 disabled:opacity-40 font-bold text-xs text-white shadow-lg shadow-primary/25 transition-colors flex items-center justify-center gap-1.5"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : isEditMode ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {isEditMode ? 'Update Promise' : 'Create Promise'}
                  </button>
                </div>
              </form>
            </div>
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>
      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete this promise permanently?"
        description="This promise and its history will be removed permanently."
        confirmLabel="Delete permanently"
        destructive
        onConfirm={confirmDeletePromise}
      />
    </>
  );
}
