import * as React from 'react';
import { useState } from 'react';
import { useLocation } from 'wouter';
import {
  Menu,
  Play,
  Pause,
  Timer,
  Plus,
  Wifi,
  WifiOff,
  Clock,
  Sparkles,
  Search,
  Sun,
  Inbox,
  CalendarClock,
  CalendarDays,
  LayoutGrid,
  Activity,
  BarChart2,
  Target,
  ShieldCheck,
  Trophy,
  Archive,
  Settings,
} from 'lucide-react';
import { ThemeToggle } from '../ThemeToggle';
import { PWAInstallButton } from '../PWAInstallButton';
import { DayProgressBar } from '../DayProgressBar';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useUntrackedTime } from '@/hooks/useUntrackedTime';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { formatDigitalTimer } from '@/utils/focusTime';
import { AssignUntrackedModal } from '../today/AssignUntrackedModal';

interface AppHeaderProps {
  onOpenMobileMenu: () => void;
  onOpenQuickAdd: () => void;
}

export function AppHeader({ onOpenMobileMenu, onOpenQuickAdd }: AppHeaderProps) {
  const [location, setLocation] = useLocation();
  const { isOnline, justReconnected } = useOnlineStatus();

  // Focus Timer integration
  const { addSession } = useFocusSessions();
  const timer = useFocusTimer(async (sessionInput) => {
    return await addSession(sessionInput);
  });
  const { activeSession, remainingSeconds, startTimer, pauseTimer, resumeTimer } = timer;
  const isFocusRunning = activeSession?.status === 'running';
  const isFocusPaused = activeSession?.status === 'paused';

  // Untracked idle study time
  const {
    untrackedSeconds,
    formattedTime,
    shouldShowAlert,
    dismiss,
    assignToTask,
  } = useUntrackedTime(isFocusRunning);

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);

  // Route title & icon mapping
  const getPageHeaderInfo = (loc: string) => {
    if (loc === '/') return { title: 'Today', icon: Sun, color: 'text-amber-500' };
    if (loc.startsWith('/inbox')) return { title: 'Inbox', icon: Inbox, color: 'text-primary' };
    if (loc.startsWith('/habits')) return { title: 'Planner', icon: CalendarClock, color: 'text-indigo-400' };
    if (loc.startsWith('/schedule')) return { title: 'Schedule', icon: CalendarDays, color: 'text-sky-400' };
    if (loc.startsWith('/boards')) return { title: 'Boards', icon: LayoutGrid, color: 'text-emerald-400' };
    if (loc.startsWith('/focus')) return { title: 'Focus', icon: Timer, color: 'text-rose-400' };
    if (loc.startsWith('/habit-tracker')) return { title: 'Tracker', icon: Activity, color: 'text-teal-400' };
    if (loc.startsWith('/analysis')) return { title: 'Analysis', icon: BarChart2, color: 'text-violet-400' };
    if (loc.startsWith('/goals')) return { title: 'Goals', icon: Target, color: 'text-amber-400' };
    if (loc.startsWith('/promises')) return { title: 'Promises', icon: ShieldCheck, color: 'text-blue-400' };
    if (loc.startsWith('/flashback')) return { title: 'Flashback', icon: Sparkles, color: 'text-pink-400' };
    if (loc.startsWith('/trophies')) return { title: 'Trophies', icon: Trophy, color: 'text-yellow-400' };
    if (loc.startsWith('/accomplishments')) return { title: 'Archive', icon: Archive, color: 'text-purple-400' };
    if (loc.startsWith('/settings')) return { title: 'Settings', icon: Settings, color: 'text-muted-foreground' };
    return { title: 'Lumina', icon: Sparkles, color: 'text-primary' };
  };

  const handleTimerClick = () => {
    setLocation('/focus');
  };

  const handleTimerToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isFocusRunning) {
      pauseTimer();
    } else if (isFocusPaused) {
      resumeTimer();
    } else {
      startTimer();
    }
  };

  const headerInfo = getPageHeaderInfo(location);
  const HeaderIcon = headerInfo.icon;

  return (
    <>
      <header className="sticky top-0 z-20 w-full border-b border-border/50 bg-background/80 backdrop-blur-xl">
        <DayProgressBar />
        <div className="flex items-center justify-between h-14 px-3 sm:px-6">
          {/* Left: Mobile hamburger & Page Title */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="md:hidden p-2 rounded-xl text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-foreground flex items-center gap-2">
              <span className={`p-1.5 rounded-xl bg-muted/60 ${headerInfo.color} flex items-center justify-center`}>
                <HeaderIcon className="w-4 h-4" />
              </span>
              <span>{headerInfo.title}</span>
            </h1>
          </div>

          {/* Center: Offline Status & Active Timer Bar */}
          <div className="flex items-center gap-2.5">
            {/* Offline Indicator */}
            {!isOnline && (
              <div
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 animate-pulse shadow-sm"
                title="Working offline. Changes are saved locally on your device and will sync to cloud when connected."
              >
                <WifiOff className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Offline Mode (Saved locally)</span>
                <span className="sm:hidden">Offline</span>
              </div>
            )}

            {/* Just Reconnected badge */}
            {isOnline && justReconnected && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-sm transition-opacity">
                <Wifi className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Back Online • Synced</span>
                <span className="sm:hidden">Synced</span>
              </div>
            )}

            {/* Global Focus Timer Chip (Super Productivity Style) */}
            {activeSession && activeSession.status !== 'idle' && location !== '/focus' && (
              <div
                onClick={handleTimerClick}
                className={`cursor-pointer flex items-center gap-2 px-3 py-1.5 rounded-full border transition-all ${
                  isFocusRunning
                    ? 'bg-primary/10 border-primary/40 text-primary shadow-sm shadow-primary/10'
                    : 'bg-muted/70 border-border/70 text-muted-foreground'
                }`}
                title="Click to view full Focus screen"
              >
                <button
                  type="button"
                  onClick={handleTimerToggle}
                  className="w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center hover:scale-105 transition-transform"
                >
                  {isFocusRunning ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5 fill-current ml-0.5" />}
                </button>
                <span className="font-mono text-xs font-bold tabular-nums">
                  {formatDigitalTimer(remainingSeconds)}
                </span>
                {activeSession.taskTitle && (
                  <span className="hidden md:inline text-xs truncate max-w-[140px] text-foreground font-medium">
                    {activeSession.taskTitle}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right Actions: Quick Add (hidden on /inbox), Theme Toggle, Install */}
          <div className="flex items-center gap-1.5">
            {location !== '/inbox' && (
              <button
                type="button"
                onClick={onOpenQuickAdd}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold shadow-md shadow-primary/20 transition-all active:scale-95"
                title="Quick Add Task (@today ~45m #physics !1)"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Add Task</span>
              </button>
            )}

            <ThemeToggle />
            <PWAInstallButton />
          </div>
        </div>

        {/* Untracked Time Alert Ribbon (Super Productivity screenshot replica) */}
        {shouldShowAlert && (
          <div className="w-full bg-amber-500/10 dark:bg-amber-950/40 border-t border-b border-amber-500/20 px-3 sm:px-6 py-2 flex items-center justify-between text-xs transition-all">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-medium">
              <Clock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 animate-pulse" />
              <span>
                <strong className="font-mono font-bold">{formattedTime}</strong> – You have not been tracking time
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-amber-600 dark:bg-amber-500 text-white font-bold hover:bg-amber-700 transition-colors shadow-sm"
              >
                Add to Task
              </button>
              <button
                type="button"
                onClick={dismiss}
                className="px-2.5 py-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Untracked Time Assignment Modal */}
      <AssignUntrackedModal
        isOpen={isAssignModalOpen}
        onClose={() => setIsAssignModalOpen(false)}
        untrackedSeconds={untrackedSeconds}
        onAssign={assignToTask}
      />
    </>
  );
}
