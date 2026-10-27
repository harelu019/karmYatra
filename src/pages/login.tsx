import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";
import {
  Sparkles,
  Timer,
  Calendar,
  Lock,
  Mail,
  KeyRound,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  Headphones,
  BookOpen,
  Zap,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
    </svg>
  );
}

function SpinnerIcon({ className }: { className?: string }) {
  return (
    <svg className={className} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}

// Feature highlights for the interactive visual section
const HIGHLIGHTS = [
  {
    id: "focus",
    title: "Focus Ecosystem",
    tagline: "Distraction-Free Deep Work",
    description: "Pomodoro & Ultradian timers linked to your tasks, complete with 6 ambient soundscapes & session analytics.",
    icon: Timer,
    badge: "25m & 90m Modes",
    color: "from-amber-500/20 via-orange-500/10 to-transparent",
    iconBg: "bg-amber-500/15 text-amber-500 border-amber-500/20",
    pills: ["Task-Linked Sessions", "Brown & Rain Audio", "Live Session Persistence"],
  },
  {
    id: "planner",
    title: "Day Planner & Habits",
    tagline: "Intentional Daily Execution",
    description: "Time-block your morning, afternoon, and evening with segment habits, task priorities, and real-time progress.",
    icon: Calendar,
    badge: "Time-Blocked Timeline",
    color: "from-blue-500/20 via-indigo-500/10 to-transparent",
    iconBg: "bg-blue-500/15 text-blue-500 border-blue-500/20",
    pills: ["Segment Habit Rings", "Drag-Free Task Stacks", "Daily Focus Score"],
  },
  {
    id: "reflections",
    title: "Reflection & Analytics",
    tagline: "Mindful Progress Tracking",
    description: "Journal morning intentions, complete evening reviews, unlock accomplishment badges, and track long-term focus stats.",
    icon: BookOpen,
    badge: "Daily Badges & Streaks",
    color: "from-emerald-500/20 via-teal-500/10 to-transparent",
    iconBg: "bg-emerald-500/15 text-emerald-500 border-emerald-500/20",
    pills: ["Evening Flashbacks", "Streak Badges", "Custom AI Prompt Insights"],
  },
  {
    id: "privacy",
    title: "Private & Local-First",
    tagline: "Your Personal Mind Space",
    description: "Instant sub-millisecond local caching with cloud sync. Protect your journal with app-wide PIN security.",
    icon: ShieldCheck,
    badge: "PIN Lock & Cloud Sync",
    color: "from-violet-500/20 via-purple-500/10 to-transparent",
    iconBg: "bg-violet-500/15 text-violet-500 border-violet-500/20",
    pills: ["Zero Tracking", "Offline First", "PIN Lock Mode"],
  },
];

function translateFirebaseError(err: unknown): string {
  if (!(err instanceof Error)) return "Authentication failed. Please try again.";
  const msg = err.message;
  if (msg.includes("auth/user-not-found") || msg.includes("auth/wrong-password") || msg.includes("auth/invalid-credential")) {
    return "Incorrect email or password. Please check your credentials.";
  }
  if (msg.includes("auth/email-already-in-use")) {
    return "An account with this email address already exists. Please sign in.";
  }
  if (msg.includes("auth/weak-password")) {
    return "Password must be at least 6 characters long.";
  }
  if (msg.includes("auth/invalid-email")) {
    return "Please enter a valid email address.";
  }
  if (msg.includes("auth/admin-restricted-operation") || msg.includes("auth/operation-not-allowed")) {
    return "This auth method is currently unavailable. Try guest mode or Google sign-in.";
  }
  if (msg.includes("popup-closed-by-user")) {
    return "Google sign-in popup was closed.";
  }
  return msg || "Authentication error. Please try again.";
}

export default function Login() {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signInAsGuest,
  } = useAuth();

  // Auth modes: "signin" | "signup" | "forgot"
  const [mode, setMode] = React.useState<"signin" | "signup" | "forgot">("signin");
  const [activeHighlight, setActiveHighlight] = React.useState(0);

  // Form states
  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  
  // Loadings & Errors
  const [loadingGoogle, setLoadingGoogle] = React.useState(false);
  const [loadingEmail, setLoadingEmail] = React.useState(false);
  const [loadingGuest, setLoadingGuest] = React.useState(false);
  const [loadingReset, setLoadingReset] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [resetSent, setResetSent] = React.useState(false);

  // Auto-rotate highlights every 5s
  React.useEffect(() => {
    const timer = setInterval(() => {
      setActiveHighlight((prev) => (prev + 1) % HIGHLIGHTS.length);
    }, 5500);
    return () => clearInterval(timer);
  }, []);

  const handleGoogleAuth = async () => {
    setFormError(null);
    try {
      setLoadingGoogle(true);
      await signInWithGoogle();
    } catch (err) {
      const msg = translateFirebaseError(err);
      if (!(err as { code?: string })?.code?.includes("popup-closed-by-user")) {
        setFormError(msg);
        toast.error(msg);
      }
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleGuestAuth = async () => {
    setFormError(null);
    try {
      setLoadingGuest(true);
      await signInAsGuest();
      toast.success("Welcome! You are browsing in Guest Mode.");
    } catch (err) {
      console.warn("Guest login failed:", err);
      const msg = translateFirebaseError(err);
      setFormError(msg);
      toast.error("Could not start guest session: " + msg);
    } finally {
      setLoadingGuest(false);
    }
  };

  const handleEmailFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!email.trim() || !email.includes("@")) {
      setFormError("Please enter a valid email address.");
      return;
    }

    if (mode !== "forgot" && !password) {
      setFormError("Please enter your password.");
      return;
    }

    try {
      if (mode === "signin") {
        setLoadingEmail(true);
        await signInWithEmail(email.trim(), password);
        toast.success("Welcome back to Lumina!");
      } else if (mode === "signup") {
        if (password.length < 6) {
          setFormError("Password should be at least 6 characters.");
          return;
        }
        setLoadingEmail(true);
        await signUpWithEmail(email.trim(), password, displayName.trim() || undefined);
        toast.success("Account created successfully!");
      } else if (mode === "forgot") {
        setLoadingReset(true);
        await sendPasswordReset(email.trim());
        setResetSent(true);
        toast.success("Password reset email sent! Check your inbox.");
      }
    } catch (err) {
      const msg = translateFirebaseError(err);
      setFormError(msg);
    } finally {
      setLoadingEmail(false);
      setLoadingReset(false);
    }
  };

  const currentHighlight = HIGHLIGHTS[activeHighlight];
  const IconComponent = currentHighlight.icon;

  return (
    <div className="min-h-screen w-full flex flex-col justify-center items-center bg-background px-4 py-8 relative overflow-hidden select-none">
      
      {/* Background ambient lighting */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[650px] h-[650px] rounded-full bg-primary/10 blur-[140px] transition-all duration-1000" />
        <div className="absolute bottom-0 right-0 w-[450px] h-[450px] rounded-full bg-amber-500/8 blur-[120px]" />
        <div className="absolute top-1/3 -left-20 w-[380px] h-[380px] rounded-full bg-violet-500/8 blur-[110px]" />
      </div>

      <div className="relative w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center z-10">
        
        {/* Left Column: Interactive Feature Showcase */}
        <motion.div
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-7 flex flex-col gap-6"
        >
          {/* Brand Logo & Header */}
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center shadow-lg shadow-primary/30 ring-1 ring-primary-foreground/20">
              <svg width="24" height="24" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M11 1.5 L12.8 8 L19.5 6.5 L14.8 11.2 L17.8 18 L11.5 14.8 L8 20 L7.7 13 L1 12.8 L6.2 8.8 L3.8 2.5 L9.8 6.2 Z" fill="white" fillOpacity="0.95"/>
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-3xl font-bold tracking-tight text-foreground font-serif">
                  Lumina
                </h1>
                <span className="text-[10px] uppercase font-mono tracking-widest px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-semibold">
                  v2.0 Focus
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Intention • Focus Ecosystem • Daily Reflection
              </p>
            </div>
          </div>

          {/* Feature Showcase Glass Card */}
          <div className="relative rounded-3xl border border-border/80 bg-card/60 backdrop-blur-xl p-6 lg:p-8 shadow-xl overflow-hidden flex flex-col justify-between min-h-[340px]">
            {/* Ambient inner gradient */}
            <div className={`absolute inset-0 bg-gradient-to-br ${currentHighlight.color} transition-all duration-700 pointer-events-none`} />

            <div>
              {/* Badge & Switcher navigation dots */}
              <div className="flex items-center justify-between mb-4 relative z-10">
                <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full border ${currentHighlight.iconBg}`}>
                  <IconComponent className="w-3.5 h-3.5" />
                  {currentHighlight.badge}
                </span>

                <div className="flex items-center gap-1.5">
                  {HIGHLIGHTS.map((h, idx) => (
                    <button
                      key={h.id}
                      onClick={() => setActiveHighlight(idx)}
                      className={`h-2 rounded-full transition-all duration-300 ${
                        activeHighlight === idx
                          ? "w-6 bg-primary"
                          : "w-2 bg-muted-foreground/30 hover:bg-muted-foreground/50"
                      }`}
                      aria-label={`Highlight ${h.title}`}
                    />
                  ))}
                </div>
              </div>

              {/* Animated Text Content */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentHighlight.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.3 }}
                  className="space-y-3 relative z-10"
                >
                  <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                    {currentHighlight.tagline}
                  </p>
                  <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
                    {currentHighlight.title}
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed max-w-xl">
                    {currentHighlight.description}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Feature Pills */}
            <div className="mt-6 pt-6 border-t border-border/40 relative z-10">
              <div className="flex flex-wrap gap-2">
                {currentHighlight.pills.map((pill, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-xl bg-muted/60 text-foreground border border-border/50 font-medium"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    {pill}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Quick Pillar selector tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {HIGHLIGHTS.map((h, idx) => {
              const Icon = h.icon;
              const isSelected = activeHighlight === idx;
              return (
                <button
                  key={h.id}
                  onClick={() => setActiveHighlight(idx)}
                  className={`flex flex-col items-start gap-1.5 p-3 rounded-2xl border text-left transition-all duration-200 ${
                    isSelected
                      ? "bg-card border-primary/40 shadow-md ring-1 ring-primary/20"
                      : "bg-card/40 border-border/50 hover:bg-card/70 hover:border-border"
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isSelected ? "text-primary" : "text-muted-foreground"}`} />
                  <span className={`text-xs font-semibold ${isSelected ? "text-foreground" : "text-muted-foreground"}`}>
                    {h.title.split(" ")[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </motion.div>

        {/* Right Column: Authentication Card */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-5 w-full"
        >
          <div className="rounded-3xl border border-border/80 bg-card/90 backdrop-blur-xl p-6 sm:p-7 shadow-2xl shadow-black/10 dark:shadow-black/40 flex flex-col gap-5">
            
            {/* Header Mode Switcher (Sign In vs Create Account) */}
            {mode !== "forgot" ? (
              <div className="flex items-center p-1 rounded-2xl bg-muted/70 border border-border/50">
                <button
                  onClick={() => { setMode("signin"); setFormError(null); }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all duration-200 ${
                    mode === "signin"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Sign In
                </button>
                <button
                  onClick={() => { setMode("signup"); setFormError(null); }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all duration-200 ${
                    mode === "signup"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Create Account
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between pb-1 border-b border-border/50">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Reset Password</h3>
                  <p className="text-xs text-muted-foreground">We'll send you a password recovery link</p>
                </div>
                <button
                  onClick={() => { setMode("signin"); setFormError(null); setResetSent(false); }}
                  className="text-xs text-primary hover:underline font-medium"
                >
                  Back to Sign In
                </button>
              </div>
            )}

            {/* Error Banner */}
            {formError && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="flex items-start gap-2.5 p-3 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive text-xs leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{formError}</span>
              </motion.div>
            )}

            {/* Password Reset Confirmation Banner */}
            {mode === "forgot" && resetSent && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex flex-col gap-1"
              >
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <CheckCircle2 className="w-4 h-4" /> Reset Email Sent!
                </div>
                <p className="text-muted-foreground">
                  Check your inbox for instructions to set a new password.
                </p>
              </motion.div>
            )}

            {/* Google & Guest Quick Sign-in (only shown in signin / signup) */}
            {mode !== "forgot" && (
              <div className="flex flex-col gap-2.5">
                {/* Google Sign In Button */}
                <button
                  type="button"
                  onClick={handleGoogleAuth}
                  disabled={loadingGoogle || loadingGuest || loadingEmail}
                  className="w-full h-11 flex items-center justify-center gap-3 rounded-2xl
                             border border-border/80 bg-background hover:bg-muted/80
                             text-xs font-semibold text-foreground
                             transition-all duration-200 active:scale-[0.98]
                             disabled:opacity-50 disabled:cursor-not-allowed
                             shadow-sm hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  {loadingGoogle ? (
                    <SpinnerIcon className="w-4 h-4 animate-spin text-muted-foreground" />
                  ) : (
                    <GoogleIcon className="w-4 h-4 flex-shrink-0" />
                  )}
                  <span>{loadingGoogle ? "Connecting to Google…" : "Continue with Google"}</span>
                </button>

                {/* Guest / Demo Mode Button */}
                <button
                  type="button"
                  onClick={handleGuestAuth}
                  disabled={loadingGoogle || loadingGuest || loadingEmail}
                  className="w-full h-11 flex items-center justify-between px-4 rounded-2xl
                             border border-amber-500/30 bg-amber-500/5 hover:bg-amber-500/10
                             text-xs font-semibold text-amber-700 dark:text-amber-400
                             transition-all duration-200 active:scale-[0.98]
                             disabled:opacity-50 disabled:cursor-not-allowed
                             focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40"
                >
                  <div className="flex items-center gap-2">
                    {loadingGuest ? (
                      <SpinnerIcon className="w-4 h-4 animate-spin text-amber-500" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-amber-500" />
                    )}
                    <span>{loadingGuest ? "Launching Guest Session…" : "Try Demo as Guest"}</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 font-mono text-amber-600 dark:text-amber-300">
                    Instant Access
                  </span>
                </button>

                {/* Or Divider */}
                <div className="relative my-1 flex items-center justify-center">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-border/60" />
                  </div>
                  <span className="relative px-3 bg-card text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                    or with email
                  </span>
                </div>
              </div>
            )}

            {/* Main Form */}
            <form onSubmit={handleEmailFormSubmit} className="flex flex-col gap-3.5">
              
              {/* Display Name (Only in Sign Up mode) */}
              {mode === "signup" && (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground flex items-center justify-between">
                    <span>Full Name</span>
                    <span className="text-[10px] text-muted-foreground">Optional</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      placeholder="e.g. Alex Morgan"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full h-11 pl-10 pr-4 rounded-2xl bg-background border border-border/80 text-xs font-medium text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                    />
                  </div>
                </div>
              )}

              {/* Email Address */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="email"
                    required
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-11 pl-10 pr-4 rounded-2xl bg-background border border-border/80 text-xs font-medium text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                  />
                </div>
              </div>

              {/* Password Field (Sign In & Sign Up) */}
              {mode !== "forgot" && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-foreground">
                      Password
                    </label>
                    {mode === "signin" && (
                      <button
                        type="button"
                        onClick={() => { setMode("forgot"); setFormError(null); }}
                        className="text-[11px] text-primary hover:underline font-medium"
                      >
                        Forgot?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full h-11 pl-10 pr-10 rounded-2xl bg-background border border-border/80 text-xs font-medium text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={loadingEmail || loadingReset || loadingGoogle || loadingGuest}
                className="w-full h-11 mt-1 flex items-center justify-center gap-2 rounded-2xl
                           bg-primary hover:bg-primary/90 text-primary-foreground
                           text-xs font-semibold shadow-lg shadow-primary/25
                           transition-all duration-200 active:scale-[0.98]
                           disabled:opacity-50 disabled:cursor-not-allowed
                           focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                {loadingEmail || loadingReset ? (
                  <SpinnerIcon className="w-4 h-4 animate-spin text-primary-foreground" />
                ) : mode === "signin" ? (
                  <>
                    <span>Sign In</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : mode === "signup" ? (
                  <>
                    <span>Create Account</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <span>Send Reset Email</span>
                    <Mail className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {/* Security Guarantee Note */}
            <div className="pt-3 border-t border-border/40 flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-primary" /> End-to-end user privacy
              </span>
              <span className="font-mono text-[10px]">Lumina Ecosystem</span>
            </div>

          </div>
        </motion.div>

      </div>
    </div>
  );
}
