# Karmyatra 1.5.0

- Live per-task focus counters show time in the current queued run and accumulated time across saved sessions. Switching away and returning retains each task's allocation. Pending session records count immediately without double-counting them once saved.
- Optional targets can be set in minutes for each queued task. They measure focus time in the current run, carry across focus blocks, and exclude breaks and pauses. Reaching a target alerts the user and keeps the timer running. Switching tasks or pausing cancels the old deadline; resuming schedules the remainder. The notification ledger prevents duplicate alerts across reloads.
- Target alerts use the existing native alarm queue on desktop and worker-backed scheduling in the browser. Sound, system-banner, and quiet-hour preferences still apply. The app process must remain open for local alarms. Starting/resuming focus can request notification permission from the user gesture.
- Expanded goals and promises display the complete Added and Finished day, month, year, and local time. Missing completion dates are explicitly identified rather than inferred. Date-only deadlines retain their calendar date.
- Goal/promise title and notes limits and their counters are removed. Long content stays readable in the expanded view.
- Notifications include their stylesheet in the built assets and use themed cards, close buttons, readable descriptions, and clear action buttons. Focus sync updates one notification as it saves, succeeds, or requires retry. Notices are positioned above the floating focus timer.

## Validation and owner checks

Automated tests cover pause/break exclusion, repeat visits to tasks, deadline stability, carryover between blocks, restored targets, invalid data, and full-date formatting, alongside the existing suite. Web and native production builds are checked separately. Browser/live native interaction checks remain with the project owner.

To check the new flow: queue two tasks, set a one-minute target, start focus, pause/resume, switch tasks and return. Check that live counters retain each allocation, one alert appears at the target, and the timer continues. Complete the block and verify accumulated totals do not jump when the rating is saved. Check target alerts with the app minimized, subject to OS notification settings. Open a goal and promise to inspect full dates and save notes longer than the previous limit. Check a sync/backup notification in both themes.
