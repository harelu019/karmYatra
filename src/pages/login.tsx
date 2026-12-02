import { surfaceMotion } from '@/lib/uiMotion';
import { BrandIcon } from "@/components/BrandIcon";
import * as React from 'react';
import { motion } from 'framer-motion';
import {
  Activity, ArrowRight, BookOpen, CalendarDays, Check, CheckCircle2, ChevronRight,
  Eye, EyeOff, Flame, LockKeyhole, Mail, ShieldCheck, Sparkles, Timer, WifiOff, X,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { useAuth } from '@/context/AuthContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

type AuthMode = 'signin' | 'signup' | 'forgot';

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  );
}

function Spinner({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current/25 border-t-current ${className}`} />;
}

function translateFirebaseError(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  if (code.includes('user-not-found') || code.includes('wrong-password') || code.includes('invalid-credential')) return 'Incorrect email or password. Please check your credentials.';
  if (code.includes('email-already-in-use')) return 'An account with this email address already exists. Please sign in.';
  if (code.includes('weak-password')) return 'Password must be at least 6 characters long.';
  if (code.includes('invalid-email')) return 'Please enter a valid email address.';
  if (code.includes('admin-restricted-operation') || code.includes('operation-not-allowed')) return 'This sign-in method is currently unavailable. Try guest mode or Google sign-in.';
  if (code.includes('popup-closed-by-user')) return 'Google sign-in popup was closed.';
  return error instanceof Error && error.message ? error.message : 'Authentication failed. Please try again.';
}

const FEATURES = [
  { title: 'Focus', text: 'Timed focus sessions with gentle breaks, so attention stays on one thing.', icon: Timer, tone: 'text-amber-300 bg-amber-300/10' },
  { title: 'Day', text: 'Set three intentions each morning and watch the day take shape.', icon: CalendarDays, tone: 'text-violet-300 bg-violet-300/10' },
  { title: 'Reflection', text: 'A short nightly journal that turns busy days into things you learn from.', icon: BookOpen, tone: 'text-emerald-300 bg-emerald-300/10' },
  { title: 'Access controlled', text: 'A PIN can gate Promises inside the app. It does not encrypt synced or cached content.', icon: ShieldCheck, tone: 'text-sky-300 bg-sky-300/10' },
];

export default function Login() {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, sendPasswordReset, signInAsGuest, openDeviceWorkspace, authError } = useAuth();
  const { isOnline } = useOnlineStatus();
  const [authModalOpen, setAuthModalOpen] = React.useState(false);
  const [mode, setMode] = React.useState<AuthMode>('signin');
  const [displayName, setDisplayName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [loading, setLoading] = React.useState<'google' | 'email' | 'guest' | 'reset' | 'device' | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [resetSent, setResetSent] = React.useState(false);
  const modalRef = React.useRef<HTMLDivElement>(null);

  const openAuth = (nextMode: AuthMode = 'signin') => {
    setMode(nextMode);
    setFormError(null);
    setResetSent(false);
    setAuthModalOpen(true);
  };

  React.useEffect(() => {
    if (!authModalOpen) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    const focusFrame = window.requestAnimationFrame(() => {
      const firstField = modalRef.current?.querySelector<HTMLElement>('input:not([disabled]), button:not([disabled])');
      firstField?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAuthModalOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !modalRef.current) return;
      const focusable = Array.from(modalRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )).filter((element) => element.offsetParent !== null);
      if (focusable.length < 2) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [authModalOpen]);

  const handleGoogleAuth = async () => {
    setFormError(null);
    setLoading('google');
    try {
      await signInWithGoogle();
    } catch (error) {
      const message = translateFirebaseError(error);
      if (!(error as { code?: string })?.code?.includes('popup-closed-by-user')) {
        setFormError(message);
        toast.error(message);
      }
    } finally {
      setLoading(null);
    }
  };

  const handleDeviceWorkspace = async () => {
    setLoading('device');
    try { await openDeviceWorkspace(); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Device storage is unavailable'); }
    finally { setLoading(null); }
  };

  const handleGuestAuth = async () => {
    setFormError(null);
    setLoading('guest');
    try {
      await signInAsGuest();
      toast.success('Welcome! You are browsing in Guest Mode.');
    } catch (error) {
      const message = translateFirebaseError(error);
      setFormError(message);
      toast.error(`Could not start guest session: ${message}`);
    } finally {
      setLoading(null);
    }
  };

  const handleEmailFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (mode !== 'forgot' && !password) {
      setFormError('Please enter your password.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setFormError('Password should be at least 6 characters.');
      return;
    }

    setLoading(mode === 'forgot' ? 'reset' : 'email');
    try {
      if (mode === 'signin') {
        await signInWithEmail(cleanEmail, password);
        toast.success('Welcome back to karmyatra.!');
      } else if (mode === 'signup') {
        await signUpWithEmail(cleanEmail, password, displayName.trim() || undefined);
        toast.success('Account created successfully!');
      } else {
        await sendPasswordReset(cleanEmail);
        setResetSent(true);
        toast.success('Password reset email sent! Check your inbox.');
      }
    } catch (error) {
      const message = translateFirebaseError(error);
      setFormError(message);
      toast.error(message);
    } finally {
      setLoading(null);
    }
  };

  const authBusy = loading !== null;
  const networkAuthDisabled = authBusy || !isOnline;

  return (
    <main className="lumina-public relative min-h-screen overflow-hidden bg-background text-foreground">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-48 -top-64 h-[650px] w-[650px] rounded-full bg-primary/20 ambient-tint" />
        <div className="absolute -right-48 top-0 h-[620px] w-[620px] rounded-full bg-amber-400/10 ambient-tint" />
        <div className="absolute bottom-[-360px] left-[35%] h-[560px] w-[560px] rounded-full bg-violet-500/10 ambient-tint" />
      </div>

      <header className="sticky top-0 z-20 border-b border-border/70 bg-background/75 surface-tint">
        <div className="mx-auto flex h-[76px] max-w-[1200px] items-center justify-between gap-8 px-5 sm:px-8">
          <a href="#top" className="flex shrink-0 items-center gap-3 whitespace-nowrap" aria-label="karmyatra. home">
            <span className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/20"><BrandIcon className="h-5 w-5" /></span>
            <span className="bg-gradient-to-br from-amber-200 via-orange-300 to-rose-400 bg-clip-text font-serif text-[26px] font-black tracking-[0.015em] leading-none text-transparent dark:from-amber-100 dark:via-orange-300 dark:to-rose-400">karmyatra.</span>
          </a>
          <nav aria-label="Main navigation" className="flex items-center gap-4 sm:gap-7">
            <a href="#features" className="hidden whitespace-nowrap text-sm text-muted-foreground transition hover:text-foreground hover:underline hover:underline-offset-4 sm:inline">Features</a>
            <a href="#flow" className="hidden whitespace-nowrap text-sm text-muted-foreground transition hover:text-foreground hover:underline hover:underline-offset-4 md:inline">How it works</a>
            <a href="#privacy" className="hidden whitespace-nowrap text-sm text-muted-foreground transition hover:text-foreground hover:underline hover:underline-offset-4 md:inline">Privacy</a>
            <button type="button" onClick={() => openAuth('signin')} className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl border border-border px-5 text-sm font-semibold transition hover:border-primary/50 hover:bg-primary/10">Sign in</button>
          </nav>
        </div>
      </header>

      <div className="relative z-10">
        <section id="top" className="mx-auto grid min-h-[620px] max-w-[1200px] items-center gap-4 px-5 py-14 sm:px-8 lg:grid-cols-[1.1fr_.9fr] lg:py-10">
          <div className="relative z-10 py-4">
            <p className="mb-5 font-mono text-[10px] uppercase tracking-[.18em] text-accent sm:text-[11px]">Intention · Focus · Daily reflection</p>
            <h1 className="max-w-[680px] font-serif text-[clamp(40px,6vw,68px)] font-medium leading-[1.08] tracking-[-.02em]">
              Plan with intention.<br />Focus without noise.<br /><span className="text-primary">Reflect before you sleep.</span>
            </h1>
            <p className="mt-6 max-w-[540px] text-base leading-relaxed text-muted-foreground sm:text-[17px]">karmyatra. is a calm, private space for your day: set what matters, work in focused sessions, and close the evening with a short reflection.</p>
            <p className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-muted-foreground">
              <span>Zero tracking</span>
              <span aria-hidden="true">·</span>
              <span>Offline first</span>
              <span aria-hidden="true">·</span>
              <span>Promises PIN access</span>
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" onClick={() => openAuth('signup')} disabled={!isOnline} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-6 font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">Get started <ArrowRight className="h-4 w-4" /></button>
              <button type="button" onClick={() => void handleGuestAuth()} disabled={networkAuthDisabled} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-amber-300/30 bg-amber-300/10 px-5 font-semibold text-amber-200 transition hover:bg-amber-300/15 disabled:cursor-not-allowed disabled:opacity-50"><Sparkles className="h-4 w-4" />{loading === 'guest' ? 'Opening demo…' : 'Try demo as guest'}</button>
              <button type="button" onClick={() => void handleDeviceWorkspace()} disabled={authBusy} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border px-5 font-semibold transition disabled:opacity-50 ${!isOnline ? 'border-primary/50 bg-primary/15 text-foreground shadow-md shadow-primary/15 hover:bg-primary/20' : 'border-border bg-card/60 text-foreground hover:bg-muted'}`}>{loading === 'device' ? 'Opening workspace…' : 'Use on this device · offline'}</button>
            </div>
            {!isOnline && <div role="status" className="mt-4 flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-xs leading-relaxed text-amber-100"><WifiOff className="h-4 w-4 shrink-0 text-amber-300" /><span>You’re offline. Sign-in and guest demo require an internet connection, or launch karmyatra. directly on this device above.</span></div>}
            {authError && <div role="alert" className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-xs leading-relaxed text-amber-100">Your previous sign-in session could not be restored. Sign in again or use the on-device workspace.</div>}
            <p className="mt-4 text-sm text-muted-foreground">Already have an account? <button type="button" onClick={() => openAuth('signin')} className="text-accent underline decoration-accent/50 underline-offset-4 hover:text-primary">Sign in</button></p>
          </div>

          <div aria-label="A preview of karmyatra. focus and daily planning tools" className="relative mx-auto h-[510px] w-full max-w-[440px] sm:h-[540px]">
            <div aria-hidden="true" className="absolute left-1/2 top-1/2 h-[410px] w-[410px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/15 ambient-tint" />
            <div className="absolute left-0 top-2 flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm tabular-nums shadow-2xl shadow-black/30"><Flame className="h-4 w-4 text-amber-300" />12 day streak</div>
            <div className="absolute right-0 top-12 flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm shadow-2xl shadow-black/30"><LockKeyhole className="h-4 w-4 text-accent" />PIN locked</div>
            <div className="absolute left-7 top-[112px] w-[280px] rounded-3xl border border-border bg-card p-5 shadow-2xl shadow-black/40 sm:left-9">
              <p className="mb-3 font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Deep focus</p>
              <div className="flex items-center gap-4">
                <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-full border-[7px] border-border">
                  <span className="absolute inset-[-7px] rounded-full border-[7px] border-primary border-b-transparent border-l-transparent" style={{ transform: 'rotate(-42deg)' }} />
                  <span className="font-mono text-lg tabular-nums">32:14</span>
                </div>
                <div className="text-sm text-muted-foreground">Session<br /><span className="font-semibold tabular-nums text-foreground">2 of 4</span></div>
              </div>
            </div>
            <div className="absolute left-0 top-[306px] w-[190px] rounded-2xl border border-border bg-card p-4 shadow-2xl shadow-black/30">
              <p className="mb-3 font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Intentions</p>
              <div className="mb-2 flex gap-1.5"><span className="h-1.5 flex-1 rounded-full bg-primary" /><span className="h-1.5 flex-1 rounded-full bg-primary" /><span className="h-1.5 flex-1 rounded-full bg-border" /></div><span className="text-sm font-semibold tabular-nums">2 of 3</span><span className="ml-1 text-sm text-muted-foreground">done</span>
            </div>
            <div className="absolute bottom-8 right-0 w-[250px] rounded-2xl border border-border bg-card p-4 shadow-2xl shadow-black/30">
              <p className="mb-2 font-mono text-[10px] uppercase tracking-[.15em] text-accent">Tonight’s reflection</p>
              <p className="font-serif text-base leading-relaxed text-foreground/90">Finished the hard part. Tomorrow I review with fresh eyes.</p>
            </div>
            <div className="absolute bottom-0 left-0 flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm shadow-2xl shadow-black/30"><CheckCircle2 className="h-4 w-4 text-emerald-300" />Synced locally</div>
          </div>
        </section>

        <section id="features" className="mx-auto max-w-[1200px] px-5 pb-20 pt-12 sm:px-8">
          <p className="mb-3 font-mono text-[10px] uppercase tracking-[.18em] text-accent">Four habits, one calm app</p>
          <h2 className="mb-9 max-w-[680px] font-serif text-3xl font-medium leading-tight sm:text-4xl">Everything a good day needs, nothing it doesn’t.</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {FEATURES.map(({ title, text, icon: Icon, tone }) => <article key={title} className="rounded-2xl border border-border app-panel-fill p-5 transition hover:-translate-y-0.5 hover:border-primary/30">
              <div className={`mb-5 flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></div>
              <h3 className="mb-2 text-lg font-semibold">{title}</h3><p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
            </article>)}
          </div>
        </section>

        <section id="flow" className="border-y border-border bg-background/45">
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 sm:py-20">
            <p className="mb-3 font-mono text-[10px] tracking-[.18em] text-accent">A day in karmyatra.</p>
            <h2 className="mb-9 max-w-[680px] font-serif text-3xl font-medium leading-tight sm:text-4xl">Three minutes to start. Ten to close.</h2>
            <div className="grid gap-3 md:grid-cols-3">
              {[
                ['01', 'Set your intention', 'Pick what matters today. karmyatra. keeps the list short on purpose.'],
                ['02', 'Work in focus blocks', 'Start a session, silence the rest, and let progress add up quietly.'],
                ['03', 'Reflect and rest', 'Write what worked, what didn’t, and what tomorrow needs.'],
              ].map(([number, title, description]) => <article key={number} className="rounded-2xl border border-border app-panel-fill p-6">
                <p className="mb-4 font-serif text-4xl text-primary">{number}</p><h3 className="mb-2 font-semibold">{title}</h3><p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
              </article>)}
            </div>
          </div>
        </section>

        <section id="privacy" className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 sm:py-20">
          <div className="grid gap-8 rounded-3xl border border-border bg-card p-6 sm:p-9 lg:grid-cols-[1.1fr_1fr_1fr_1fr] lg:items-center">
            <div><p className="mb-3 font-mono text-[10px] uppercase tracking-[.16em] text-emerald-200">Private & local-first</p><h2 className="font-serif text-3xl font-medium leading-tight">Your mind space is not our data.</h2></div>
            <div><h3 className="mb-1 font-semibold">Instant, on-device</h3><p className="text-sm leading-relaxed text-muted-foreground">Everything is cached locally, so karmyatra. opens fast and works offline.</p></div>
            <div><h3 className="mb-1 font-semibold">Cloud sync</h3><p className="text-sm leading-relaxed text-muted-foreground">Sign in to sync across your devices. No tracking, no ads.</p></div>
            <div><h3 className="mb-1 font-semibold">Promises access PIN</h3><p className="text-sm leading-relaxed text-muted-foreground">The PIN adds an in-app access prompt for Promises. It does not encrypt synced or locally cached content.</p></div>
          </div>
        </section>

        <section className="px-5 pb-14 pt-2 text-center sm:px-8">
          <h2 className="font-serif text-3xl font-medium sm:text-4xl">Ready for a calmer day?</h2>
          <p className="mx-auto mt-3 max-w-lg text-sm text-muted-foreground">Explore instantly with the guest demo, or sign in to keep your data in sync.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => openAuth('signin')} disabled={!isOnline} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-7 font-semibold text-primary-foreground hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">Sign in <ArrowRight className="h-4 w-4" /></button>
            <button type="button" onClick={() => void handleGuestAuth()} disabled={networkAuthDisabled} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-amber-300/30 bg-amber-300/10 px-7 font-semibold text-amber-200 hover:bg-amber-300/15 disabled:cursor-not-allowed disabled:opacity-50">Try the demo</button>
          </div>
        </section>
        <footer className="mx-auto flex max-w-[1200px] flex-wrap justify-between gap-3 border-t border-border px-5 py-7 text-xs text-muted-foreground sm:px-8">
          <span className="font-mono tracking-[.15em]">karmyatra.</span><span>© karmyatra. · Built for focus.</span>
        </footer>
      </div>

      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/65 px-3 py-5 surface-tint sm:px-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setAuthModalOpen(false); }}>
          <div className="pointer-events-none absolute inset-0 hidden overflow-hidden opacity-25 md:block" aria-hidden="true">
            <div className="mx-auto max-w-[1200px] px-20 pt-8"><div className="flex items-center gap-3"><span className="h-10 w-10 rounded-xl bg-primary" /><span className="font-serif text-2xl">karmyatra.</span></div><p className="mt-24 max-w-xl font-serif text-6xl leading-tight">Plan with intention.<br />Focus without noise.</p></div>
          </div>
          <motion.section
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-dialog-title"
            {...surfaceMotion()}
            className="relative z-10 my-auto w-full max-w-[440px] rounded-3xl border border-border bg-card p-5 shadow-2xl shadow-black/60 sm:p-8"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button type="button" onClick={() => setAuthModalOpen(false)} aria-label="Close sign-in" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground"><X className="h-4 w-4" /></button>
            <h2 id="auth-dialog-title" className="pr-10 font-serif text-2xl font-medium sm:text-[28px]">{mode === 'forgot' ? 'Reset password' : mode === 'signup' ? 'Create your account' : 'Welcome back'}</h2>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">{mode === 'forgot' ? 'We’ll send a recovery link to your email.' : mode === 'signup' ? 'Start building a calmer, more focused day.' : 'Sign in to pick up where you left off.'}</p>

            {mode !== 'forgot' ? <div className="mb-4 flex gap-1 rounded-xl bg-background p-1" role="tablist" aria-label="Account access">
              {(['signin', 'signup'] as const).map((tab) => <button key={tab} type="button" role="tab" aria-selected={mode === tab} onClick={() => { setMode(tab); setFormError(null); setResetSent(false); }} className={`min-h-10 flex-1 rounded-lg px-3 text-xs font-semibold transition ${mode === tab ? 'bg-muted text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{tab === 'signin' ? 'Sign in' : 'Create account'}</button>)}
            </div> : <button type="button" onClick={() => { setMode('signin'); setFormError(null); setResetSent(false); }} className="mb-4 text-xs font-semibold text-primary hover:underline">← Back to sign in</button>}

            {!isOnline && <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-xs leading-relaxed text-amber-100"><WifiOff className="h-4 w-4 shrink-0 text-amber-300" /><span>Offline — connect to the internet to sign in, or close this window to use the on-device workspace.</span></div>}
            {formError && <div role="alert" className="mb-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs leading-relaxed text-destructive">{formError}</div>}
            {mode === 'forgot' && resetSent && <div role="status" className="mb-4 rounded-xl border border-emerald-300/20 bg-emerald-300/10 p-3 text-xs text-emerald-200">Password reset email sent. Check your inbox for the next steps.</div>}

            {mode !== 'forgot' && <div className="mb-4 flex flex-col gap-2.5">
              <button type="button" onClick={() => void handleGoogleAuth()} disabled={networkAuthDisabled} className="inline-flex min-h-11 w-full items-center justify-center gap-3 rounded-xl bg-white px-4 text-sm font-semibold text-[#1a1a2b] transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-55">
                {loading === 'google' ? <Spinner /> : <GoogleIcon className="h-[18px] w-[18px]" />}{loading === 'google' ? 'Connecting to Google…' : 'Continue with Google'}
              </button>
              <button type="button" onClick={() => void handleGuestAuth()} disabled={networkAuthDisabled} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 text-sm font-semibold text-amber-200 transition hover:bg-amber-300/15 disabled:cursor-not-allowed disabled:opacity-55">
                <span className="inline-flex items-center gap-2">{loading === 'guest' ? <Spinner /> : <Sparkles className="h-4 w-4" />}{loading === 'guest' ? 'Opening guest demo…' : 'Try the demo as guest'}</span><span className="rounded-md bg-amber-300/15 px-2 py-1 font-mono text-[9px] uppercase tracking-wider">Instant access</span>
              </button>
              <div className="flex items-center gap-3 py-1 text-muted-foreground"><span className="h-px flex-1 bg-border" /><span className="font-mono text-[9px] uppercase tracking-[.15em]">or with email</span><span className="h-px flex-1 bg-border" /></div>
            </div>}

            <form onSubmit={handleEmailFormSubmit} className="space-y-3.5">
              {mode === 'signup' && <div><label htmlFor="auth-name" className="mb-1.5 block text-xs font-medium">Name <span className="text-muted-foreground">(optional)</span></label><input id="auth-name" type="text" autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Your name" disabled={networkAuthDisabled} className="h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm outline-none transition placeholder:text-muted-foreground/60 focus:border-primary focus:ring-2 focus:ring-primary/25 disabled:opacity-60" /></div>}
              <div><label htmlFor="auth-email" className="mb-1.5 block text-xs font-medium">Email address</label><span className="relative block"><Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" disabled={networkAuthDisabled} className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-3.5 text-sm outline-none transition placeholder:text-muted-foreground/60 focus:border-primary focus:ring-2 focus:ring-primary/25 disabled:opacity-60" /></span></div>
              {mode !== 'forgot' && <div><div className="mb-1.5 flex items-center justify-between"><label htmlFor="auth-password" className="text-xs font-medium">Password</label>{mode === 'signin' && <button type="button" onClick={() => { setMode('forgot'); setFormError(null); setResetSent(false); }} className="text-xs text-accent hover:underline">Forgot password?</button>}</div><span className="relative block"><LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input id="auth-password" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" disabled={networkAuthDisabled} className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-12 text-sm outline-none transition placeholder:text-muted-foreground/60 focus:border-primary focus:ring-2 focus:ring-primary/25 disabled:opacity-60" /><button type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></span>{mode === 'signup' && <span className="mt-1 block text-[10px] text-muted-foreground">Use at least 6 characters.</span>}</div>}
              <button type="submit" disabled={networkAuthDisabled} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-md shadow-primary/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55">
                {loading === 'email' || loading === 'reset' ? <><Spinner />{loading === 'reset' ? 'Sending recovery link…' : 'Please wait…'}</> : <>{mode === 'forgot' ? 'Send reset link' : mode === 'signup' ? 'Create account' : 'Sign in'} <ArrowRight className="h-4 w-4" /></>}
              </button>
            </form>
            <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[10px] leading-relaxed text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-200" />Your journal stays yours. Your privacy matters.</p>
          </motion.section>
        </div>
      )}
    </main>
  );
}
