import { formatCommitmentDate } from '@/utils/commitmentDates';
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Lock, Heart, ShieldCheck, Eye, EyeOff, Key, Settings, Archive } from 'lucide-react';
import { doc, getDoc } from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { usePromises, type PromiseUpdate } from '../hooks/usePromises';
import { PromiseStack } from '../components/PromiseStack';
import { GoalWallBoard } from '@/components/goals/GoalWallBoard';
import { CommitmentSpotlight } from '@/components/goals/CommitmentSpotlight';
import { commitmentStatusUpdate } from '@/utils/commitmentStatus';
import { PromiseEditModal } from '../components/PromiseEditModal';
import { PINModal } from '../components/PINModal';
import type { Promise as UserPromise, NewPromise } from '../types/promises';
import { toast } from 'sonner';

export default function PromisesPage() {
  const { user, isPINVerified, setPINVerified } = useAuth();
  const uid = user?.uid ?? '';

  const {
    promises,
    error: promisesError,
    reorderPromises,
    loading: promisesLoading,
    addPromise,
    updatePromise,
    deletePromise,
    archivePromise,
    restorePromise,
    getActivePromises,
    getArchivedPromises,
  } = usePromises();

  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [hasPIN, setHasPIN] = useState<boolean | null>(null);
  const [checkingPIN, setCheckingPIN] = useState(true);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<'verify' | 'setup' | 'change'>('verify');

  // Promise edit modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedPromise, setSelectedPromise] = useState<UserPromise | null>(null);

  // Tab state: 'active' | 'archived'
  const [tab, setTab] = useState<'active' | 'archived'>('active');

  const securityRef = doc(db, 'users', uid, 'userSettings', 'security');

  const checkPinConfig = async () => {
    if (!uid) return;
    setCheckingPIN(true);
    try {
      const snap = await getDoc(securityRef);
      if (snap.exists() && snap.data().pinHash) {
        setHasPIN(true);
        if (!isPINVerified) {
          setPinModalMode('verify');
          setPinModalOpen(true);
        }
      } else {
        setHasPIN(false);
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load security settings.');
    } finally {
      setCheckingPIN(false);
    }
  };

  useEffect(() => {
    checkPinConfig();
  }, [uid, isPINVerified]);

  const handlePINSuccess = () => {
    setPinModalOpen(false);
    setPINVerified(true);
    setHasPIN(true);
    toast.success('Access Granted!', { icon: '🔑' });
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
      toast.error('Failed to update promise.');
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
      } else {
        updates.status = 'active';
        updates.completedAt = null;
        updates.archivedAt = null;
      }
      await updatePromise(id, updates);
      toast.success(health === 'completed' ? 'Promise completed! Great work!' : 'Check-in saved!', { icon: '✨' });
    } catch (err) {
      toast.error('Failed to check in.');
    }
  };

  const handleArchivePromise = async (id: string) => {
    try {
      await archivePromise(id);
      toast.success('Promise moved to archive.');
    } catch (err) {
      toast.error('Failed to archive.');
    }
  };

  const handleRestorePromise = async (id: string) => {
    try {
      await restorePromise(id);
      toast.success('Promise restored to active.');
    } catch (err) {
      toast.error('Failed to restore.');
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
    <div className="min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="relative flex-1 w-full py-7 sm:py-10">
        <div className="max-w-6xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">
          
          {/* Header Hero */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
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
              {isPINVerified && hasPIN && (
                <button
                  onClick={() => {
                    setPinModalMode('change');
                    setPinModalOpen(true);
                  }}
                  className="p-2 border border-border rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-all flex items-center gap-1.5 text-xs font-semibold"
                  title="Change PIN"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Change PIN</span>
                </button>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-2 font-normal leading-relaxed">
              Promises and commitments you make to yourself. The PIN is an in-app access prompt; it does not encrypt synced or cached content.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3.5" />
          </motion.div>

          {checkingPIN ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <div className="w-6 h-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
              <p className="text-xs text-muted-foreground">Checking security preferences...</p>
            </div>
          ) : !hasPIN ? (
            /* PIN SETUP SCREEN */
            <motion.div
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-3xl border border-border bg-card p-6 sm:p-8 flex flex-col items-center text-center gap-5 mt-2 shadow-sm"
            >
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center text-primary">
                <Lock className="w-7 h-7" />
              </div>
              <div className="flex flex-col gap-1.5 max-w-sm">
                  <h3 className="font-bold text-lg text-foreground">Add a Promises access PIN</h3>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Set a 4 to 6 digit PIN to add an access prompt before opening this tab. This does not encrypt your synced or cached data.
                </p>
              </div>
              <button
                onClick={() => {
                  setPinModalMode('setup');
                  setPinModalOpen(true);
                }}
                className="h-12 w-full max-w-[240px] rounded-2xl bg-primary hover:bg-primary/95 text-white font-bold text-xs shadow-lg shadow-primary/20 hover:shadow-primary/35 transition-all flex items-center justify-center gap-1.5"
              >
                <Key className="w-3.5 h-3.5" />
                Set Access PIN
              </button>
            </motion.div>
          ) : !isPINVerified ? (
            /* PIN LOCKED STATE */
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-3xl border border-border bg-card p-10 flex flex-col items-center text-center gap-5 mt-2"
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
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3 }}
              className="flex flex-col gap-6"
            >
              {/* Tab Selector & Add button */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-1.5 bg-muted/50 border border-border/40 p-1 rounded-xl">
                  <button
                    onClick={() => setTab('active')}
                    className={`px-4 py-1.5 rounded-lg font-bold text-xs transition-all ${
                      tab === 'active' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    The Promises Wall
                  </button>
                  <button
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
                    <div key={i} className="h-24 rounded-2xl bg-card border border-border/60 p-4.5 animate-pulse flex flex-col gap-2.5">
                      <div className="h-4 w-1/3 rounded bg-muted" />
                      <div className="h-3 w-2/3 rounded bg-muted" />
                      <div className="h-3 w-1/4 rounded bg-muted mt-2" />
                    </div>
                  ))}
                </div>
              ) : tab === 'active' ? (
                <section aria-label="Promises wall" className="rounded-2xl border border-border/60 bg-background/25 p-3">
                  <h2 className="mb-1 font-serif text-2xl font-semibold">Keep your word. Build your world.</h2>
                  <p className="mb-4 text-xs text-muted-foreground">Every promise has a place. Completed promises form your foundation; broken ones can be rebuilt.</p>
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
          // If user hasn't verified yet, navigate them away from the protected page
          if (hasPIN && !isPINVerified) {
            window.history.back();
          }
        }}
      />

      <AnimatePresence>
      {hasPIN && isPINVerified && spotlightId && promises.find(item => item.id === spotlightId) && <CommitmentSpotlight key={spotlightId}
        item={promises.find(item => item.id === spotlightId)!} kind="promise" onClose={() => setSpotlightId(null)}
        onEdit={item => { setSelectedPromise(item); setEditModalOpen(true); }}
        onStatus={async (item, status) => { await updatePromise(item.id, commitmentStatusUpdate(status)); toast.success(status === 'broken' ? 'Marked as broken. You can restore this promise any time.' : 'Promise updated.'); }}
      ><dl className="mt-5 grid grid-cols-2 gap-4 rounded-xl border border-border p-4 text-sm"><div><dt className="text-xs text-muted-foreground">Deadline</dt><dd>{promises.find(item => item.id === spotlightId)?.deadline ? formatCommitmentDate(promises.find(item => item.id === spotlightId)?.deadline, false) : 'No deadline'}</dd></div><div><dt className="text-xs text-muted-foreground">Commitment</dt><dd className="capitalize">{promises.find(item => item.id === spotlightId)?.type}</dd></div></dl></CommitmentSpotlight>}
      </AnimatePresence>

      {/* Promise Edit/Add Modal */}
      <PromiseEditModal
        isOpen={editModalOpen && hasPIN === true && isPINVerified}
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
