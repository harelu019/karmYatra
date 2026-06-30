import { useState } from "react";
import { Navbar } from "@/components/Navbar";
import { WeeklyAnalysisButton } from "@/components/WeeklyAnalysisButton";
import { useAnalysisReports } from "@/hooks/useAnalysisReports";
import { AnalysisReports } from "@/components/AnalysisReports";
import { motion } from "framer-motion";
import { Sparkles, RefreshCw, FileText, ChevronRight } from "lucide-react";
import { toast } from "sonner";

export default function Analysis() {
  const { reports, loading, deleteReport, generateAndSave } = useAnalysisReports();
  const [generating, setGenerating] = useState<'weekly' | 'monthly' | null>(null);

  const handleGenerate = async (type: 'weekly' | 'monthly') => {
    setGenerating(type);
    try {
      const report = await generateAndSave(type);
      toast.success(`${type === 'weekly' ? 'Weekly' : 'Monthly'} analysis generated & saved!`, {
        icon: "📊"
      });
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate report.");
    } finally {
      setGenerating(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative flex-1 w-full py-7 sm:py-10">
        <div className="max-w-2xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">

          {/* Hero */}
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
            <p className="text-sm text-muted-foreground mt-1.5 font-normal leading-relaxed">
              Generate an AI prompt from your weekly reflections and paste it into any AI, or compile a saved AI analysis report offline.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>

          {/* AI Prompt Generator */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
            className="rounded-2xl border border-border/60 bg-card p-6 flex flex-col gap-4 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-violet-500/10 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-violet-400" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">AI Prompt Generator</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Works with Claude, ChatGPT, Gemini, or Perplexity
                </p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Once you have at least 2 reflections logged this week, generate a structured analysis
              prompt. Copy it and paste into any AI to get personalised insights on your patterns,
              wins, and areas to improve.
            </p>

            <div className="flex justify-start">
              <WeeklyAnalysisButton />
            </div>
          </motion.div>

          {/* Generate reports in-app */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="rounded-2xl border border-border/60 bg-card p-6 flex flex-col gap-4 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-violet-500/10 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4 text-violet-400" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Compile Saved AI Report</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Generates a report using your logged reflections locally
                </p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Analyze your reflection entries from the past week or month. Compiles key achievements, struggles, and actionable advice offline-first.
            </p>

            <div className="flex items-center gap-3">
              <button
                onClick={() => handleGenerate('weekly')}
                disabled={generating !== null}
                className="h-10 px-4 rounded-xl border border-primary/20 hover:border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary font-bold text-xs transition-all flex items-center justify-center gap-1.5"
              >
                {generating === 'weekly' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                Weekly Analysis
              </button>
              <button
                onClick={() => handleGenerate('monthly')}
                disabled={generating !== null}
                className="h-10 px-4 rounded-xl border border-primary/20 hover:border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary font-bold text-xs transition-all flex items-center justify-center gap-1.5"
              >
                {generating === 'monthly' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                Monthly Analysis
              </button>
            </div>
          </motion.div>

          {/* Saved Reports History List */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.25 }}
            className="flex flex-col gap-4 pb-8"
          >
            <div className="flex items-center gap-2.5 pt-3 border-t border-border/50">
              <FileText className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-sm font-bold text-foreground tracking-tight">
                Saved Reports History
              </h2>
              <span className="ml-auto text-xs font-semibold text-muted-foreground bg-muted px-2.5 py-1 rounded-full">
                {reports.length}
              </span>
            </div>

            <AnalysisReports
              reports={reports}
              loading={loading}
              onDelete={deleteReport}
            />
          </motion.div>

        </div>
      </main>
    </div>
  );
}
