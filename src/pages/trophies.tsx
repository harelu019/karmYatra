import { BadgesDisplay } from "@/components/BadgesDisplay";

export default function Trophies() {
  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full flex flex-col gap-3.5 sm:gap-7">

          {/* ── Hero ── */}
          <div className="ui-enter-surface">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
              Milestones &amp; Badges
            </p>
            <p className="mt-1.5 text-sm sm:text-base text-muted-foreground font-normal">
              Streaks, milestones, and small wins worth celebrating. Complete reflections, check goals, and log focus sessions to earn trophies.
            </p>
          </div>


          {/* ── Badges widget ── */}
          <div className="ui-enter-surface">
            <BadgesDisplay />
          </div>

        </div>
      </main>
    </div>
  );
}
export { Trophies };
