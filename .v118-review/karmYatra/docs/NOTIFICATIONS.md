# Alerts in Karmyatra

Use **Settings → Audio & Alerts** to set delivery by category. Focus targets, cycle breaks, standalone Break countdowns and count-up reminders, Flow milestones, scheduled tasks, calendar events, routines and maintenance share the same alert center. The bell shows the installation's accepted schedule, active alerts and recent outcomes. Stop and Snooze act on this installation. They leave the task, timer and time records intact.

## Choosing delivery

Silent keeps a visual record. Chime plays a finite motif. Alarm repeats until handled or its source is cancelled. Sound, OS banner and desktop attention have separate controls. Item overrides are available where the timer, task or calendar event is configured. Master mute, sound pause and quiet hours apply to delivery. A quiet-hours exception applies to its category or item. OS notification sounds follow platform settings. Generic banner text is available for privacy.

Use **Test now** or **Test in 10 seconds** to exercise the selected category through this installation's executor. App-reported audio and banner outcomes describe what the adapter accepted. The two follow-up questions record what the user actually heard and saw in the test view.

## Runtime and recovery

| Runtime | Durable state and delivery | Availability |
| --- | --- | --- |
| Browser and installed PWA | IndexedDB stores occurrences, transactional claims, snoozes and terminal state. An active page handles audio and worker wakeups. The service worker handles supported OS banners and click routing. | A user gesture can be required for Web Audio. Suspended pages catch up on resume. Closing all app pages ends local delivery until reopened. |
| Desktop | Rust stores the installation journal on disk and owns scheduling and audio. Native attention controls operate independently of the main renderer. | Background operation can keep the app running after closing its main window. Explicit Quit or shutdown ends delivery until relaunch. System sleep delays delivery. |
| Connected installations | A passive timer snapshot can arm another installation. Each installation keeps its own Stop/Snooze history. | Offline receivers use the last synchronized timer. A remote cancellation reaches them after synchronization. Google Calendar reminders need the corresponding calendar available on that device. |

A newly overdue alert can fire within its configured grace window. Older pending occurrences expire. A previously activated continuous alarm can remain actionable across restart. Routine deadlines use local civil time and calendar reminders use the event's source timing. Calendar import, recurrence and legacy-data behavior are documented in [Calendar alerts](CALENDAR_ALERTS.md).

## Diagnostics and migration

The bell's export includes category, schedule time, update time and delivery outcomes. It omits titles, descriptions, routes and account, event and task identifiers. A successful banner submission cannot verify OS presentation or audio output. Use the settings test to distinguish audio and notification problems.

Legacy notification preferences and the old local delivery ledger are read during migration. Preserve both the old ledger and the new journal when diagnosing an upgrade. The renderer also mirrors handled occurrences and pending snoozes into the old ledger for downgrade compatibility. Native activity while the renderer is closed can reach that mirror only after the renderer reads the journal. Before rolling back, stop active alarms, record future snoozes, and recheck upcoming reminders after opening the older build.

Native window placement, tray fallback and packaging are covered in [Desktop operation](TAURI_DESKTOP.md). Automated and outstanding device checks are recorded in the [implementation checklist](ALERTS_IMPLEMENTATION_CHECKLIST.md).
