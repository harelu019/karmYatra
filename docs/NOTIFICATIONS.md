# Notification system

## Current coverage

The global `NotificationScheduler` runs with the signed-in or device workspace and currently plans:

- Focus block and break completion alerts for Pomodoro and Ultradian sessions.
- An optional one-minute break warning.
- Flow State milestones at the configured interval. These now use the same delivery path as other focus alarms; setting the interval to `0` disables them.
- Scheduled task reminders, when both the workspace preference and each task's reminder are enabled.
- Daily start/reflection and weekly review reminders.
- A full-backup reminder.
- One-per-day Google Calendar sync attention alerts for reconnect and sync failures.

Those notifications open Focus, Tasks, Analysis, Data & Storage, or Plugins as appropriate. Task notifications include a five-minute snooze action in the foreground. Browser and Tauri notification clicks route to the task or page.

The notification/alarm paths are separate from the many `sonner` toasts used for save confirmations, errors, and other immediate UI feedback. Tray menu commands are also separate; they control the running focus timer but do not schedule alerts.

## Runtime behavior

| Runtime | Foreground | Background while app remains open | App closed or process exited | Offline |
|---|---|---|---|---|
| Web browser | In-app toasts, focus navigation, and procedural focus chimes | A dedicated worker tracks deadlines; the page asks the service worker to show OS notifications | No alarm. Browser APIs do not provide a reliable cross-browser local alarm that wakes a closed PWA | Works while the app runtime remains open; app shell and scheduling code are local |
| Installed PWA | Same web delivery, with service-worker notification display and click routing | Same worker/service-worker path, subject to browser background suspension rules | No alarm without a server push service or a platform-specific local alarm API | Works while the PWA runtime remains open; no network is needed |
| Tauri desktop | In-app focus navigation and toasts | A native Rust queue delivers OS notifications while the process is alive, including minimized or tray-hidden operation | No alarm after the user exits the process; the native queue is in memory | Works offline while the process remains alive |

Notification permission, operating-system Do Not Disturb, and OS notification settings remain authoritative. Browser notification sounds and procedural Web Audio are best-effort because browsers may suspend audio in the background. Tauri uses a native audio worker for configured focus chimes and the OS notification channel for banners. A standard web PWA cannot reliably wake itself to deliver a local alarm after it has been closed, especially while offline; doing so requires a platform-specific scheduling API or an online push sender.

## Reliability measures

- Alarm IDs are stable across recalculation, and the local delivery ledger prevents repeats. Browser tabs serialize due-alert delivery with Web Locks, with a short local-storage lease fallback.
- Web alarms use a dedicated worker rather than relying only on a throttled page interval. The one-second app clock remains as a recovery path if the worker is unavailable or suspended.
- The PWA service worker precaches the app shell, supports offline route fallback, shows notifications, and routes notification clicks to an open or newly opened app window.
- Tauri keeps one native deadline queue, replaces/cancels it as settings and tasks change, and prioritizes focus alarms when deadlines coincide. OS banners and configured alarm chimes are queued independently, so disabling banners does not disable an enabled focus chime. The notification plugin displays alerts without a network connection.
- Quiet hours are applied before native alarms are queued and again when web alarms are delivered. Task snooze and account-specific ledgers remain local to the current workspace.
- Flow milestones and focus phase transitions use stable session-based IDs, so the worker and timer callback do not intentionally deliver the same alert twice.

## Other useful extension points

The shared plan builder is the right place for new time-based reminders: calendar event preparation alerts, habit or day-cycle prompts, task deadlines, and promise/check-in reminders. State-change alerts should use a typed event and stable ID, as calendar sync attention does. Actionable storage/offline problems could also use this system when they are still unresolved after a retry, while routine page save/error confirmations should remain short in-app toasts.

The app does not currently create reminders for calendar event start times, habit completion windows, goals, promise check-ins, or generic cloud/offline health changes. Adding these should include explicit settings, deduplication IDs, route targets, quiet-hour behavior, and a rule for whether they are suppressed when the underlying item is completed or resolved.

## Platform verification still needed

The web production bundle and Tauri Rust crate compile in this workspace. Real notification display, sound, permission prompts, sleep/resume timing, click routing, and background behavior still need smoke checks on supported browsers and each packaged desktop OS. Browser vendors and operating systems can suppress or delay alerts regardless of application code; closed-app offline PWA alarms are not a promise this implementation can make.
