import * as React from "react";
import { Link, useLocation } from "wouter";
import { ThemeToggle } from "./ThemeToggle";
import { DayProgressBar } from "./DayProgressBar";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Keyboard, LogOut, User, Menu, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { OPEN_SHORTCUTS_EVENT, useHasKeyboard } from "@/hooks/useKeyboardShortcuts";

function LuminaLogo() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 22 22"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M11 1.5 L12.8 8 L19.5 6.5 L14.8 11.2 L17.8 18 L11.5 14.8 L8 20 L7.7 13 L1 12.8 L6.2 8.8 L3.8 2.5 L9.8 6.2 Z"
        fill="currentColor"
        fillOpacity="0.9"
      />
    </svg>
  );
}

const NAV_LINKS = [
  { href: "/", label: "Today" },
  { href: "/accomplishments", label: "Archive" },
  { href: "/goals", label: "Goals" },
  { href: "/promises", label: "Promises" },
  { href: '/habits', label: 'Planner' },
  { href: "/tasks", label: "Tasks" },
  { href: "/habit-tracker", label: "Tracker" },
  { href: "/analysis", label: "Analysis" },
  { href: "/flashback", label: "Flashback" },
  { href: "/trophies", label: "Trophies" },
] as const;

export function Navbar() {
  const [location] = useLocation();
  const { user, signOut } = useAuth();
  const [isOpen, setIsOpen] = React.useState(false);
  const hasKeyboard = useHasKeyboard();

  const handleSignOut = async () => {
    try {
      await signOut();
      toast.success("Signed out successfully");
    } catch {
      toast.error("Failed to sign out");
    }
  };

  return (
    <header className="sticky top-0 z-40 w-full backdrop-blur-xl bg-background/85 border-b border-border/50">
      <DayProgressBar />
      <div className="max-w-none md:max-w-7xl mx-auto px-4 sm:px-6 md:px-10 h-14 sm:h-16 flex items-center justify-between">
        {/* Brand + Nav */}
        <div className="flex items-center gap-3 sm:gap-5 min-w-0">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 group shrink-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-[9px] bg-primary text-primary-foreground flex items-center justify-center shadow-sm shadow-primary/30 group-hover:shadow-md group-hover:shadow-primary/40 transition-shadow duration-200">
              <LuminaLogo />
            </div>
            <span className="font-bold text-base sm:text-lg tracking-tight text-foreground font-serif hidden sm:block">
              Lumina
            </span>
          </Link>

          {/* Desktop Pill navigation */}
          <nav className="hidden md:flex items-center gap-0.5 bg-muted/70 rounded-full p-1">
            {NAV_LINKS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all duration-200 ${
                  location === href
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {hasKeyboard && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT))}
              className="hidden h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:flex sm:h-9 sm:w-9"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="h-4 w-4" />
            </button>
          )}
          <ThemeToggle />

          {user && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden ring-2 ring-transparent hover:ring-primary/40 transition-all duration-200 focus:outline-none focus-visible:ring-primary/60 ml-1">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName ?? "User"}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-violet-500 to-violet-700 flex items-center justify-center">
                      <User className="w-4 h-4 text-white" />
                    </div>
                  )}
                </button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-56 rounded-2xl">
                <DropdownMenuLabel className="font-normal px-3 py-2.5">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold leading-none truncate">
                      {user.displayName ?? "User"}
                    </span>
                    <span className="text-xs text-muted-foreground truncate mt-1">
                      {user.email}
                    </span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleSignOut}
                  className="text-destructive focus:text-destructive cursor-pointer mx-1 rounded-xl"
                >
                  <LogOut className="w-4 h-4 mr-2" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Mobile hamburger menu trigger */}
          <button
            onClick={() => setIsOpen(!isOpen)}
            className="flex md:hidden p-2 rounded-xl bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground transition-all shrink-0 ml-1.5"
            aria-label="Toggle Menu"
            aria-expanded={isOpen}
          >
            {isOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation overlay */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            className="md:hidden w-full border-t border-border bg-background/95 backdrop-blur-xl overflow-hidden"
          >
            <nav className="px-4 py-3 flex flex-col gap-1.5">
              {NAV_LINKS.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setIsOpen(false)}
                  className={`w-full px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                    location === href
                      ? "bg-primary/10 text-primary"
                      : "hover:bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </Link>
              ))}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
