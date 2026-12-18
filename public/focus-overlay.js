/* Lightweight Tauri focus overlay window controller (replaces React/Firebase second WebView). */
(() => {
  "use strict";

  const shell = document.getElementById("shell");
  const pill = document.getElementById("pill");
  const dot = document.getElementById("dot");
  const popoverDot = document.getElementById("popover-dot");
  const phaseEl = document.getElementById("phase");
  const taskSepEl = document.getElementById("task-sep");
  const taskEl = document.getElementById("task");
  const clockEl = document.getElementById("clock");
  const popover = document.getElementById("popover");
  const popoverPhaseEl = document.getElementById("popover-phase");
  const popoverStateEl = document.getElementById("popover-state");
  const popoverTaskEl = document.getElementById("popover-task");
  const toggleBtn = document.getElementById("toggle");
  const playIcon = document.getElementById("toggle-icon-play");
  const pauseIcon = document.getElementById("toggle-icon-pause");
  const stopIcon = document.getElementById("toggle-icon-stop");
  const menuBtn = document.getElementById("menu-btn");
  const menuIconOpen = document.getElementById("menu-icon-open");
  const menuIconClose = document.getElementById("menu-icon-close");
  const openWorkspaceBtn = document.getElementById("open-workspace");
  const skipBtn = document.getElementById("skip");
  const skipLabel = document.getElementById("skip-label");
  const pinBtn = document.getElementById("pin");
  const pinLabel = document.getElementById("pin-label");
  const pinIconOn = document.getElementById("pin-icon-on");
  const pinIconOff = document.getElementById("pin-icon-off");
  const closeBtn = document.getElementById("close");

  const api = window.__TAURI__;
  let snapshot = readInitialSnapshot();
  let pinned = false;
  let alwaysOnTopSupported = true;
  let menuOpen = false;
  let menuPending = false;
  let tickTimer = null;
  let unlisten = null;
  let disposed = false;

  function applyTheme(theme) {
    if (theme === "dark" || theme === "light") {
      document.documentElement.dataset.theme = theme;
      return;
    }
    try {
      const saved = localStorage.getItem("theme");
      if (saved === "light") {
        document.documentElement.dataset.theme = "light";
      } else if (saved && saved !== "system") {
        document.documentElement.dataset.theme = /dark|midnight|eclipse|void|obsidian|carbon|noir/i.test(saved) ? "dark" : "";
      } else {
        document.documentElement.dataset.theme = "";
      }
    } catch {
      /* Default system color-scheme applies. */
    }
  }

  function safeParse(raw) {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function readInitialSnapshot() {
    let uid = "";
    let activeSession = null;
    let chill = null;
    try {
      uid = localStorage.getItem("lumina:cachedUid") || "";
      if (uid) {
        activeSession = safeParse(localStorage.getItem(`lumina:focusActiveSession:${uid}`));
        chill = safeParse(localStorage.getItem(`karmyatra:chill-active:${uid}`));
      }
    } catch {
      /* Main window pushes fresh snapshot once connected. */
    }
    return {
      uid,
      focusBlocked: false,
      activeSession,
      chill,
      theme: null,
    };
  }

  function formatDigitalTimer(seconds) {
    const safeSec = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(safeSec / 60);
    const secs = safeSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function formatChillClock(seconds) {
    const safeSec = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(safeSec / 3600);
    const minutes = Math.floor(safeSec / 60) % 60;
    const pad = (value) => String(value).padStart(2, "0");
    return hours ? `${hours}:${pad(minutes)}:${pad(safeSec % 60)}` : `${pad(minutes)}:${pad(safeSec % 60)}`;
  }

  function getSessionClockText(session, now) {
    if (!session) return "25:00";
    const baseElapsed = Number.isFinite(session.elapsedSeconds) ? session.elapsedSeconds : 0;
    const extra = session.status === "running" && Number.isFinite(session.lastTickAt)
      ? Math.max(0, now - session.lastTickAt) / 1000
      : 0;
    const elapsed = baseElapsed + extra;
    const target = Number.isFinite(session.targetDurationSeconds) ? session.targetDurationSeconds : 0;
    const seconds = session.phase === "focus"
      ? Math.round(elapsed)
      : Math.max(0, Math.ceil(target - elapsed));
    return formatDigitalTimer(seconds);
  }

  function getChillClockText(chill, now) {
    const deadline = chill.mode === "countdown" && chill.durationSeconds
      ? chill.startedAt + chill.durationSeconds * 1000
      : null;
    if (deadline === null) {
      return formatChillClock(Math.max(0, Math.floor((now - chill.startedAt) / 1000)));
    }
    if (now < deadline) {
      return formatChillClock(Math.ceil((deadline - now) / 1000));
    }
    const overtime = Math.max(0, Math.floor((now - deadline) / 1000));
    return Number.isFinite(chill.durationSeconds)
      ? `${formatChillClock(chill.durationSeconds)} + ${formatChillClock(overtime)}`
      : `+${formatChillClock(overtime)}`;
  }

  function phaseLabel(session) {
    switch (session?.phase) {
      case "focus":
        return "Focus";
      case "shortBreak":
        return "Short Break";
      case "longBreak":
        return "Long Break";
      case "recovery":
        return "Recovery";
      default:
        return "Ready";
    }
  }

  function renderClock() {
    const now = Date.now();
    const { activeSession, chill } = snapshot;
    const next = chill ? getChillClockText(chill, now) : getSessionClockText(activeSession, now);
    if (clockEl.textContent !== next) clockEl.textContent = next;
  }

  function scheduleTick() {
    clearTimeout(tickTimer);
    tickTimer = null;
    if (disposed || document.hidden) return;
    const { activeSession, chill } = snapshot;
    if (chill || activeSession?.status === "running") {
      tickTimer = setTimeout(() => {
        renderClock();
        scheduleTick();
      }, 1000 - (Date.now() % 1000));
    }
  }

  function render() {
    const { activeSession, chill, focusBlocked, theme } = snapshot;
    applyTheme(theme);

    const isBreak = Boolean(chill);
    const isRunning = activeSession?.status === "running";
    const isPaused = activeSession?.status === "paused";
    const isFlow = activeSession?.mode === "flow";

    const dotState = isBreak ? "break" : isRunning ? "running" : "paused";
    const phaseText = isBreak ? "Break" : phaseLabel(activeSession);
    const stateText = isBreak ? "Active break" : isRunning ? "Running" : isPaused ? "Paused" : "Standby";

    pill.setAttribute("aria-label", isBreak ? "Pinned Break capsule" : "Pinned focus capsule");
    dot.dataset.state = dotState;
    popoverDot.dataset.state = dotState;
    phaseEl.textContent = phaseText;
    popoverPhaseEl.textContent = phaseText;
    popoverStateEl.textContent = stateText;

    const taskTitle = isBreak
      ? ""
      : activeSession?.taskTitle || activeSession?.focusHabit?.name || "";

    taskEl.textContent = taskTitle;
    taskEl.hidden = !taskTitle;
    taskSepEl.hidden = !taskTitle;
    popoverTaskEl.textContent = isBreak
      ? "Take a breath away from tasks"
      : taskTitle || (activeSession?.phase === "focus" ? "Unattached focus · Uncategorized" : "No task linked yet · Ready to start");

    toggleBtn.disabled = !isBreak && (Boolean(focusBlocked) || Boolean(activeSession?.reviewHold));
    toggleBtn.setAttribute(
      "aria-label",
      isBreak ? "End Break" : isRunning ? "Pause focus timer" : "Start or resume focus timer",
    );
    toggleBtn.title = isBreak ? "End Break" : isRunning ? "Pause" : "Start or resume";
    playIcon.hidden = isBreak || isRunning;
    pauseIcon.hidden = isBreak || !isRunning;
    stopIcon.hidden = !isBreak;

    const showSkip = Boolean(activeSession && !isBreak);
    skipBtn.hidden = !showSkip;
    skipBtn.disabled = !showSkip || Boolean(focusBlocked) || isFlow;
    skipLabel.textContent = isFlow ? "Skip unavailable in Flow" : "Skip current phase";

    pinBtn.disabled = !alwaysOnTopSupported;
    pinBtn.dataset.active = String(pinned);
    pinLabel.textContent = !alwaysOnTopSupported
      ? "Pinning set by compositor"
      : pinned
        ? "Pinned above other apps"
        : "Keep above other apps";
    pinBtn.title = !alwaysOnTopSupported
      ? "Wayland compositors manage floating window pinning"
      : "";
    pinIconOn.hidden = !pinned;
    pinIconOff.hidden = pinned;

    shell.dataset.open = String(menuOpen);
    popover.hidden = !menuOpen;
    menuBtn.setAttribute("aria-expanded", String(menuOpen));
    menuBtn.setAttribute("aria-label", menuOpen ? "Close focus capsule menu" : "Open focus capsule menu");
    menuBtn.title = menuOpen ? "Close menu" : "More options";
    menuIconOpen.hidden = menuOpen;
    menuIconClose.hidden = !menuOpen;

    renderClock();
    scheduleTick();
  }

  async function setMenuExpanded(nextOpen) {
    if (menuPending || menuOpen === nextOpen) return;
    menuPending = true;
    try {
      if (api?.core?.invoke) {
        const res = await api.core.invoke("set_focus_overlay_expanded", { expanded: nextOpen });
        if (res?.direction) shell.dataset.direction = res.direction;
        menuOpen = Boolean(res?.expanded);
      } else {
        menuOpen = nextOpen;
      }
      render();
    } catch {
      menuOpen = nextOpen;
      render();
    } finally {
      menuPending = false;
    }
  }

  async function togglePinned() {
    if (!alwaysOnTopSupported || !api?.core?.invoke) return;
    try {
      const status = await api.core.invoke("set_focus_overlay_pinned", { pinned: !pinned });
      pinned = Boolean(status?.pinned);
      render();
    } catch {
      /* Ignore desktop window-manager restrictions. */
    }
  }

  async function hideOverlay() {
    if (!api?.core?.invoke) return;
    try {
      await api.core.invoke("hide_focus_overlay");
    } catch {
      /* Ignore hide failures if already closing. */
    }
  }

  function sendAction(action) {
    if (!api?.event?.emitTo) return;
    void api.event.emitTo("main", "desktop:focus-overlay-action", action).catch(() => {});
  }

  toggleBtn.addEventListener("click", () => {
    if (snapshot.chill) {
      if (api?.event?.emitTo && snapshot.uid) {
        void api.event.emitTo("main", "desktop:focus-overlay-end-break", {
          uid: snapshot.uid,
          id: snapshot.chill.id,
        }).catch(() => {});
      }
      return;
    }
    sendAction("toggle");
  });

  menuBtn.addEventListener("click", () => {
    void setMenuExpanded(!menuOpen);
  });

  openWorkspaceBtn.addEventListener("click", async () => {
    await setMenuExpanded(false);
    if (!api?.core?.invoke) return;
    const route = snapshot.chill ? "/focus?tab=break" : "/focus";
    void api.core.invoke("open_focus_workspace_from_overlay", { route }).catch(() => {});
  });

  skipBtn.addEventListener("click", () => {
    sendAction("skip");
    void setMenuExpanded(false);
  });

  pinBtn.addEventListener("click", () => {
    void togglePinned();
  });

  closeBtn.addEventListener("click", () => {
    void hideOverlay();
  });

  pill.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest("button")) return;
    if (menuOpen) {
      void setMenuExpanded(false);
      return;
    }
    const current = api?.window?.getCurrentWindow?.();
    if (current?.startDragging) {
      void current.startDragging().catch(() => {});
    }
  });

  document.addEventListener("pointerdown", (event) => {
    if (!menuOpen) return;
    const target = event.target;
    if (target instanceof Node && (pill.contains(target) || popover.contains(target))) return;
    void setMenuExpanded(false);
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuOpen) {
      void setMenuExpanded(false);
    }
  });

  window.addEventListener("blur", () => {
    if (menuOpen) void setMenuExpanded(false);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      renderClock();
      scheduleTick();
    } else {
      clearTimeout(tickTimer);
      tickTimer = null;
    }
  });

  window.addEventListener("pagehide", () => {
    disposed = true;
    clearTimeout(tickTimer);
    tickTimer = null;
    unlisten?.();
    unlisten = null;
  });

  async function connect() {
    applyTheme(null);
    render();
    if (!api?.core?.invoke || !api?.event?.listen) return;
    try {
      unlisten = await api.event.listen("desktop:focus-snapshot", (event) => {
        if (disposed || !event?.payload) return;
        snapshot = event.payload;
        render();
      });
      if (disposed) {
        unlisten();
        unlisten = null;
        return;
      }
      if (api.event?.emitTo) {
        void api.event.emitTo("main", "desktop:focus-overlay-request-snapshot").catch(() => {});
      }
      const status = await api.core.invoke("get_focus_overlay_status");
      if (!disposed && status) {
        pinned = Boolean(status.pinned);
        alwaysOnTopSupported = status.alwaysOnTopSupported !== false;
        render();
      }
    } catch {
      /* Initial localStorage snapshot remains visible. */
    }
  }

  void connect();
})();
