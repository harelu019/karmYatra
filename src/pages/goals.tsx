import { GoalStack } from "@/components/GoalStack";
import { motion } from "framer-motion";

export default function Goals() {
  return (
    <div className="min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="relative flex-1 w-full py-7 sm:py-10">
        <div className="max-w-5xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">

          {/* ── Hero ── */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-px bg-primary/40 rounded-full" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Expedition Map
              </p>
            </div>
            <p className="text-base text-muted-foreground mt-1.5 font-normal">
              Turn long-range direction into measurable milestones—linked when useful, independent when they are not.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>

          {/* ── Goal route — skeleton while first-load, real component otherwise ── */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
          >
            <GoalStack />
          </motion.div>

        </div>
      </main>
    </div>
  );
}
