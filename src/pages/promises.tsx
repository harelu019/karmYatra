import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { surfaceMotion } from '@/lib/uiMotion';
import { useSettings } from '@/context/SettingsContext';
import { normalizePromiseHealLimit } from '@/utils/promiseHealing';
import { usePromiseAccess } from '@/hooks/usePromiseAccess';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCommitmentDate } from '@/utils/commitmentDates';
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Lock, Heart, ShieldCheck, Eye, EyeOff, Key, Settings, Archive } from 'lucide-react';
import { usePromises, type PromiseUpdate } from '../hooks/usePromises';
import { PromiseStack } from '../components/PromiseStack';
import { GoalWallBoard } from '@/components/goals/GoalWallBoard';
import { CommitmentSpotlight } from '@/components/goals/CommitmentSpotlight';
import { commitmentStatusUpdate } from '@/utils/commitmentStatus';
import { PromiseEditModal } from '../components/PromiseEditModal';
import { PINModal } from '../components/PINModal';
import type { Promise as UserPromise, NewPromise } from '../types/promises';
import { toast } from '@/lib/toast';

export default function PromisesPage() {
  const { settings } = useSettings();
  const healLimit = normalizePromiseHealLimit(settings.promiseHealLimit);
  const { access, unlocked, error: securityError, retry: retrySecurity } = usePromiseAccess();
  const hasPIN = access.kind === 'pending' ? null : access.kind === 'locked';
  const checkingPIN = access.kind === 'pending' && !securityError;
  const [dismissedHash, setDismissedHash] = useState<string | null>(null);

  const {
    promises,
    statusNeedsConnection,
    pendingChanges,
    queuedChangeErrors,
    error: promisesError,
    reorderPromises,
    loading: promisesLoading,
    addPromise,
    updatePromise,
    deletePromise,
    archivePromise,
    restorePromise,
    healPromise,
    getActivePromises,
    getArchivedPromises,
  } = usePromises();

  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const renderedSpotlightId = useExitRetainedValue(spotlightId);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<'verify' | 'setup' | 'change' | 'remove'>('verify');

  // Promise edit modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedPromise, setSelectedPromise] = useState<UserPromise | null>(null);

  // Tab state: 'active' | 'archived'
  const [tab, setTab] = useState<'active' | 'archived'>('active');

  const canAccess = unlocked;
  useEffect(() => {
    if (access.kind === 'locked' && !unlocked && !securityError && dismissedHash !== access.hash) {
      setPinModalMode('verify');
      setPinModalOpen(true);
    }
  }, [access, unlocked, securityError, dismissedHash]);

  useEffect(() => {
    const onNew = () => {
      if (!canAccess || checkingPIN || securityError || (hasPIN && !canAccess) || pinModalOpen || editModalOpen) return;
      setSelectedPromise(null);
      setEditModalOpen(true);
    };
    window.addEventListener('karmyatra:new-item', onNew);
    return () => window.removeEventListener('karmyatra:new-item', onNew);
  }, [canAccess, checkingPIN, editModalOpen, hasPIN, pinModalOpen, securityError]);

  const handlePINSuccess = () => {
    setPinModalOpen(false);
    if (access.kind === 'locked') setDismissedHash(access.hash);
  };

  const handleCreatePromise = async (newPromise: NewPromise) => {
    try {
      await addPromise(newPromise);
      toast.success('Promise added to stack!');
    } catch (err) {
      toast.error('Failed to add promise.');
      throw err;
    }
  };

  const handleUpdatePromise = async (id: string, updates: PromiseUpdate) => {
    try {
      await updatePromise(id, updates);
      toast.success('Promise updated!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update promise.');
      throw err;
    }
  };

  const handleCheckIn = async (id: string, health: UserPromise['health']) => {
    try {
      const updates: PromiseUpdate = { health };
      if (health === 'completed') {
        updates.status = 'completed';
        updates.completedAt = new Date().toISOString();
        updates.archivedAt = null;
      }
      await updatePromise(id, updates);
      toast.success(health === 'completed' ? 'Promise completed! Great work!' : 'Check-in saved!', { icon: '✨' });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to check in.');
    }
  };

  const handleArchivePromise = async (id: string) => {
    try {
      await archivePromise(id);
      toast.success('Promise moved to archive.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to archive.');
    }
  };

  const handleRestorePromise = async (id: string) => {
    try {
      await restorePromise(id);
      toast.success('Promise restored.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to restore.');
    }
  };

  const handleDeletePromise = async (id: string) => {
    try {
      await deletePromise(id);
      toast.success('Promise deleted permanently.');
    } catch (err) {
      toast.error('Failed to delete promise.');
      throw err;
    }
  };

  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full flex flex-col gap-6 sm:gap-7">
          
          {/* Header Hero */}
          <motion.div
            {...surfaceMotion()}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-5 h-px bg-primary/40 rounded-full" />
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                    Commitments
                  </p>
                </div>
              </div>

              {/* Settings button to change PIN */}
              {canAccess && (
                <div className="flex gap-2">
                {hasPIN && <button type="button" onClick={() => { setPinModalMode('remove'); setPinModalOpen(true); }} className="rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted">Remove PIN</button>}
                <button
                  onClick={() => {
                    setPinModalMode(hasPIN ? 'change' : 'setup');
                    setPinModalOpen(true);
                  }}
                  className="p-2 border border-border rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-all flex items-center gap-1.5 text-xs font-semibold"
                  title={hasPIN ? "Change PIN" : "Add optional PIN"}
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{hasPIN ? "Change PIN" : "Add optional PIN"}</span>
                </button>
                </div>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-2 font-normal leading-relaxed">
              Promises and commitments you make to yourself. An optional access PIN can be added whenever you choose.
            </p>
            {canAccess && statusNeedsConnection && <p className="mt-2 text-xs leading-relaxed text-muted-foreground">While offline, promise status changes and healing are saved locally and queued to confirm against your heal limit when you reconnect.</p>}
            {canAccess && pendingChanges > 0 && <p role="status" className="mt-2 text-xs text-muted-foreground">{pendingChanges} promise {pendingChanges === 1 ? 'change is' : 'changes are'} saved on this device, awaiting confirmation.</p>}
            {canAccess && queuedChangeErrors.map(message => <p role="alert" key={message} className="mt-2 text-xs text-destructive">{message} Review queued changes in Sync status.</p>)}
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3.5" />
          </motion.div>

          {checkingPIN ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <div className="w-6 h-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
              <p className="text-xs text-muted-foreground">Checking security preferences...</p>
            </div>
          ) : securityError ? (
            <div role="alert" className="app-glass-surface rounded-2xl border border-border bg-card p-6"><p className="text-sm">{securityError}</p><button type="button" className="mt-4 rounded-xl border border-border px-4 py-2 text-sm" onClick={() => retrySecurity()}>Retry</button></div>
          ) : hasPIN && !canAccess ? (
            /* PIN LOCKED STATE */
            <motion.div
              {...surfaceMotion()}
              className="app-glass-surface rounded-3xl border border-border bg-card p-10 flex flex-col items-center text-center gap-5 mt-2"
            >
              <div className="w-14 h-14 rounded-2xl bg-muted/60 flex items-center justify-center text-muted-foreground">
                <Lock className="w-7 h-7" />
              </div>
              <div>
                <h3 className="font-bold text-base text-foreground">Locked Section</h3>
                <p className="text-xs text-muted-foreground mt-1 max-w-xs leading-relaxed">
                  Enter your Promises access PIN to view and manage this tab.
                </p>
              </div>
              <button
                onClick={() => {
                  setDismissedHash(null);
                  setPinModalMode('verify');
                  setPinModalOpen(true);
                }}
                className="h-11 w-full max-w-[180px] rounded-xl bg-primary hover:bg-primary/95 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-1.5"
              >
                <Key className="w-3.5 h-3.5" />
                Unlock with PIN
              </button>
            </motion.div>
          ) : (
            /* ACTIVE PROMISES MAIN DASHBOARD */
            <motion.div
              {...surfaceMotion()}
              className="flex flex-col gap-6"
            >
              {/* Tab Selector & Add button */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div role="tablist" data-keyboard-tabs data-keyboard-tabs-primary aria-label="Promises views" className="app-glass-surface flex items-center gap-1.5 bg-muted/50 border border-border/40 p-1 rounded-xl">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'active'}
                    onClick={() => setTab('active')}
                    className={`px-4 py-1.5 rounded-lg font-bold text-xs transition-all ${
                      tab === 'active' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    The Promises Wall
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'archived'}
                    onClick={() => setTab('archived')}
                    className={`px-4 py-1.5 rounded-lg font-bold text-xs transition-all flex items-center gap-1 ${
                      tab === 'archived' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Archive className="w-3 h-3" />
                    Archived
                  </button>
                </div>

                <button
                  onClick={() => {
                    setSelectedPromise(null);
                    setEditModalOpen(true);
                  }}
                  className="h-9.5 px-4 rounded-xl bg-primary hover:bg-primary/95 text-white font-bold text-xs shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Add Promise
                </button>
              </div>

              {/* Stack List */}
              {promisesLoading ? (
                <div className="flex flex-col gap-3">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-24 rounded-2xl bg-card border border-border/60 p-4.5 flex flex-col gap-2.5">
                      <div className="h-4 w-1/3 rounded bg-muted" />
                      <div className="h-3 w-2/3 rounded bg-muted" />
                      <div className="h-3 w-1/4 rounded bg-muted mt-2" />
                    </Skeleton>
                  ))}
                </div>
              ) : tab === 'active' ? (
                <section aria-label="Promises wall" className="app-glass-surface rounded-2xl border border-border/60 bg-background/25 p-3">
                  <h2 className="mb-1 font-serif text-2xl font-semibold">Keep your word. Build your world.</h2>
                  <p className="mb-4 text-xs text-muted-foreground">Every promise has a place. Completed promises form your foundation. New promises get {healLimit} lifetime {healLimit === 1 ? 'heal' : 'heals'}; existing promises keep their original allowance.</p>
                  {promisesError ? <p role="alert" className="p-4 text-sm text-destructive">{promisesError}</p> : getActivePromises().length === 0 ? <p className="py-14 text-center text-sm text-muted-foreground">Add your first promise to start building.</p> : <GoalWallBoard kind="promise" goals={getActivePromises()} onExpand={item => setSpotlightId(item.id)} onDrop={async (ids, placement) => {
                    try { await reorderPromises(ids, placement); } catch (error) { toast.error('Could not save the new layout.'); throw error; }
                  }} />}
                </section>
              ) : (
                <PromiseStack
                  promises={getArchivedPromises()}
                  onEdit={(promise) => {
                    setSelectedPromise(promise);
                    setEditModalOpen(true);
                  }}
                  onArchive={handleArchivePromise}
                  onRestore={handleRestorePromise}
                  onCheckIn={handleCheckIn}
                />
              )}
            </motion.div>
          )}

        </div>
      </main>

      {/* PIN Security Modal */}
      <PINModal
        isOpen={pinModalOpen}
        mode={pinModalMode}
        onSuccess={handlePINSuccess}
        onClose={() => {
          setPinModalOpen(false);
          if (access.kind === 'locked') setDismissedHash(access.hash);
        }}
      />

      <AnimatePresence>
      {canAccess && renderedSpotlightId && promises.find(item => item.id === renderedSpotlightId) && <CommitmentSpotlight key={renderedSpotlightId} open={Boolean(spotlightId)}
        item={promises.find(item => item.id === renderedSpotlightId)!} kind="promise" statusNeedsConnection={statusNeedsConnection} onClose={() => setSpotlightId(null)}
        onEdit={item => { setSelectedPromise(item); setEditModalOpen(true); }}
        onStatus={async (item, status) => { await updatePromise(item.id, commitmentStatusUpdate(status)); toast.success(status === 'broken' ? 'Promise marked as broken.' : 'Promise updated.'); }}
        onHeal={async item => { await healPromise(item.id); toast.success('Promise healed. You have another chance to keep your word.'); }}
      ><dl className="mt-5 grid grid-cols-2 gap-4 rounded-xl border border-border p-4 text-sm"><div><dt className="text-xs text-muted-foreground">Deadline</dt><dd>{promises.find(item => item.id === renderedSpotlightId)?.deadline ? formatCommitmentDate(promises.find(item => item.id === renderedSpotlightId)?.deadline, false) : 'No deadline'}</dd></div><div><dt className="text-xs text-muted-foreground">Commitment</dt><dd className="capitalize">{promises.find(item => item.id === renderedSpotlightId)?.type}</dd></div></dl></CommitmentSpotlight>}
      </AnimatePresence>

      {/* Promise Edit/Add Modal */}
      <PromiseEditModal
        isOpen={editModalOpen && canAccess}
        statusNeedsConnection={statusNeedsConnection}
        promise={selectedPromise}
        onSave={handleCreatePromise}
        onUpdate={handleUpdatePromise}
        onDelete={handleDeletePromise}
        onClose={() => {
          setEditModalOpen(false);
          setSelectedPromise(null);
        }}
      />
    </div>
  );
}
