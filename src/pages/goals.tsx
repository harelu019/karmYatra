import { Navbar } from "@/components/Navbar";
import { GoalStack } from "@/components/GoalStack";
import { GoalPyramidSkeleton } from "@/components/SkeletonCard";
import { useGoals } from "@/hooks/useGoals";
import { motion } from "framer-motion";

export default function Goals() {
  const { loading } = useGoals();

  return (
    <div className="min-h-screen flex flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative z-10 flex-1 w-full py-7 sm:py-10">
        <div className="max-w-md mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">

          {/* ── Hero ── */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-px bg-primary/40 rounded-full" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Goal Pyramid
              </p>
            </div>
            <h1 className="text-[2.2rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
              Your Goals
            </h1>
            <p className="text-base text-muted-foreground mt-1.5 font-normal">
              Keep your why visible, every day.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>

          {/* ── Goal Pyramid — skeleton while first-load, real component otherwise ── */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
          >
            {loading ? <GoalPyramidSkeleton /> : <GoalStack />}
          </motion.div>

        </div>
      </main>
    </div>
  );
}
