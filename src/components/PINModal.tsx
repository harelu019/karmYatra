import { useState, useEffect, useRef, useMemo } from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import { X, Lock, AlertTriangle, RefreshCw } from 'lucide-react';
import { doc, getDoc, setDoc } from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { hashPIN, verifyPIN } from '../utils/pinHash';
import { localCache } from '../lib/localCache';
import { resetPromisePIN } from '@/utils/resetPromisePIN';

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
  const currentUid = useRef(uid);
  currentUid.current = uid;
  const viewOnly = mode === 'verify' && Boolean(onVerifiedForView);
  const live = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const dialogContentRef = useRef<HTMLDivElement | null>(null);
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

  const docRef = useMemo(() => doc(db, 'users', uid, 'userSettings', 'security'), [uid]);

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
  }, [isOpen, uid, mode, docRef]);

  // Lockout timer count down only while the modal is visible.
  useEffect(() => {
    if (!isOpen || !lockedUntil) return;
    const updateRemaining = () => {
      const remaining = Math.ceil((lockedUntil.getTime() - Date.now()) / 1000);
      if (remaining <= 0) {
        setLockedUntil(null);
        setAttempts(0);
        setSecondsRemaining(0);
        // Reset attempts in database
        setDoc(docRef, { pinAttempts: 0, pinLockedUntil: null }, { merge: true }).catch(console.error);
        return false;
      }
      setSecondsRemaining(remaining);
      return true;
    };
    if (!updateRemaining()) return;
    const interval = setInterval(() => {
      if (!updateRemaining()) clearInterval(interval);
    }, 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- docRef is derived from uid/mode and stable for the open modal session.
  }, [isOpen, lockedUntil]);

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

  const handlersRef = useRef({ handleKeyPress, handleBackspace, handleSubmit });
  handlersRef.current = { handleKeyPress, handleBackspace, handleSubmit };

  // Listen to physical keyboard events
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (lockedUntil || showForgotConfirm || e.defaultPrevented) return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handlersRef.current.handleKeyPress(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handlersRef.current.handleBackspace();
      } else if (e.key === 'Enter') {
        const isSecondaryAction =
          e.target instanceof HTMLElement && Boolean(e.target.closest('[data-pin-secondary-action="true"]'));
        if (!isSecondaryAction) {
          e.preventDefault();
          handlersRef.current.handleSubmit();
        }
      } else if (e.key === 'Escape' && onClose && !viewOnly) {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, lockedUntil, showForgotConfirm, onClose, viewOnly]);

  // Triggers immediate submit only when input length hits the maximum of 6 digits in verify mode
  useEffect(() => {
    if (mode === 'verify' && pin.length === 6) {
      const t = setTimeout(() => {
        handlersRef.current.handleSubmit();
      }, 200);
      return () => clearTimeout(t);
    }
  }, [pin, mode]);

  const handleForgotPINReset = async () => {
    if (!resetConfirmChecked) return;
    setLoading(true);
    try {
      await resetPromisePIN(db, uid, () => live.current && currentUid.current === uid);
      // Clear only the reset data; other journal and workspace caches remain useful.
      localCache.set(uid, 'promises', []);
      const prefs = localCache.get<any>(uid, 'userPreferences') ?? {};
      prefs.hasPIN = false;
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
      setError(err instanceof Error ? err.message : 'The reset could not finish. Your PIN is kept; reconnect and retry.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const titleLabel =
    mode === 'verify'
      ? 'Unlock Promises'
      : mode === 'remove'
        ? 'Remove PIN'
        : step === 'verify-current'
          ? 'Verify current PIN'
          : step === 'input'
            ? 'Create PIN'
            : 'Confirm PIN';

  const content = <>
          {/* Header */}
          <Dialog.Header className="flex items-center justify-between border-b border-border/50 px-5 pb-4 pt-5 sm:px-6">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-primary" aria-hidden="true" />
              <Dialog.Title className="text-sm font-semibold text-foreground">
                {titleLabel}
              </Dialog.Title>
            </div>
            {onClose && (
              <button
                type="button"
                data-pin-secondary-action="true"
                aria-label="Close Promises PIN"
                onClick={onClose}
                className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </Dialog.Header>

          <Dialog.Body className="px-5 pb-5 sm:px-6 sm:pb-6">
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
                type="button"
                data-pin-secondary-action="true"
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
                  type="button"
                  data-pin-secondary-action="true"
                  onClick={() => setShowForgotConfirm(false)}
                  disabled={loading}
                  className="flex-1 h-11 rounded-xl font-semibold text-xs border border-border hover:bg-muted text-foreground transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-pin-secondary-action="true"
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
                      className={`w-3.5 h-3.5 rounded-full border-2 transition-[transform,background-color,border-color] duration-150 ${
                        hasChar
                          ? 'bg-primary border-primary scale-110 shadow-sm shadow-primary/45'
                          : 'border-muted-foreground/35 bg-transparent'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Custom Number Keypad */}
              <div className="grid grid-cols-3 gap-3.5 w-full max-w-[280px] justify-items-center">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handleKeyPress(num)}
                    disabled={loading}
                    className="w-16 h-16 rounded-full bg-muted/40 hover:bg-muted text-lg font-bold text-foreground border border-border/30 active:scale-95 transition-[transform,background-color] flex items-center justify-center"
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  data-pin-secondary-action="true"
                  onClick={handleClear}
                  className="w-16 h-16 rounded-full text-xs font-semibold text-muted-foreground hover:text-foreground active:scale-95 transition-[transform,color] flex items-center justify-center"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => handleKeyPress('0')}
                  className="w-16 h-16 rounded-full bg-muted/40 hover:bg-muted text-lg font-bold text-foreground border border-border/30 active:scale-95 transition-[transform,background-color] flex items-center justify-center"
                >
                  0
                </button>
                <button
                  type="button"
                  data-pin-secondary-action="true"
                  onClick={handleBackspace}
                  className="w-16 h-16 rounded-full text-xs font-semibold text-muted-foreground hover:text-foreground active:scale-95 transition-[transform,color] flex items-center justify-center"
                >
                  Delete
                </button>
              </div>

              {/* Submit button for setup, change, and verify modes */}
              {(mode === 'verify' || mode === 'setup' || mode === 'change' || mode === 'remove') && (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={loading || pin.length < 4}
                  className="w-full max-w-[280px] h-12 rounded-2xl bg-primary text-white font-bold text-[14px] shadow-lg shadow-primary/20 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity flex items-center justify-center gap-1.5"
                >
                  {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  {mode === 'verify' ? 'Unlock' : mode === 'remove' ? 'Remove PIN' : step === 'verify-current' || step === 'input' ? 'Next' : 'Save PIN'}
                </button>
              )}

              {/* Forgot PIN trigger in verify mode */}
              {mode === 'verify' && !viewOnly && attempts > 0 && (
                <button
                  type="button"
                  data-pin-secondary-action="true"
                  onClick={() => setShowForgotConfirm(true)}
                  className="text-xs text-muted-foreground hover:text-rose-400 transition-colors underline"
                >
                  Forgot PIN?
                </button>
              )}
            </div>
          )}
          </Dialog.Body>
  </>;

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose?.(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[220] bg-black/65 surface-tint motion-safe:animate-in motion-safe:fade-in" />
        <Dialog.Content
          popupLayout="standard"
          ref={dialogContentRef}
          tabIndex={-1}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            // Focus the dialog surface itself rather than the Close button so typing + Enter submits the PIN.
            event.preventDefault();
            dialogContentRef.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            if (opener.current?.isConnected) {
              event.preventDefault();
              opener.current.focus({ preventScroll: true });
            }
          }}
          className="app-popup-surface z-[221] max-w-md overflow-hidden rounded-3xl border border-border bg-card shadow-2xl motion-safe:animate-in motion-safe:fade-in"
        >
          {content}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
