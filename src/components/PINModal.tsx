import { useState, useEffect, useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Lock, ShieldCheck, AlertTriangle, RefreshCw, Key } from 'lucide-react';
import { doc, getDoc, setDoc, collection, getDocs, deleteDoc, writeBatch } from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { hashPIN, verifyPIN } from '../utils/pinHash';
import { localCache } from '../lib/localCache';

type PINModalProps = {
  isOpen: boolean;
  onClose?: () => void;
} & (
  { mode: 'verify'; onSuccess?: never; onVerifiedForView: (hash: string) => void }
  | { mode: 'verify' | 'setup' | 'change' | 'remove'; onSuccess: () => void; onVerifiedForView?: never }
);

export function PINModal({ isOpen, mode, onSuccess, onClose, onVerifiedForView }: PINModalProps) {
  const { user, clearPINVerification, verifyPINForSession } = useAuth();
  const uid = user?.uid ?? '';
  const viewOnly = mode === 'verify' && Boolean(onVerifiedForView);
  const live = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const submitting = useRef(false);
  useEffect(() => {
    live.current = isOpen;
    return () => { live.current = false; };
  }, [isOpen, uid]);

  const [step, setStep] = useState<'input' | 'confirm' | 'verify-current'>('input');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Lockout states
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<Date | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);

  // Forgot PIN reset state
  const [showForgotConfirm, setShowForgotConfirm] = useState(false);
  const [resetConfirmChecked, setResetConfirmChecked] = useState(false);

  const docRef = doc(db, 'users', uid, 'userSettings', 'security');

  useEffect(() => {
    if (!isOpen) return;

    setPin('');
    setConfirmPin('');
    setError('');
    setAttempts(0);
    setLockedUntil(null);
    setSecondsRemaining(0);
    setLoading(true);
    setStep(mode === 'change' || mode === 'remove' ? 'verify-current' : 'input');
    // Load security settings
    const loadSettings = async () => {
      if (!uid) { setLoading(false); return; }
      try {
        const snap = await getDoc(docRef);
        if (!live.current) return;
        if (snap.exists()) {
          const data = snap.data();
          if (mode === 'setup' && data.pinHash) setStep('verify-current');
          if (data.pinAttempts) setAttempts(data.pinAttempts);
          if (data.pinLockedUntil) {
            const until = new Date(data.pinLockedUntil);
            if (until.getTime() > Date.now()) {
              setLockedUntil(until);
              setSecondsRemaining(Math.ceil((until.getTime() - Date.now()) / 1000));
            }
          }
        }
      } catch (err) {
        if (!live.current) return;
        console.error('Failed to load PIN settings', err);
        setError('Could not load PIN settings. Close and try again.');
      }
      if (live.current) setLoading(false);
    };
    loadSettings();
  }, [isOpen, uid, mode]);

  // Lockout timer count down
  useEffect(() => {
    if (!lockedUntil) return;
    const interval = setInterval(() => {
      const remaining = Math.ceil((lockedUntil.getTime() - Date.now()) / 1000);
      if (remaining <= 0) {
        setLockedUntil(null);
        setAttempts(0);
        setSecondsRemaining(0);
        clearInterval(interval);
        // Reset attempts in database
        setDoc(docRef, { pinAttempts: 0, pinLockedUntil: null }, { merge: true }).catch(console.error);
      } else {
        setSecondsRemaining(remaining);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [lockedUntil]);

  const handleKeyPress = (num: string) => {
    if (lockedUntil || loading || submitting.current) return;
    setError('');
    if (pin.length < 6) {
      setPin(prev => prev + num);
    }
  };

  const handleBackspace = () => {
    if (lockedUntil || loading || submitting.current) return;
    setError('');
    setPin(prev => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (lockedUntil || loading || submitting.current) return;
    setError('');
    setPin('');
  };

  const handleSubmit = async () => {
    if (lockedUntil || loading || submitting.current || !live.current) return;
    if (pin.length < 4) {
      setError('PIN must be at least 4 digits.');
      return;
    }

    submitting.current = true;
    setLoading(true);
    try {
      if (mode === 'verify' || step === 'verify-current') {
        const snap = await getDoc(docRef);
        if (!live.current) return;
        const security = snap.data();
        const hash = security?.pinHash;
        if (typeof hash !== 'string' || !hash) {
          setError('No PIN configured. Set a PIN first.');
          return;
        }
        const savedLock = Date.parse(security.pinLockedUntil ?? '');
        if (savedLock > Date.now()) {
          setLockedUntil(new Date(savedLock));
          setSecondsRemaining(Math.ceil((savedLock - Date.now()) / 1000));
          return;
        }
        const verified = await verifyPIN(pin, hash);
        if (!live.current) return;
        if (verified) {
          if (mode === 'remove') {
            await setDoc(docRef, { pinHash: null, pinAttempts: 0, pinLockedUntil: null }, { merge: true });
            const prefs = localCache.get<any>(uid, 'userPreferences') ?? {};
            prefs.hasPIN = false;
            localCache.set(uid, 'userPreferences', prefs);
            clearPINVerification();
            onSuccess?.();
          } else if (step === 'verify-current') {
            await setDoc(docRef, { pinAttempts: 0, pinLockedUntil: null }, { merge: true });
            setAttempts(0);
            setPin('');
            setStep('input');
          } else {
            await setDoc(docRef, { pinAttempts: 0, pinLockedUntil: null }, { merge: true });
            if (!live.current) return;
            verifyPINForSession(hash, uid);
            if (viewOnly) onVerifiedForView?.(hash);
            else onSuccess?.();
          }
        } else {
          const savedAttempts = Number(security.pinAttempts);
          const nextAttempts = Math.max(attempts, Number.isFinite(savedAttempts) ? savedAttempts : 0) + 1;
          setAttempts(nextAttempts);
          setPin('');
          if (nextAttempts >= 3) {
            const lockTime = new Date(Date.now() + 30000);
            setLockedUntil(lockTime);
            setSecondsRemaining(30);
            await setDoc(docRef, { pinAttempts: nextAttempts, pinLockedUntil: lockTime.toISOString() }, { merge: true });
            setError('Too many failed attempts. Locked for 30 seconds.');
          } else {
            await setDoc(docRef, { pinAttempts: nextAttempts }, { merge: true });
            setError(`Incorrect PIN. ${3 - nextAttempts} attempts remaining.`);
          }
        }
      } else if (mode === 'setup' || mode === 'change') {
        if (step === 'input') {
          setConfirmPin(pin);
          setPin('');
          setStep('confirm');
          setLoading(false);
          return;
        } else {
          if (pin !== confirmPin) {
            setError('PINs do not match. Try again.');
            setPin('');
            setConfirmPin('');
            setStep('input');
            setLoading(false);
            return;
          }
          // Hash and save PIN
          const hashed = await hashPIN(pin);
          await setDoc(docRef, {
            pinHash: hashed,
            pinAttempts: 0,
            pinLockedUntil: null
          }, { merge: true });

          // Also save in localCache under userPreferences
          const prefs = localCache.get<any>(uid, 'userPreferences') ?? {};
          prefs.hasPIN = true;
          localCache.set(uid, 'userPreferences', prefs);

          if (!live.current) return;
          verifyPINForSession(hashed, uid);
          onSuccess?.();
        }
      }
    } catch (err) {
      setError('An error occurred. Please try again.');
      console.error(err);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  // Listen to physical keyboard events
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen || lockedUntil || showForgotConfirm || e.defaultPrevented) return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleKeyPress(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && (!viewOnly || !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault();
        handleSubmit();
      } else if (e.key === 'Escape' && onClose && !viewOnly) {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, lockedUntil, showForgotConfirm, pin, confirmPin, step, mode, onClose, viewOnly, loading]);

  // Triggers immediate submit only when input length hits the maximum of 6 digits in verify mode
  useEffect(() => {
    if (mode === 'verify' && pin.length === 6) {
      const t = setTimeout(() => {
        handleSubmit();
      }, 200);
      return () => clearTimeout(t);
    }
  }, [pin, mode]);

  const handleForgotPINReset = async () => {
    if (!resetConfirmChecked) return;
    setLoading(true);
    try {
      // 1. Delete all promises from Firestore
      const promisesRef = collection(db, 'users', uid, 'promises');
      const snap = await getDocs(promisesRef);
      const batch = writeBatch(db);
      snap.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();

      // 2. Delete PIN security settings
      await deleteDoc(docRef);

      // 3. Clear cache
      localCache.clear(uid);

      // 4. Reset local userPreferences
      const prefs = localCache.get<any>(uid, 'userPreferences') ?? {};
      delete prefs.hasPIN;
      localCache.set(uid, 'userPreferences', prefs);

      clearPINVerification();
      setShowForgotConfirm(false);
      setResetConfirmChecked(false);
      setPin('');
      setStep('input');
      setError('PIN reset successfully. Promises deleted.');
      if (onClose) onClose();
    } catch (err) {
      console.error(err);
      setError('Failed to reset PIN.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const content = <>
          {/* Header */}
          <div className="flex items-center justify-between pb-4 border-b border-border/50">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-primary" />
              <span className="text-sm font-semibold text-foreground">
                {mode === 'verify' ? 'Unlock Promises' : mode === 'remove' ? 'Remove PIN' : step === 'verify-current' ? 'Verify current PIN' : step === 'input' ? 'Create PIN' : 'Confirm PIN'}
              </span>
            </div>
            {onClose && (
              <button type="button" aria-label="Close Promises PIN" onClick={onClose} className="p-1 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Locked out state */}
          {lockedUntil ? (
            <div className="flex flex-col items-center justify-center py-10 text-center gap-4">
              <div className="w-16 h-16 rounded-full bg-rose-500/10 flex items-center justify-center">
                <Lock className="w-8 h-8 text-rose-500" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Too Many Failed Attempts</h3>
              <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
                Please wait {secondsRemaining} seconds before trying again.
              </p>
              {!viewOnly && <button
                onClick={() => setShowForgotConfirm(true)}
                className="mt-4 text-xs font-semibold text-rose-400 hover:text-rose-300 underline"
              >
                Forgot PIN?
              </button>}
            </div>
          ) : showForgotConfirm && !viewOnly ? (
            <div className="flex flex-col py-6 gap-4">
              <div className="flex items-start gap-3 p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl">
                <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-bold text-rose-500">Destructive Action Warning</h4>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    Resetting your PIN will **permanently delete all your promises** from the server and local cache. This action is irreversible.
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-3 mt-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={resetConfirmChecked}
                  onChange={(e) => setResetConfirmChecked(e.target.checked)}
                  className="mt-1 rounded border-border bg-muted text-primary focus:ring-primary focus:ring-offset-background"
                />
                <span className="text-xs text-muted-foreground leading-snug">
                  Yes, I understand that my promises will be completely deleted and I want to reset my PIN.
                </span>
              </label>

              <div className="flex items-center gap-3 mt-4">
                <button
                  onClick={() => setShowForgotConfirm(false)}
                  disabled={loading}
                  className="flex-1 h-11 rounded-xl font-semibold text-xs border border-border hover:bg-muted text-foreground transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleForgotPINReset}
                  disabled={!resetConfirmChecked || loading}
                  className="flex-1 h-11 rounded-xl font-semibold text-xs bg-rose-500 hover:bg-rose-600 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-colors flex items-center justify-center gap-1.5"
                >
                  {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  Reset PIN
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col py-6 gap-6 items-center">
              {/* Message */}
              <div className="text-center">
                <p className="text-xs text-muted-foreground">
                  {mode === 'verify'
                    ? 'Enter your PIN to open Promises'
                    : step === 'verify-current'
                    ? 'Enter your current PIN to continue'
                    : step === 'input'
                    ? 'Set a 4 to 6 digit access PIN'
                    : 'Confirm your access PIN'}
                </p>
                {error && <p role="alert" className="text-xs text-rose-500 mt-2 font-medium">{error}</p>}
              </div>

              {/* Mapped Dots */}
              <div className="flex justify-center gap-3 py-2">
                {[0, 1, 2, 3, 4, 5].map((idx) => {
                  const hasChar = pin.length > idx;
                  return (
                    <div
                      key={idx}
                      className={`w-3.5 h-3.5 rounded-full border-2 transition-all duration-150 ${
                        hasChar
                          ? 'bg-primary border-primary scale-110 shadow-sm shadow-primary/45'
                          : 'border-muted-foreground/35 bg-transparent'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Custom Number Keypad */}
              <div className="grid grid-cols-3 gap-3.5 w-full max-w-[280px]">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                  <button
                    key={num}
                    onClick={() => handleKeyPress(num)}
                    disabled={loading}
                    className="w-16 h-16 rounded-full bg-muted/40 hover:bg-muted text-lg font-bold text-foreground border border-border/30 active:scale-95 transition-all flex items-center justify-center"
                  >
                    {num}
                  </button>
                ))}
                <button
                  onClick={handleClear}
                  className="w-16 h-16 rounded-full text-xs font-semibold text-muted-foreground hover:text-foreground active:scale-95 transition-all flex items-center justify-center"
                >
                  Clear
                </button>
                <button
                  onClick={() => handleKeyPress('0')}
                  className="w-16 h-16 rounded-full bg-muted/40 hover:bg-muted text-lg font-bold text-foreground border border-border/30 active:scale-95 transition-all flex items-center justify-center"
                >
                  0
                </button>
                <button
                  onClick={handleBackspace}
                  className="w-16 h-16 rounded-full text-xs font-semibold text-muted-foreground hover:text-foreground active:scale-95 transition-all flex items-center justify-center"
                >
                  Delete
                </button>
              </div>

              {/* Submit button for setup, change, and verify modes */}
              {(mode === 'verify' || mode === 'setup' || mode === 'change' || mode === 'remove') && (
                <button
                  onClick={handleSubmit}
                  disabled={loading || pin.length < 4}
                  className="w-full max-w-[280px] h-12 rounded-2xl bg-primary text-white font-bold text-[14px] shadow-lg shadow-primary/20 hover:shadow-primary/35 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-1.5"
                >
                  {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  {mode === 'verify' ? 'Unlock' : mode === 'remove' ? 'Remove PIN' : step === 'verify-current' || step === 'input' ? 'Next' : 'Save PIN'}
                </button>
              )}

              {/* Forgot PIN trigger in verify mode */}
              {mode === 'verify' && !viewOnly && attempts > 0 && (
                <button
                  onClick={() => setShowForgotConfirm(true)}
                  className="text-xs text-muted-foreground hover:text-rose-400 transition-colors underline"
                >
                  Forgot PIN?
                </button>
              )}
            </div>
          )}
  </>;

  if (viewOnly) return <Dialog.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose?.(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[220] bg-black/55 motion-safe:animate-in motion-safe:fade-in" />
      <Dialog.Content aria-describedby={undefined}
        onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus({ preventScroll: true }); }
        }}
        className="app-popup-surface fixed left-1/2 top-1/2 z-[221] max-h-[90dvh] w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl border border-border bg-card p-5 shadow-2xl outline-none motion-safe:animate-in motion-safe:fade-in">
        <Dialog.Title className="sr-only">Unlock Promises for Day Closure</Dialog.Title>
        {content}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 surface-tint">
        <div className="absolute inset-0" onClick={onClose} />
        <motion.div role="dialog" aria-modal="true" initial={{ opacity: 0, y: 100 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 100 }}
          className="app-popup-surface relative z-10 w-full sm:max-w-md bg-card border-t sm:border border-border rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden p-6">
          {content}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
