import { BadgesDisplay } from "@/components/BadgesDisplay";
import { motion } from "framer-motion";

export default function Trophies() {
  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full flex flex-col gap-6 sm:gap-7">

          {/* ── Hero ── */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-px bg-primary/40 rounded-full" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Milestones & Badges
              </p>
            </div>
            <p className="text-sm sm:text-base text-muted-foreground mt-1.5 font-normal">
              Streaks, milestones, and small wins worth celebrating. Complete reflections, check goals, and log deep work sessions to earn trophies.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>


          {/* ── Badges widget ── */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
          >
            <BadgesDisplay />
          </motion.div>

        </div>
      </main>
    </div>
  );
}
export { Trophies };
