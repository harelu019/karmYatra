import * as React from "react";
import { motion } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";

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

const features = [
  { emoji: "💭", text: "Reflect on what held you back" },
  { emoji: "⭐", text: "Celebrate what you're proud of" },
  { emoji: "🌱", text: "Set intentions for tomorrow" },
];

export default function Login() {
  const { signInWithGoogle } = useAuth();
  const [isLoading, setIsLoading] = React.useState(false);

  const handleSignIn = async () => {
    try {
      setIsLoading(true);
      await signInWithGoogle();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Sign-in failed. Try again.";
      if ((err as { code?: string })?.code !== "auth/popup-closed-by-user") {
        toast.error(message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4 relative overflow-hidden">

      {/* Ambient background blobs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[500px] h-[500px] rounded-full bg-violet-500/10 dark:bg-violet-500/8 blur-[130px]" />
        <div className="absolute bottom-0 right-0 w-[380px] h-[380px] rounded-full bg-amber-400/8 dark:bg-amber-400/6 blur-[110px]" />
        <div className="absolute top-1/2 -translate-y-1/2 -left-24 w-[300px] h-[300px] rounded-full bg-rose-400/7 dark:bg-rose-500/5 blur-[100px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-[360px] mx-auto flex flex-col items-center gap-6"
      >

        {/* Brand mark */}
        <motion.div
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col items-center gap-3 text-center"
        >
          <div className="w-16 h-16 rounded-[22px] bg-primary flex items-center justify-center shadow-xl shadow-primary/35">
            <svg width="28" height="28" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M11 1.5 L12.8 8 L19.5 6.5 L14.8 11.2 L17.8 18 L11.5 14.8 L8 20 L7.7 13 L1 12.8 L6.2 8.8 L3.8 2.5 L9.8 6.2 Z" fill="white" fillOpacity="0.95"/>
            </svg>
          </div>
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground font-serif">
              Lumina
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Your daily reflection journal
            </p>
          </div>
        </motion.div>

        {/* Feature list — brief teaser */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.25 }}
          className="flex flex-col gap-2 w-full"
        >
          {features.map((f, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 + i * 0.08 }}
              className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-card border border-border/60 shadow-sm"
            >
              <span className="text-base">{f.emoji}</span>
              <span className="text-sm text-muted-foreground">{f.text}</span>
            </motion.div>
          ))}
        </motion.div>

        {/* Sign-in card */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45 }}
          className="w-full rounded-3xl border border-border/60 bg-card shadow-lg shadow-black/6 dark:shadow-black/25 p-6 flex flex-col gap-4"
        >
          {/* Prompt */}
          <div className="text-center">
            <p className="text-base font-semibold text-foreground">Begin your journey</p>
            <p className="text-xs text-muted-foreground mt-1">
              Private to you. Secure. No data shared.
            </p>
          </div>

          {/* Google button */}
          <button
            onClick={handleSignIn}
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-3 h-12 rounded-2xl
                       border border-border/80 bg-background hover:bg-muted
                       text-sm font-semibold text-foreground
                       transition-all duration-200 active:scale-[0.98]
                       disabled:opacity-50 disabled:cursor-not-allowed
                       shadow-sm hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            {isLoading
              ? <SpinnerIcon className="w-5 h-5 animate-spin text-muted-foreground" />
              : <GoogleIcon className="w-5 h-5 flex-shrink-0" />
            }
            {isLoading ? "Signing in…" : "Continue with Google"}
          </button>

          <p className="text-[11px] text-muted-foreground/65 text-center leading-relaxed">
            By continuing, you agree to keep your reflections
            <br />thoughtful. Your entries live only on your device.
          </p>
        </motion.div>
      </motion.div>
    </div>
  );
}
