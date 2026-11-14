/* A deliberately isolated native controller: no authentication, timer, schedule,
   navigation, remote content, or shared application bootstrap runs here. */
(() => {
  "use strict";
  const status = document.getElementById("status");
  const list = document.getElementById("alerts");
  const collapse = document.getElementById("collapse");
  const stopAll = document.getElementById("stop-all");
  const api = window.__TAURI__;
  let unlisten;
  let pending = false;
  let disposed = false;
  let version = 0;

  function compact() {
    const collapsed = document.body.classList.toggle("compact");
    collapse.textContent = collapsed ? "Show details" : "Collapse details";
    collapse.setAttribute("aria-expanded", String(!collapsed));
  }
  collapse.addEventListener("click", compact);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !document.body.classList.contains("compact")) compact();
  });

  async function act(command, alert, minutes) {
    if (pending) return;
    pending = true;
    list.querySelectorAll("button,select").forEach((control) => { control.disabled = true; });
    status.textContent = command === "snooze_attention" ? "Snoozing on this device…" : "Stopping alarm on this device…";
    try {
      await api.core.invoke(command, alert ? { namespace: alert.namespace, id: alert.id, ...(minutes ? { minutes } : {}) } : {});
      status.textContent = command === "snooze_attention" ? "Snoozed on this device." : "Alarm stopped on this device.";
    } catch (error) {
      status.textContent = `Could not update this alarm. ${String(error)}`;
    } finally {
      pending = false;
      await refresh();
    }
  }
  stopAll.addEventListener("click", () => void act("stop_all_attention"));

  function card(alert, snoozeAvailable) {
    const article = document.createElement("article");
    article.className = "alert";
    const heading = document.createElement("h2");
    heading.textContent = alert.title;
    const body = document.createElement("p");
    body.className = "body";
    body.textContent = alert.body;
    const time = document.createElement("time");
    const scheduled = new Date(alert.fireAt);
    if (Number.isFinite(scheduled.getTime())) {
      time.dateTime = scheduled.toISOString();
      time.textContent = `Scheduled ${scheduled.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
    }
    const actions = document.createElement("div");
    actions.className = "actions";
    const stop = document.createElement("button");
    stop.type = "button";
    stop.className = "stop";
    stop.textContent = "Stop alarm";
    stop.addEventListener("click", () => void act("acknowledge_attention", alert));
    actions.append(stop);
    if (snoozeAvailable) {
      const duration = document.createElement("select");
      duration.setAttribute("aria-label", `Snooze duration for ${alert.title}`);
      for (const minutes of [1, 5, 10, 15, 30, 60]) {
        const option = document.createElement("option");
        option.value = String(minutes);
        option.textContent = `${minutes} min`;
        option.selected = minutes === 5;
        duration.append(option);
      }
      const snooze = document.createElement("button");
      snooze.type = "button";
      snooze.textContent = "Snooze";
      snooze.addEventListener("click", () => void act("snooze_attention", alert, Number(duration.value)));
      actions.append(snooze, duration);
    }
    article.append(heading, body, time, actions);
    return article;
  }

  async function refresh() {
    const requestVersion = ++version;
    const focused = document.activeElement;
    const restoreFocus = list.contains(focused);
    try {
      const snapshot = await api.core.invoke("read_active_attention");
      if (disposed || requestVersion !== version) return;
      list.replaceChildren(...snapshot.alerts.map((alert) => card(alert, snapshot.snoozeAvailable)));
      stopAll.hidden = snapshot.alerts.length < 2;
      if (!snapshot.alerts.length) status.textContent = "No active alarms on this device.";
      else if (status.textContent === "Connecting to your alarms…") status.textContent = `${snapshot.alerts.length} active ${snapshot.alerts.length === 1 ? "alarm" : "alarms"} on this device.`;
      if (restoreFocus || focused === document.body) list.querySelector("button.stop")?.focus();
    } catch (error) {
      status.textContent = `Alarm controls need attention. ${String(error)}`;
      // Existing usable controls remain present if a read fails.
      list.querySelectorAll("button,select").forEach((control) => { control.disabled = false; });
    }
  }

  async function start() {
    if (!api?.core?.invoke || !api?.event?.listen) {
      status.textContent = "Open this alarm window from the Karmyatra desktop app.";
      return;
    }
    // Listen before reading, so an acknowledgement during startup is not lost.
    unlisten = await api.event.listen("desktop:attention-changed", () => { if (!pending) void refresh(); });
    if (disposed) { unlisten(); return; }
    await refresh();
  }
  window.addEventListener("pagehide", () => { disposed = true; version += 1; unlisten?.(); });
  void start().catch((error) => { status.textContent = `Alarm controls are unavailable. ${String(error)}`; });
})();
