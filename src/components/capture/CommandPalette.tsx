import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from "../ui/command";
import {
  Calendar,
  CheckSquare,
  Timer,
  Flame,
  Trophy,
  Target,
  Sparkles,
  Settings,
  HelpCircle,
  Sun,
  Moon,
  Plus,
  Compass,
  ArrowRight,
  SunMedium,
  MoonStar,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useFocusTimer } from "../../hooks/useFocusTimer";

interface CommandPaletteProps {
  onOpenQuickAdd: (initialText?: string) => void;
  onStartDay?: () => void;
  onEndDay?: () => void;
}

export function CommandPalette({
  onOpenQuickAdd,
  onStartDay,
  onEndDay,
}: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [, setLocation] = useLocation();
  const { theme, setTheme } = useTheme();
  const { activeSession, startTimer, pauseTimer, resumeTimer } = useFocusTimer();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    const handleCustomOpen = () => setOpen(true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("lumina_open_command_palette", handleCustomOpen);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("lumina_open_command_palette", handleCustomOpen);
    };
  }, []);

  const runCommand = (command: () => void) => {
    setOpen(false);
    command();
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput
        placeholder="Type a command or smart task (e.g. Solve PYQs @today ~1h)..."
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        <CommandEmpty>
          {search.trim().length > 0 ? (
            <div className="p-3 text-center">
              <p className="text-xs text-muted-foreground mb-2">
                No commands matching &ldquo;{search}&rdquo;
              </p>
              <button
                type="button"
                onClick={() =>
                  runCommand(() => onOpenQuickAdd(search.trim()))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Capture as Task: &ldquo;{search.trim()}&rdquo;
              </button>
            </div>
          ) : (
            "No results found."
          )}
        </CommandEmpty>

        {search.trim().length > 0 && (
          <CommandGroup heading="Smart Quick Capture">
            <CommandItem
              onSelect={() =>
                runCommand(() => onOpenQuickAdd(search.trim()))
              }
              className="flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-primary" />
              <div className="flex-1">
                <span className="font-medium text-foreground">
                  Create task: &ldquo;{search.trim()}&rdquo;
                </span>
              </div>
              <span className="text-[10px] font-mono text-muted-foreground">
                Enter
              </span>
            </CommandItem>
          </CommandGroup>
        )}

        <CommandGroup heading="Day Cycle & Actions">
          <CommandItem
            onSelect={() => runCommand(() => onOpenQuickAdd())}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4 text-emerald-400" />
            <span>Quick Add Task or Habit</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              Ctrl+Shift+A
            </kbd>
          </CommandItem>

          {onStartDay && (
            <CommandItem
              onSelect={() => runCommand(onStartDay)}
              className="flex items-center gap-2 cursor-pointer"
            >
              <SunMedium className="w-4 h-4 text-amber-400" />
              <span>Start Day Morning Brief</span>
            </CommandItem>
          )}

          {onEndDay && (
            <CommandItem
              onSelect={() => runCommand(onEndDay)}
              className="flex items-center gap-2 cursor-pointer"
            >
              <MoonStar className="w-4 h-4 text-indigo-400" />
              <span>End Day Summary & Journal</span>
            </CommandItem>
          )}

          <CommandItem
            onSelect={() =>
              runCommand(() => {
                if (activeSession?.status === "running") {
                  pauseTimer();
                } else if (activeSession?.status === "paused") {
                  resumeTimer();
                } else {
                  startTimer();
                }
              })
            }
            className="flex items-center gap-2 cursor-pointer"
          >
            <Timer className="w-4 h-4 text-rose-400" />
            <span>
              {activeSession?.status === "running"
                ? "Pause Focus Timer"
                : "Start / Resume Focus Timer"}
            </span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              Shift+F
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() =>
              runCommand(() =>
                setTheme(theme === "dark" ? "light" : "dark")
              )
            }
            className="flex items-center gap-2 cursor-pointer"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-400" />
            )}
            <span>Toggle Light/Dark Theme</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Navigation">
          <CommandItem
            onSelect={() => runCommand(() => setLocation("/"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Calendar className="w-4 h-4 text-sky-400" />
            <span>Today Cockpit & Planner</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              g h
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/tasks"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <CheckSquare className="w-4 h-4 text-primary" />
            <span>Tasks v2 & Smart Lists</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              g t
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/focus"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Timer className="w-4 h-4 text-rose-400" />
            <span>Focus Workspace</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              g f
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/habits"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Flame className="w-4 h-4 text-amber-400" />
            <span>Habits Ecosystem</span>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/goals"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Target className="w-4 h-4 text-emerald-400" />
            <span>Goals</span>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/trophies"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Trophy className="w-4 h-4 text-yellow-400" />
            <span>Badges & Trophies</span>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/settings"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Settings className="w-4 h-4 text-slate-400" />
            <span>Settings Hub</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              g s
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/guide"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <HelpCircle className="w-4 h-4 text-cyan-400" />
            <span>User Guide & Docs</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
