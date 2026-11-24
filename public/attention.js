/* Native alarm controls are isolated from the main renderer and its account state. */
(() => {
  "use strict";

  const heading = document.getElementById("heading");
  const status = document.getElementById("status");
  const list = document.getElementById("alerts");
  const collapse = document.getElementById("collapse");
  const stopAll = document.getElementById("stop-all");
  const clock = document.getElementById("clock");
  const date = document.getElementById("date");
  const api = window.__TAURI__;
  const cards = new Map();
  const clockFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const dateFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
  const categoryLabels = {
    focus: "Focus timer",
    cycleBreak: "Session break",
    breakCountdown: "Break timer",
    breakReminder: "Break timer",
    flow: "Flow timer",
    task: "Task reminder",
    calendar: "Calendar reminder",
    routine: "Routine reminder",
    maintenance: "Workspace reminder",
  };
  let clockTimer;
  let breakTimer;
  let unlisten;
  let pending = false;
  let disposed = false;
  let version = 0;

  function updateClock() {
    clearTimeout(clockTimer);
    const now = new Date();
    clock.dateTime = now.toISOString();
    clock.textContent = clockFormat.format(now);
    date.textContent = dateFormat.format(now);
    if (!document.hidden) clockTimer = setTimeout(updateClock, 60_000 - (now.getTime() % 60_000));
  }

  function updateBreakClocks() {
    clearTimeout(breakTimer);
    if (document.hidden) return;
    const now = Date.now();
    let delay = Infinity;
    for (const { element } of cards.values()) {
      const clock = element.querySelector("[data-break-deadline]");
      if (!clock) continue;
      const deadline = Number(clock.dataset.breakDeadline);
      const elapsed = Math.max(0, now - deadline);
      const seconds = Math.floor(elapsed / 1000);
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor(seconds / 60) % 60;
      const pad = value => String(value).padStart(2, "0");
      const overtimeDisplay = `${hours ? `${hours}:` : ""}${pad(minutes)}:${pad(seconds % 60)}`;
      const planned = Number(clock.dataset.breakDurationSeconds);
      const plannedHours = Math.floor(planned / 3600);
      const plannedDisplay = `${plannedHours ? `${plannedHours}:` : ""}${pad(Math.floor(planned / 60) % 60)}:${pad(planned % 60)}`;
      const display = Number.isSafeInteger(planned) && planned > 0 ? `${plannedDisplay} + ${overtimeDisplay}` : `+${overtimeDisplay}`;
      if (clock.textContent !== display) clock.textContent = display;
      delay = Math.min(delay, 1000 - elapsed % 1000);
    }
    if (Number.isFinite(delay)) breakTimer = setTimeout(updateBreakClocks, delay);
  }

  function report(message = "", tone = "") {
    status.textContent = message;
    status.dataset.tone = tone;
  }

  function compact() {
    const collapsed = document.body.classList.toggle("compact");
    collapse.textContent = collapsed ? "Show details" : "Collapse details";
    collapse.setAttribute("aria-expanded", String(!collapsed));
    cards.forEach(({ element }) => {
      element.querySelector(".detail").hidden = collapsed;
    });
  }

  collapse.addEventListener("click", compact);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented && document.activeElement?.tagName !== "SELECT" &&
        !collapse.hidden && !document.body.classList.contains("compact")) compact();
  });

  function setPending(value) {
    pending = value;
    stopAll.disabled = value;
    list.querySelectorAll("button, select").forEach((control) => { control.disabled = value; });
  }

  async function act(command, alert, minutes) {
    if (pending) return;
    const focused = document.activeElement;
    const snoozing = command === "snooze_attention";
    setPending(true);
    report(snoozing ? "Snoozing on this device…" : "Stopping alarm on this device…");
    try {
      await api.core.invoke(command, alert ? { namespace: alert.namespace, id: alert.id, ...(minutes ? { minutes } : {}) } : {});
      report(snoozing ? "Snoozed on this device." : "Alarm stopped on this device.");
    } catch (error) {
      report(`Could not update this alarm. ${String(error)}`, "error");
    } finally {
      setPending(false);
      await refresh(focused, true);
    }
  }

  stopAll.addEventListener("click", () => void act("stop_all_attention"));

  function contextDetails(timerContext) {
    if (!timerContext) return null;
    const facts = [
      ["Focus cycles", timerContext.focusCycles],
      ["Break cycles", timerContext.breakCycles],
      ["Task", timerContext.taskTitle],
    ];
    const context = document.createElement("dl");
    context.className = "context";
    for (const [label, value] of facts) {
      if (value == null || value === "") continue;
      const entry = document.createElement("div");
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = String(value);
      entry.append(term, description);
      context.append(entry);
    }
    return context.childElementCount ? context : null;
  }

  function card(alert, snoozeAvailable) {
    const article = document.createElement("article");
    article.className = "alert";
    const label = document.createElement("p");
    label.className = "alert-label";
    label.textContent = Object.hasOwn(categoryLabels, alert.category) ? categoryLabels[alert.category] : "Alarm";
    const title = document.createElement("h2");
    title.textContent = alert.title;
    const detail = document.createElement("div");
    detail.className = "detail";
    detail.hidden = document.body.classList.contains("compact");
    if (alert.body) {
      const body = document.createElement("p");
      body.className = "description";
      body.textContent = alert.body;
      detail.append(body);
    }
    const context = contextDetails(alert.timerContext);
    if (context) detail.append(context);
    const scheduled = new Date(alert.fireAt);
    if (Number.isFinite(scheduled.getTime())) {
      const time = document.createElement("time");
      time.className = "scheduled";
      time.dateTime = scheduled.toISOString();
      time.textContent = `Scheduled ${clockFormat.format(scheduled)}`;
      detail.append(time);
    }

    const actions = document.createElement("div");
    actions.className = "actions";
    const stop = document.createElement("button");
    stop.type = "button";
    stop.className = "stop";
    stop.textContent = "Stop alarm";
    stop.setAttribute("aria-label", `Stop alarm: ${alert.title}`);
    stop.addEventListener("click", () => void act("acknowledge_attention", alert));
    actions.append(stop);
    if (snoozeAvailable) {
      const snooze = document.createElement("button");
      snooze.type = "button";
      snooze.textContent = "Snooze";
      snooze.setAttribute("aria-label", `Snooze: ${alert.title}`);
      const duration = document.createElement("select");
      duration.setAttribute("aria-label", `Snooze duration for ${alert.title}`);
      for (const minutes of [1, 5, 10, 15, 30, 60]) {
        const option = document.createElement("option");
        option.value = String(minutes);
        option.textContent = `${minutes} min`;
        option.selected = minutes === 5;
        duration.append(option);
      }
      snooze.addEventListener("click", () => void act("snooze_attention", alert, Number(duration.value)));
      actions.append(snooze, duration);
    }
    article.append(label, title);
    if (Number.isSafeInteger(alert.timerContext?.breakDeadline)) {
      const overtime = document.createElement("time");
      overtime.dataset.breakDeadline = String(alert.timerContext.breakDeadline);
      if (Number.isSafeInteger(alert.timerContext.breakDurationSeconds)) overtime.dataset.breakDurationSeconds = String(alert.timerContext.breakDurationSeconds);
      overtime.className = "break-overtime";
      overtime.setAttribute("role", "timer");
      overtime.setAttribute("aria-label", "Break overtime");
      article.append(overtime);
    }
    article.append(detail, actions);
    return article;
  }

  function renderAlarms(alerts, snoozeAvailable) {
    const entries = alerts.map((alert) => [JSON.stringify([alert.namespace, alert.id]), alert]);
    const keys = new Set(entries.map(([key]) => key));
    cards.forEach(({ element }, key) => {
      if (keys.has(key)) return;
      element.remove();
      cards.delete(key);
    });
    let previous = null;
    for (const [key, alert] of entries) {
      const signature = JSON.stringify([alert.title, alert.body, alert.category, alert.fireAt, alert.timerContext, snoozeAvailable]);
      let item = cards.get(key);
      if (item?.signature !== signature) {
        const element = card(alert, snoozeAvailable);
        const minutes = item?.element.querySelector("select")?.value;
        if (minutes && snoozeAvailable) element.querySelector("select").value = minutes;
        item?.element.remove();
        item = { signature, element };
        cards.set(key, item);
      }
      const expected = previous ? previous.nextElementSibling : list.firstElementChild;
      if (item.element !== expected) list.insertBefore(item.element, expected);
      previous = item.element;
    }
    updateBreakClocks();
    stopAll.hidden = alerts.length < 2;
    collapse.hidden = alerts.length === 0;
  }

  async function refresh(focused = document.activeElement, preserveStatus = false) {
    const requestVersion = ++version;
    const restoreFocus = list.contains(focused) || focused === stopAll;
    try {
      const { alerts, snoozeAvailable } = await api.core.invoke("read_active_attention");
      if (disposed || requestVersion !== version) return;
      renderAlarms(alerts, snoozeAvailable);
      list.toggleAttribute("data-single", alerts.length === 1);
      heading.textContent = alerts.length === 1 ? alerts[0].title : "Active alarms";
      if (!preserveStatus) {
        if (alerts.length === 0) report("No active alarms on this device.");
        else if (alerts.length === 1) report("Active on this device.");
        else report(`${alerts.length} alarms on this device.`);
      }
      if (restoreFocus && document.activeElement === document.body) {
        const target = list.contains(focused) ? focused : list.querySelector("button.stop");
        target?.focus({ preventScroll: true });
      }
    } catch (error) {
      if (disposed || requestVersion !== version) return;
      report(`Alarm controls need attention. ${String(error)}`, "error");
    }
  }

  async function start() {
    if (!api?.core?.invoke || !api?.event?.listen) {
      report("Open this alarm window from the karmyatra. desktop app.");
      return;
    }
    // Listen before reading so changes during startup are picked up.
    unlisten = await api.event.listen("desktop:attention-changed", () => { if (!pending) void refresh(); });
    if (disposed) { unlisten(); return; }
    await refresh();
  }

  document.addEventListener("visibilitychange", updateClock);
  document.addEventListener("visibilitychange", updateBreakClocks);
  window.addEventListener("pagehide", () => {
    disposed = true;
    version += 1;
    clearTimeout(clockTimer);
    clearTimeout(breakTimer);
    document.removeEventListener("visibilitychange", updateBreakClocks);
    document.removeEventListener("visibilitychange", updateClock);
    unlisten?.();
  });
  updateClock();
  void start().catch((error) => {
    if (!disposed) report(`Alarm controls are unavailable. ${String(error)}`, "error");
  });
})();
