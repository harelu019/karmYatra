import { Navbar } from "@/components/Navbar";
import { WeeklyAnalysisButton } from "@/components/WeeklyAnalysisButton";
import { motion } from "framer-motion";
import { Sparkles } from "lucide-react";

export default function Analysis() {
  return (
    <div className="min-h-screen flex flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative z-10 flex-1 w-full py-7 sm:py-10">
        <div className="max-w-2xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">

          {/* ── Hero ── */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-px bg-primary/40 rounded-full" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Weekly Insights
              </p>
            </div>
            <h1 className="text-[2.2rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
              Analysis
            </h1>
            <p className="text-base text-muted-foreground mt-1.5 font-normal">
              Generate an AI prompt from your weekly reflections and paste it into any AI.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>

          {/* ── AI Prompt Generator ── */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
            className="rounded-2xl border border-border/60 bg-card p-6 sm:p-8 flex flex-col gap-4"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-violet-500/10 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-violet-400" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">AI Prompt Generator</p>
                <p className="text-xs text-muted-foreground">
                  Works with Claude, ChatGPT, Gemini, or Perplexity
                </p>
              </div>
            </div>

            <p className="text-sm text-muted-foreground leading-relaxed">
              Once you have at least 2 reflections logged this week, generate a structured analysis
              prompt. Copy it and paste into any AI to get personalised insights on your patterns,
              wins, and areas to improve.
            </p>

            <div className="flex justify-start">
              <WeeklyAnalysisButton />
            </div>
          </motion.div>

        </div>
      </main>
    </div>
  );
}
