import React from "react";
import { Link, useLocation } from "wouter";
import {
  Calendar,
  FolderGit2,
  CheckSquare,
  Timer,
  Plus,
  Flame,
} from "lucide-react";

interface BottomNavProps {
  onOpenQuickAdd: () => void;
}

export function BottomNav({ onOpenQuickAdd }: BottomNavProps) {
  const [location] = useLocation();

  const navItems = [
    { href: "/", label: "Today", icon: Calendar },
    { href: "/habits", label: "Planner", icon: FolderGit2 },
    { href: "/focus", label: "Focus", icon: Timer },
    { href: "/tasks", label: "Tasks", icon: CheckSquare },
    { href: "/habit-tracker", label: "Tracker", icon: Flame },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-card/85 backdrop-blur-2xl border-t border-border/70 pb-[env(safe-area-inset-bottom)] px-3 py-2 shadow-2xl"
    >
      <div className="flex items-center justify-around">
        {navItems.slice(0, 2).map(({ href, label, icon: Icon }) => {
          const isActive = location === href;
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-col items-center gap-1 py-1 px-3 rounded-2xl transition-all ${
                isActive
                  ? "text-primary font-bold scale-105"
                  : "text-muted-foreground hover:text-foreground font-medium"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] tracking-tight">{label}</span>
            </Link>
          );
        })}

        {/* Center Quick Add Action */}
        <button
          type="button"
          onClick={onOpenQuickAdd}
          aria-label="Quick Add Task or Habit"
          className="-mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/35 transition-transform active:scale-95 hover:scale-105"
        >
          <Plus className="w-6 h-6" />
        </button>

        {navItems.slice(2).map(({ href, label, icon: Icon }) => {
          const isActive = location === href;
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-col items-center gap-1 py-1 px-3 rounded-2xl transition-all ${
                isActive
                  ? "text-primary font-bold scale-105"
                  : "text-muted-foreground hover:text-foreground font-medium"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] tracking-tight">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
