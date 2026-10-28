import { useState, useEffect, useRef, useCallback } from "react";
import { ActiveFocusSession, FocusMode, FocusPhase, FocusSubject } from "../types/focus";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { focusAudio } from "../utils/focusSound";
import { formatDigitalTimer } from "../utils/focusTime";
import { doc, onSnapshot, setDoc, deleteDoc } from "firebase/firestore";
import { db } from "../lib/firebase";
import { toast } from "sonner";
import { NewFocusSessionInput } from "./useFocusSessions";
import { useDayCycle } from "./useDayCycle";

const STORAGE_KEY = "lumina:focusActiveSession";
const PENDING_RATING_KEY = "lumina:pendingFocusRating";
const CLIENT_DEVICE_ID =
  typeof window !== "undefined"
    ? localStorage.getItem("lumina:deviceId") ||
      (() => {
        const id = `dev_${Math.random().toString(36).substring(2, 9)}`;
        localStorage.setItem("lumina:deviceId", id);
        return id;
      })()
    : "server_dev";

export function useFocusTimer(
  onSessionComplete?: (sessionInput: NewFocusSessionInput) => Promise<string>
) {
  const { settings } = useSettings();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const { getAttributedDayId } = useDayCycle();

  // Active session state
  const [activeSession, setActiveSession] = useState<ActiveFocusSession | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.schemaVersion === 1) return parsed;
      }
    } catch {}
    return null;
  });

  // Displayed countdown ticks
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    if (!activeSession) return settings.pomodoroFocusDuration * 60;
    if (activeSession.status === "running") {
      const elapsedSinceTick = (Date.now() - activeSession.lastTickAt) / 1000;
      const totalElapsed = activeSession.elapsedSeconds + elapsedSinceTick;
      return Math.max(0, Math.round(activeSession.targetDurationSeconds - totalElapsed));
    }
    return Math.max(0, Math.round(activeSession.targetDurationSeconds - activeSession.elapsedSeconds));
  });

  // Selected ambient sound
  const [currentSound, setCurrentSound] = useState<string>(settings.soundDefault);
  const [soundPlaying, setSoundPlaying] = useState<boolean>(false);

  // Completed session awaiting rating
  const [pendingRatingSession, setPendingRatingSessionState] = useState<NewFocusSessionInput | null>(null);
  const setPendingRatingSession = useCallback((record: NewFocusSessionInput | null) => {
    setPendingRatingSessionState(record);
    if (!uid || typeof window === 'undefined') return;
    const key = `${PENDING_RATING_KEY}:${uid}`;
    try {
      if (record) localStorage.setItem(key, JSON.stringify(record));
      else localStorage.removeItem(key);
    } catch {}
  }, [uid]);

  useEffect(() => {
    if (!uid || typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(`${PENDING_RATING_KEY}:${uid}`);
      setPendingRatingSessionState(saved ? JSON.parse(saved) as NewFocusSessionInput : null);
    } catch { setPendingRatingSessionState(null); }
  }, [uid]);

  // Conflict detection
  const [remoteConflict, setRemoteConflict] = useState<ActiveFocusSession | null>(null);

  // Refs for smooth interval loop
  const originalTitleRef = useRef<string>(typeof document !== "undefined" ? document.title : "Karmyatra");
  const onCompleteRef = useRef(onSessionComplete);
  onCompleteRef.current = onSessionComplete;

  // Save active session to localStorage and emit cross-tab event
  const persistActiveSession = useCallback((sess: ActiveFocusSession | null) => {
    setActiveSession(sess);
    if (typeof window === "undefined") return;
    try {
      if (sess) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sess));
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {}
  }, []);

  // Sync with Firestore active session doc
  useEffect(() => {
    if (!uid) return;
    const activeDocRef = doc(db, "users", uid, "focusActive", "current");

    const unsub = onSnapshot(activeDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data() as ActiveFocusSession;
        if (
          data &&
          data.deviceId !== CLIENT_DEVICE_ID &&
          data.status === "running" &&
          Date.now() - data.lastHeartbeat < 90000 // 90s heartbeat threshold
        ) {
          setRemoteConflict(data);
        } else {
          setRemoteConflict(null);
        }
      } else {
        setRemoteConflict(null);
      }
    });

    return () => unsub();
  }, [uid]);

  // Periodic heartbeat sync to Firestore if running
  useEffect(() => {
    if (!uid || !activeSession || activeSession.status !== "running") return;
    const activeDocRef = doc(db, "users", uid, "focusActive", "current");

    const interval = setInterval(() => {
      setDoc(
        activeDocRef,
        {
          ...activeSession,
          lastHeartbeat: Date.now(),
        },
        { merge: true }
      ).catch(() => {});
    }, 15000);

    return () => clearInterval(interval);
  }, [uid, activeSession]);

  // Cross-tab synchronization via storage event
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        try {
          if (e.newValue) {
            const parsed = JSON.parse(e.newValue);
            setActiveSession(parsed);
          } else {
            setActiveSession(null);
          }
        } catch {}
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  // Main countdown timer interval loop
  // Ref to track fade-out trigger so it runs once per completion cycle
  const fadeOutTriggeredRef = useRef<boolean>(false);
  // Ref to track flow milestone alerts
  const lastFlowMilestoneRef = useRef<number>(0);

  // Main countdown timer interval loop
  useEffect(() => {
    if (!activeSession) {
      setRemainingSeconds(settings.pomodoroFocusDuration * 60);
      if (typeof document !== "undefined") {
        document.title = originalTitleRef.current;
      }
      return;
    }

    const isFlowMode = activeSession.mode === "flow";

    // Realtime sync from Settings if session hasn't started ticking yet (non-flow)
    if (!isFlowMode && !activeSession.durationOverride && activeSession.elapsedSeconds === 0 && activeSession.status === "paused") {
      const phaseOverride = activeSession.phase === "focus"
        ? activeSession.focusDurationOverrideSeconds
        : activeSession.phase === "shortBreak" || activeSession.phase === "recovery"
          ? activeSession.breakDurationOverrideSeconds
          : undefined;
      const defaultSeconds = activeSession.mode === "ultradian"
        ? activeSession.phase === "focus" ? settings.ultradianFocusDuration * 60 : settings.ultradianBreakDuration * 60
        : activeSession.phase === "focus" ? settings.pomodoroFocusDuration * 60
          : activeSession.phase === "shortBreak" ? settings.pomodoroShortBreakDuration * 60
            : settings.pomodoroLongBreakDuration * 60;
      if (phaseOverride === undefined && activeSession.targetDurationSeconds !== defaultSeconds) {
        setActiveSession((prev) => (prev ? { ...prev, targetDurationSeconds: defaultSeconds } : null));
      }
    }

    if (activeSession.status !== "running") {
      fadeOutTriggeredRef.current = false;
      const displaySeconds = isFlowMode
        ? Math.round(activeSession.elapsedSeconds)
        : Math.max(0, Math.round(activeSession.targetDurationSeconds - activeSession.elapsedSeconds));
      setRemainingSeconds(displaySeconds);
      if (typeof document !== "undefined") {
        document.title = isFlowMode
          ? `(${formatDigitalTimer(displaySeconds)}) Flow State | Karmyatra`
          : `(${formatDigitalTimer(displaySeconds)}) Karmyatra Focus`;
      }
      return;
    }

    const interval = setInterval(() => {
      const now = Date.now();
      const elapsedSinceTick = (now - activeSession.lastTickAt) / 1000;
      const totalElapsed = activeSession.elapsedSeconds + elapsedSinceTick;

      if (isFlowMode) {
        const currentElapsedSec = Math.round(totalElapsed);
        setRemainingSeconds(currentElapsedSec);

        // Check optional Flow State milestone chime
        const alertIntervalMins = settings.flowAlertIntervalMinutes || 45;
        if (alertIntervalMins > 0) {
          const alertIntervalSec = alertIntervalMins * 60;
          const currentMilestone = Math.floor(currentElapsedSec / alertIntervalSec);
          if (currentMilestone > 0 && currentMilestone > lastFlowMilestoneRef.current) {
            lastFlowMilestoneRef.current = currentMilestone;
            if (settings.alertChime && settings.soundEnabled) {
              focusAudio.playChime(settings.chimePreset || "school_bell", 3);
            }
            toast.info(`Flow State Milestone: ${currentMilestone * alertIntervalMins} minutes!`);
          }
        }

        if (settings.alertTabCountdown && typeof document !== "undefined") {
          document.title = `🌊 ${formatDigitalTimer(currentElapsedSec)} Flow State | Karmyatra`;
        }
      } else {
        const rem = Math.max(0, Math.round(activeSession.targetDurationSeconds - totalElapsed));
        setRemainingSeconds(rem);

        // Smooth ambient audio fade-out when 4 seconds remain
        if (rem <= 4 && rem > 0 && !fadeOutTriggeredRef.current && soundPlaying) {
          fadeOutTriggeredRef.current = true;
          focusAudio.fadeAmbientSound(3);
        }

        // Tab countdown title
        if (settings.alertTabCountdown && typeof document !== "undefined") {
          const phaseName =
            activeSession.phase === "focus"
              ? "Focus"
              : activeSession.phase === "shortBreak"
              ? "Short Break"
              : "Break";
          document.title = `${formatDigitalTimer(rem)} ⏳ ${phaseName} | Karmyatra`;
        }

        // Check if finished
        if (rem <= 0) {
          clearInterval(interval);
          handlePhaseComplete();
        }
      }
    }, 500);

    return () => {
      clearInterval(interval);
    };
  }, [activeSession, settings, soundPlaying]);

  // Ambient sound automatic control based on playAmbientOnlyInSession setting
  useEffect(() => {
    if (settings.playAmbientOnlyInSession) {
      const isRunningFocus = activeSession?.status === "running" && activeSession?.phase === "focus";
      if (isRunningFocus && currentSound !== "none") {
        setSoundPlaying(true);
      } else {
        setSoundPlaying(false);
      }
    }
  }, [activeSession?.status, activeSession?.phase, settings.playAmbientOnlyInSession, currentSound]);

  // Audio player synchronization
  useEffect(() => {
    if (!soundPlaying || currentSound === "none") {
      focusAudio.stop();
      return;
    }

    // Check if break and should silence
    const isBreak =
      activeSession &&
      (activeSession.phase === "shortBreak" ||
        activeSession.phase === "longBreak" ||
        activeSession.phase === "recovery");

    if (isBreak && settings.soundFollowsTimer) {
      focusAudio.stop();
    } else {
      focusAudio.playSound(currentSound, settings.soundVolume);
    }
  }, [soundPlaying, currentSound, activeSession?.phase, settings.soundFollowsTimer, settings.soundVolume]);

  // Phase completion logic
  const handlePhaseComplete = useCallback(async () => {
    if (!activeSession) return;
    fadeOutTriggeredRef.current = false;

    // 1. Play configurable multi-strike chime bell (school_bell, singing_bowl, etc.)
    if (settings.alertChime && settings.soundEnabled) {
      focusAudio.playChime(settings.chimePreset || "school_bell", 3);
    }

    // 2. Desktop notification
    if (
      settings.alertSystemNotification &&
      settings.notificationsEnabled &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      try {
        const title =
          activeSession.phase === "focus"
            ? "Focus Block Complete!"
            : "Break Finished!";
        const body =
          activeSession.phase === "focus"
            ? "Great work! Time for a well-deserved rest."
            : "Break is over. Ready to dive back into deep work?";
        new Notification(title, {
          body,
          icon: "/favicon.ico",
        });
      } catch {}
    }

    const wasFocus = activeSession.phase === "focus";
    const actualSeconds = activeSession.targetDurationSeconds;

    // Create session record if focus phase completed
    if (wasFocus) {
      const sessionRecord: NewFocusSessionInput = {
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed: true,
        taskId: activeSession.taskId,
        taskTitle: activeSession.taskTitle,
        segmentId: activeSession.segmentId,
        segmentName: activeSession.segmentName,
        subject: activeSession.subject,
        categoryId: activeSession.categoryId ?? null,
        attributedDayId: activeSession.attributedDayId || getAttributedDayId(),
        notes: activeSession.notes,
        distractions: activeSession.distractions,
      };

      // Prompt for quality rating
      setPendingRatingSession(sessionRecord);
    }

    // Determine next phase
    let nextPhase: FocusPhase = "focus";
    let nextTargetSeconds = settings.pomodoroFocusDuration * 60;
    let nextRound = activeSession.round;
    let completedFocusCycles = (activeSession.completedFocusCycles ?? 0) + (wasFocus ? 1 : 0);
    let completedBreakCycles = (activeSession.completedBreakCycles ?? 0) + (wasFocus ? 0 : 1);

    if (activeSession.mode === "pomodoro") {
      if (wasFocus) {
        if (activeSession.round >= settings.pomodoroRoundsBeforeLongBreak) {
          nextPhase = "longBreak";
          nextTargetSeconds = settings.pomodoroLongBreakDuration * 60;
          nextRound = 1; // reset rounds
        } else {
          nextPhase = "shortBreak";
          nextTargetSeconds = activeSession.breakDurationOverrideSeconds ?? settings.pomodoroShortBreakDuration * 60;
          nextRound = activeSession.round + 1;
        }
      } else {
        nextPhase = "focus";
        nextTargetSeconds = activeSession.focusDurationOverrideSeconds ?? settings.pomodoroFocusDuration * 60;
        if (activeSession.phase === "longBreak") {
          completedFocusCycles = 0;
          completedBreakCycles = 0;
        }
      }
    } else {
      // Ultradian
      if (wasFocus) {
        nextPhase = "recovery";
        nextTargetSeconds = activeSession.breakDurationOverrideSeconds ?? settings.ultradianBreakDuration * 60;
      } else {
        nextPhase = "focus";
        nextTargetSeconds = activeSession.focusDurationOverrideSeconds ?? settings.ultradianFocusDuration * 60;
      }
    }

    const nextStatus = settings.autoAdvanceTimer ? "running" : "paused";
    const nextSession: ActiveFocusSession = {
      ...activeSession,
      phase: nextPhase,
      status: nextStatus,
      targetDurationSeconds: nextTargetSeconds,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
      round: nextRound,
      completedFocusCycles,
      completedBreakCycles,
      durationOverride: false,
    };

    persistActiveSession(nextSession);
  }, [activeSession, settings, persistActiveSession]);

  // User actions
  const startTimer = (mode?: FocusMode, targetMins?: number) => {
    const selectedMode = mode || activeSession?.mode || "pomodoro";
    const durationMins =
      targetMins ||
      (activeSession && activeSession.targetDurationSeconds > 0
        ? activeSession.targetDurationSeconds / 60
        : selectedMode === "ultradian"
        ? settings.ultradianFocusDuration
        : settings.pomodoroFocusDuration);

    const now = Date.now();
    const newSession: ActiveFocusSession = {
      schemaVersion: 1,
      sessionId: `sess_${now}_${Math.random().toString(36).substring(2, 7)}`,
      mode: selectedMode,
      phase: "focus",
      status: "running",
      startedAt: now,
      targetDurationSeconds: durationMins * 60,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: 1,
      completedFocusCycles: activeSession?.completedFocusCycles ?? 0,
      completedBreakCycles: activeSession?.completedBreakCycles ?? 0,
      taskId: activeSession?.taskId ?? null,
      taskTitle: activeSession?.taskTitle ?? null,
      segmentId: activeSession?.segmentId ?? null,
      segmentName: activeSession?.segmentName ?? null,
      subject: activeSession?.subject || (settings.defaultSubject as FocusSubject),
      categoryId: activeSession?.categoryId ?? null,
      attributedDayId: activeSession?.attributedDayId || getAttributedDayId(),
      notes: activeSession?.notes || "",
      distractions: activeSession?.distractions || [],
      durationOverride: activeSession?.durationOverride ?? false,
      focusDurationOverrideSeconds: activeSession?.focusDurationOverrideSeconds,
      breakDurationOverrideSeconds: activeSession?.breakDurationOverrideSeconds,
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: now,
    };

    persistActiveSession(newSession);

    // Request notification permission if not yet decided
    if (
      settings.alertSystemNotification &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission().catch(() => {});
    }
  };

  const pauseTimer = () => {
    if (!activeSession || activeSession.status !== "running") return;
    const now = Date.now();
    const elapsedSinceTick = (now - activeSession.lastTickAt) / 1000;
    const updated: ActiveFocusSession = {
      ...activeSession,
      status: "paused",
      elapsedSeconds: activeSession.elapsedSeconds + elapsedSinceTick,
      lastTickAt: now,
    };
    persistActiveSession(updated);
  };

  const resumeTimer = () => {
    if (!activeSession || activeSession.status === "running") return;
    const now = Date.now();
    const updated: ActiveFocusSession = {
      ...activeSession,
      status: "running",
      lastTickAt: now,
    };
    persistActiveSession(updated);
  };

  const setTargetDuration = (targetMins: number, breakMins?: number) => {
    if (!Number.isFinite(targetMins) || targetMins <= 0) return;
    if (breakMins !== undefined && (!Number.isFinite(breakMins) || breakMins <= 0)) return;
    const selectedMode = activeSession?.mode || "pomodoro";
    const now = Date.now();
    const base: ActiveFocusSession = activeSession ?? {
      schemaVersion: 1,
      sessionId: `sess_${now}_${Math.random().toString(36).substring(2, 7)}`,
      mode: selectedMode,
      phase: "focus",
      status: "paused",
      startedAt: now,
      targetDurationSeconds: targetMins * 60,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: 1,
      completedFocusCycles: 0,
      completedBreakCycles: 0,
      taskId: null,
      taskTitle: null,
      segmentId: null,
      segmentName: null,
      subject: settings.defaultSubject as FocusSubject,
      notes: "",
      distractions: [],
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: now,
    };
    const updated: ActiveFocusSession = {
      ...base,
      targetDurationSeconds: targetMins * 60,
      elapsedSeconds: 0,
      lastTickAt: now,
      status: "paused",
      durationOverride: true,
      focusDurationOverrideSeconds: base.mode === "flow" ? undefined : targetMins * 60,
      breakDurationOverrideSeconds: breakMins === undefined ? base.breakDurationOverrideSeconds : breakMins * 60,
    };
    persistActiveSession(updated);
    setRemainingSeconds(targetMins * 60);
  };

  const restartPhase = () => {
    if (!activeSession) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
    };
    persistActiveSession(updated);
    setRemainingSeconds(activeSession.targetDurationSeconds);
  };

  const addFiveMinutes = () => {
    if (!activeSession) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      targetDurationSeconds: activeSession.targetDurationSeconds + 300,
    };
    persistActiveSession(updated);
    setRemainingSeconds((prev) => prev + 300);
    toast.success("+5 minutes added to timer");
  };

  const skipPhase = () => {
    if (!activeSession || activeSession.mode === "flow") return;
    const wasFocus = activeSession.phase === "focus";
    const now = Date.now();
    const elapsedSinceTick =
      activeSession.status === "running" ? (now - activeSession.lastTickAt) / 1000 : 0;
    const actualSeconds = Math.round(activeSession.elapsedSeconds + elapsedSinceTick);

    // If skipping a focus phase and exceeded min duration, prompt rating & log
    if (wasFocus && actualSeconds >= settings.minSessionDurationSeconds) {
      const record: NewFocusSessionInput = {
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed: false, // skipped early
        taskId: activeSession.taskId,
        taskTitle: activeSession.taskTitle,
        segmentId: activeSession.segmentId,
        segmentName: activeSession.segmentName,
        subject: activeSession.subject,
        categoryId: activeSession.categoryId ?? null,
        attributedDayId: activeSession.attributedDayId || getAttributedDayId(),
        notes: activeSession.notes,
        distractions: activeSession.distractions,
      };
      setPendingRatingSession(record);
    }

    // Switch to the next phase and keep cycle counts aligned with natural completion.
    let nextPhase: FocusPhase = "focus";
    let nextTargetSeconds = settings.pomodoroFocusDuration * 60;
    let nextRound = activeSession.round;
    let completedFocusCycles = (activeSession.completedFocusCycles ?? 0) + (wasFocus ? 1 : 0);
    let completedBreakCycles = (activeSession.completedBreakCycles ?? 0) + (wasFocus ? 0 : 1);
    if (activeSession.mode === "pomodoro") {
      if (wasFocus) {
        if (activeSession.round >= settings.pomodoroRoundsBeforeLongBreak) {
          nextPhase = "longBreak";
          nextTargetSeconds = settings.pomodoroLongBreakDuration * 60;
          nextRound = 1;
        } else {
          nextPhase = "shortBreak";
          nextTargetSeconds = activeSession.breakDurationOverrideSeconds ?? settings.pomodoroShortBreakDuration * 60;
          nextRound = activeSession.round + 1;
        }
      } else {
        nextPhase = "focus";
        nextTargetSeconds = activeSession.focusDurationOverrideSeconds ?? settings.pomodoroFocusDuration * 60;
        if (activeSession.phase === "longBreak") {
          nextRound = 1;
          completedFocusCycles = 0;
          completedBreakCycles = 0;
        }
      }
    } else {
      if (wasFocus) {
        nextPhase = "recovery";
        nextTargetSeconds = activeSession.breakDurationOverrideSeconds ?? settings.ultradianBreakDuration * 60;
      } else {
        nextPhase = "focus";
        nextTargetSeconds = activeSession.focusDurationOverrideSeconds ?? settings.ultradianFocusDuration * 60;
      }
    }

    const updated: ActiveFocusSession = {
      ...activeSession,
      phase: nextPhase,
      status: activeSession.status,
      targetDurationSeconds: nextTargetSeconds,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: nextRound,
      completedFocusCycles,
      completedBreakCycles,
    };
    persistActiveSession(updated);
  };

  const endEarly = () => {
    if (!activeSession) return;
    const now = Date.now();
    const elapsedSinceTick =
      activeSession.status === "running" ? (now - activeSession.lastTickAt) / 1000 : 0;
    const actualSeconds = Math.round(activeSession.elapsedSeconds + elapsedSinceTick);

    // Check minimum duration
    if (
      activeSession.phase === "focus" &&
      actualSeconds >= settings.minSessionDurationSeconds
    ) {
      const record: NewFocusSessionInput = {
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed: false,
        taskId: activeSession.taskId,
        taskTitle: activeSession.taskTitle,
        segmentId: activeSession.segmentId,
        segmentName: activeSession.segmentName,
        subject: activeSession.subject,
        categoryId: activeSession.categoryId ?? null,
        attributedDayId: activeSession.attributedDayId || getAttributedDayId(),
        notes: activeSession.notes,
        distractions: activeSession.distractions,
      };
      setPendingRatingSession(record);
    } else if (activeSession.phase === "focus") {
      toast.info(
        `Session under ${settings.minSessionDurationSeconds}s was not recorded.`
      );
    }

    // Clear active session
    persistActiveSession(null);
    if (uid) {
      const activeDocRef = doc(db, "users", uid, "focusActive", "current");
      deleteDoc(activeDocRef).catch(() => {});
    }
  };

  const switchMode = (newMode: FocusMode) => {
    const now = Date.now();

    if (!activeSession) {
      const targetMins =
        newMode === "flow"
          ? 0
          : newMode === "ultradian"
          ? settings.ultradianFocusDuration
          : settings.pomodoroFocusDuration;

      const fresh: ActiveFocusSession = {
        schemaVersion: 1,
        sessionId: `sess_${now}_${Math.random().toString(36).substring(2, 7)}`,
        mode: newMode,
        phase: "focus",
        status: "paused",
        startedAt: now,
        targetDurationSeconds: targetMins * 60,
        elapsedSeconds: 0,
        lastTickAt: now,
        round: 1,
        completedFocusCycles: 0,
        completedBreakCycles: 0,
        taskId: null,
        taskTitle: null,
        segmentId: null,
        segmentName: null,
        subject: settings.defaultSubject as FocusSubject,
        categoryId: null,
        attributedDayId: getAttributedDayId(),
        notes: "",
        distractions: [],
        deviceId: CLIENT_DEVICE_ID,
        deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
        lastHeartbeat: now,
      };
      persistActiveSession(fresh);
      toast.info(`Switched to ${newMode === "flow" ? "Flow State" : newMode} mode`);
      return;
    }

    if (activeSession.mode === newMode) return;

    // If session has elapsed focus time, record it before switching
    const elapsedSinceTick =
      activeSession.status === "running" ? (now - activeSession.lastTickAt) / 1000 : 0;
    const actualSeconds = Math.round(activeSession.elapsedSeconds + elapsedSinceTick);

    if (
      activeSession.phase === "focus" &&
      actualSeconds >= settings.minSessionDurationSeconds
    ) {
      const record: NewFocusSessionInput = {
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed: false,
        taskId: activeSession.taskId,
        taskTitle: activeSession.taskTitle,
        segmentId: activeSession.segmentId,
        segmentName: activeSession.segmentName,
        subject: activeSession.subject,
        categoryId: activeSession.categoryId ?? null,
        attributedDayId: activeSession.attributedDayId || getAttributedDayId(),
        notes: activeSession.notes,
        distractions: activeSession.distractions,
      };
      setPendingRatingSession(record);
      toast.info(`Saved ${Math.round(actualSeconds / 60)}m from prior mode.`);
    }

    const targetMins =
      newMode === "flow"
        ? 0
        : newMode === "ultradian"
        ? settings.ultradianFocusDuration
        : settings.pomodoroFocusDuration;

    const next: ActiveFocusSession = {
      ...activeSession,
      mode: newMode,
      phase: "focus",
      status: "paused",
      targetDurationSeconds: targetMins * 60,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: 1,
      completedFocusCycles: 0,
      completedBreakCycles: 0,
      durationOverride: false,
      focusDurationOverrideSeconds: undefined,
      breakDurationOverrideSeconds: undefined,
    };
    persistActiveSession(next);
  };

  const setLinkedTask = (
    taskId: string | null,
    taskTitle: string | null,
    segmentId: string | null = null,
    segmentName: string | null = null,
    categoryId: string | null = null
  ) => {
    const base: ActiveFocusSession = activeSession ?? {
      schemaVersion: 1,
      sessionId: `sess_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      mode: "pomodoro",
      phase: "focus",
      status: "paused",
      startedAt: Date.now(),
      targetDurationSeconds: settings.pomodoroFocusDuration * 60,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
      round: 1,
      completedFocusCycles: 0,
      completedBreakCycles: 0,
      taskId: null,
      taskTitle: null,
      segmentId: null,
      segmentName: null,
      subject: settings.defaultSubject as FocusSubject,
      categoryId: null,
      attributedDayId: getAttributedDayId(),
      notes: "",
      distractions: [],
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: Date.now(),
    };
    const updated: ActiveFocusSession = {
      ...base,
      taskId,
      taskTitle,
      segmentId,
      segmentName,
      ...(categoryId !== undefined ? { categoryId } : {}),
    };
    persistActiveSession(updated);
    toast.success(taskId ? `Linked to "${taskTitle}"` : "Task unlinked");
  };

  const setCategory = (categoryId: string | null) => {
    if (!activeSession) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      categoryId,
    };
    persistActiveSession(updated);
  };

  const setSubject = (subject: FocusSubject | null) => {
    if (!activeSession) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      subject,
    };
    persistActiveSession(updated);
  };

  const updateNotes = (notes: string) => {
    if (!activeSession) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      notes,
    };
    persistActiveSession(updated);
  };

  const addDistraction = (thought: string) => {
    if (!activeSession || !thought.trim()) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      distractions: [...(activeSession.distractions || []), thought.trim()],
    };
    persistActiveSession(updated);
    toast.success("Thought parked! Keep focusing.");
  };

  const removeDistraction = (idx: number) => {
    if (!activeSession || !activeSession.distractions) return;
    const list = [...activeSession.distractions];
    list.splice(idx, 1);
    const updated: ActiveFocusSession = {
      ...activeSession,
      distractions: list,
    };
    persistActiveSession(updated);
  };

  // Conflict resolution
  const resolveConflictOverride = () => {
    setRemoteConflict(null);
    if (activeSession) {
      persistActiveSession({
        ...activeSession,
        deviceId: CLIENT_DEVICE_ID,
        lastHeartbeat: Date.now(),
      });
    }
  };

  const resolveConflictAdoptRemote = () => {
    if (remoteConflict) {
      persistActiveSession(remoteConflict);
      setRemoteConflict(null);
    }
  };

  return {
    activeSession,
    remainingSeconds,
    currentSound,
    soundPlaying,
    pendingRatingSession,
    remoteConflict,
    setCurrentSound,
    setSoundPlaying,
    startTimer,
    pauseTimer,
    resumeTimer,
    setTargetDuration,
    restartPhase,
    addFiveMinutes,
    skipPhase,
    endEarly,
    switchMode,
    setLinkedTask,
    setSubject,
    setCategory,
    updateNotes,
    addDistraction,
    removeDistraction,
    setPendingRatingSession,
    resolveConflictOverride,
    resolveConflictAdoptRemote,
  };
}
