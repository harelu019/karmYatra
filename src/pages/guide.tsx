import { useMemo, useState } from "react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { Navbar } from "@/components/Navbar";
import { Search, ChevronDown, ArrowRight, Compass, Lightbulb } from "lucide-react";
import { GUIDE_SECTIONS, GETTING_STARTED_STEPS, type GuideSection } from "@/content/guideContent";

function GuideCard({ section, defaultOpen }: { section: GuideSection; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const Icon = section.icon;

  return (
    <motion.div
      layout
      className="rounded-2xl border border-border/60 bg-card/60 backdrop-blur-sm overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-start gap-3.5 sm:gap-4 p-4 sm:p-5 text-left hover:bg-muted/40 transition-colors"
      >
        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
          <Icon className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base sm:text-lg font-semibold text-foreground font-serif italic">
              {section.tabLabel}
            </h3>
            <Link
              href={section.href}
              onClick={(e) => e.stopPropagation()}
              className="text-[10px] font-semibold uppercase tracking-wider text-primary/70 hover:text-primary flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-primary/5 hover:bg-primary/10 transition-colors"
            >
              Open tab <ArrowRight className="w-2.5 h-2.5" />
            </Link>
          </div>
          <p className="text-sm text-muted-foreground mt-1 leading-snug">
            {section.shortDescription}
          </p>
        </div>

        <ChevronDown
          className={`w-4 h-4 text-muted-foreground shrink-0 mt-1.5 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeInOut" }}
            className="overflow-hidden"
          >
            <div className="px-4 sm:px-5 pb-5 sm:pb-6 pt-1">
              <div className="pl-[3.1rem] sm:pl-[3.4rem]">
                <p className="text-sm text-foreground/80 leading-relaxed mb-4">
                  {section.overview}
                </p>

                <div className="flex items-center gap-1.5 mb-3">
                  <Lightbulb className="w-3.5 h-3.5 text-primary/70" />
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary/70">
                    Best practices &amp; why they work
                  </p>
                </div>

                <div className="flex flex-col gap-3">
                  {section.tips.map((tip, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-border/50 bg-background/50 p-3.5"
                    >
                      <p className="text-sm font-semibold text-foreground mb-1">
                        {tip.title}
                      </p>
                      <p className="text-[13px] text-muted-foreground leading-relaxed">
                        {tip.body}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export default function Guide() {
  const [query, setQuery] = useState("");

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GUIDE_SECTIONS;
    return GUIDE_SECTIONS.filter((s) => {
      const haystack = [
        s.tabLabel,
        s.shortDescription,
        s.overview,
        ...s.tips.map((t) => `${t.title} ${t.body}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [query]);

  return (
    <div className="min-h-screen flex flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative flex-1 w-full py-7 sm:py-10">
        <div className="max-w-3xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">

          {/* ── Hero ── */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-px bg-primary/40 rounded-full" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Guide
              </p>
            </div>
            <h1 className="text-[2.2rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
              How Lumina works
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground mt-1.5 font-normal max-w-xl">
              What every tab does, and how to actually use it well. Tap a card to expand it
              for best-practice tips and the reasoning behind them.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>

          {/* ── Getting started ── */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="rounded-2xl border border-primary/20 bg-primary/[0.04] p-4 sm:p-5"
          >
            <div className="flex items-center gap-2 mb-4">
              <Compass className="w-4 h-4 text-primary" />
              <p className="text-sm font-semibold text-foreground">
                New here? Start in this order
              </p>
            </div>
            <div className="flex flex-col gap-3">
              {GETTING_STARTED_STEPS.map((step, i) => (
                <div key={step.title} className="flex gap-3">
                  <div className="w-6 h-6 rounded-full bg-primary/15 text-primary text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {i + 1}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground leading-snug">
                      {step.title}
                    </p>
                    <p className="text-[13px] text-muted-foreground leading-relaxed mt-0.5">
                      {step.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>

          {/* ── Search ── */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
            className="relative"
          >
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tabs or tips — e.g. 'streak', 'sleep', 'weekly'"
              className="w-full pl-10 pr-4 py-2.5 rounded-full bg-muted/60 border border-border/50 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 transition-shadow"
            />
          </motion.div>

          {/* ── Feature cards ── */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="flex flex-col gap-3"
          >
            {filteredSections.length > 0 ? (
              filteredSections.map((section) => (
                <GuideCard key={section.id} section={section} />
              ))
            ) : (
              <div className="text-center py-10">
                <p className="text-sm text-muted-foreground">
                  No tabs or tips match "{query}".
                </p>
              </div>
            )}
          </motion.div>

        </div>
      </main>
    </div>
  );
}

export { Guide };
