import { surfaceMotion } from '@/lib/uiMotion';
import { BadgesDisplay } from "@/components/BadgesDisplay";
import { motion } from "framer-motion";

export default function Trophies() {
  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full flex flex-col gap-6 sm:gap-7">

          {/* ── Hero ── */}
          <motion.div
            {...surfaceMotion()}
          >
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
              Milestones &amp; Badges
            </p>
            <p className="mt-1.5 text-sm sm:text-base text-muted-foreground font-normal">
              Streaks, milestones, and small wins worth celebrating. Complete reflections, check goals, and log focus sessions to earn trophies.
            </p>
          </motion.div>


          {/* ── Badges widget ── */}
          <motion.div
            {...surfaceMotion()}
          >
            <BadgesDisplay />
          </motion.div>

        </div>
      </main>
    </div>
  );
}
export { Trophies };
