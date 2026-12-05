with open('src/pages/home.tsx', 'r', encoding='utf-8') as f:
    code = f.read()

if "import { Link } from \"wouter\";" not in code:
    code = "import { Link } from \"wouter\";\n" + code

if "Timer," not in code:
    code = code.replace("MoonStar } from \"lucide-react\";", "MoonStar, Timer } from \"lucide-react\";")

if "useFocusSessions" not in code:
    code = code.replace("import { useAuth } from \"@/context/AuthContext\";", "import { useAuth } from \"@/context/AuthContext\";\nimport { useFocusSessions } from \"@/hooks/useFocusSessions\";")

if "const { todayFocusSeconds } = useFocusSessions();" not in code:
    code = code.replace(
        "  const { user } = useAuth();",
        "  const { user } = useAuth();\n  const { todayFocusSeconds } = useFocusSessions();"
    )

old_hero_row = """            <div className="flex items-end justify-between gap-3 flex-wrap">
              <h1 className="text-[2.6rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
                {format(parseISO(activeDate), "EEEE")}
              </h1>
              {lateNight && (
                <DaySwitchToggle target={journalTarget} onChange={setJournalTarget} />
              )}
            </div>"""

new_hero_row = """            <div className="flex items-end justify-between gap-3 flex-wrap">
              <div>
                <h1 className="text-[2.6rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
                  {format(parseISO(activeDate), "EEEE")}
                </h1>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Link
                  href="/focus"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-muted/80 hover:bg-muted text-foreground border border-border/50 hover:border-primary/40 transition-all shadow-sm"
                  title="Open Focus workspace (Shift+F)"
                >
                  <Timer className="w-3.5 h-3.5 text-primary" />
                  <span>
                    {todayFocusSeconds > 0
                      ? `${Math.round(todayFocusSeconds / 60)}m focused today`
                      : "Start Focus"}
                  </span>
                  <span className="text-[10px] text-muted-foreground ml-0.5 opacity-70 hidden sm:inline">⇧F</span>
                </Link>
                {lateNight && (
                  <DaySwitchToggle target={journalTarget} onChange={setJournalTarget} />
                )}
              </div>
            </div>"""

if old_hero_row in code:
    code = code.replace(old_hero_row, new_hero_row, 1)

with open('src/pages/home.tsx', 'w', encoding='utf-8') as f:
    f.write(code)

print("home.tsx patched successfully.")
