# Release validation checklist

CI runs frontend tests, Rust unit tests, and desktop builds on Windows, macOS, and Linux. It cannot prove that every OS audio backend works with a physical device, measure representative user RAM savings, or replace a visual check on a small screen. Complete these checks on release candidates before publishing installers.

## Ambient audio and recovery

On each supported desktop OS, using a clean install and a real output device:

1. Open Focus and start playback for each built-in nature sound and a multi-sound mix. Change layer gains while playing, then stop and restart the mix.
2. Repeat with a focus session running, then pause and resume the timer. Confirm the mix follows the user's controls and does not start unexpectedly.
3. Save a mix, quit the app, and relaunch. Confirm audio stays stopped until the user starts it in the new run.
4. If possible, switch or disconnect the output device during playback. Confirm the app remains open, stops or reports the failed playback, and can start again after a valid device is available.
5. Check the app log and UI for an actionable error. A successful Rust decode test does not prove that an OS audio device accepted the stream.

## Low-resource route behavior

Run the same route sequence with **Unload inactive tabs** on and off. Use the same account, data, build, screen size, and idle wait each time. Test **Low resource mode** separately to confirm it changes visual effects/preloading without changing route retention.

1. Open Today, Tasks, Focus, and Settings. With inactive-tab unloading on, move away from each page and confirm it stays mounted for less than ten seconds, then unloads at the ten-second boundary. Returning before expiry should cancel that page's unload.
2. Confirm that a page-local form or filter resets after its page unloads, while shared task data and the single focus timer continue to work. Save important edits before leaving the page.
3. Repeat while the browser tab or desktop window is backgrounded for more than ten seconds, then return. Visibility/focus recovery should prune expired pages promptly.
4. With inactive-tab unloading off, confirm visited pages remain mounted. Separately toggle visual low-resource mode and confirm it does not change route retention. Transitions should honor the app's animation choice and the OS reduced-motion setting.
5. Compare memory after the same navigation sequence and a consistent idle period. Count the app's renderer/WebView child processes as well as its main process. On macOS and Linux, include WebKit content processes; on Windows, include WebView2 renderer processes. Record OS, WebView/browser version, build, route sequence, and measurements. Repeat at least three times and compare medians.

Use the browser task manager or OS process tools where available. `performance.measureUserAgentSpecificMemory()` may help in a supported browser context, but it does not provide a cross-platform Tauri measurement. Do not compare absolute numbers across operating systems or claim a savings percentage without same-platform before/after data. CI intentionally avoids fixed RAM thresholds because shared runners are noisy.

## Responsive and motion smoke check

On a browser viewport around 320–390 CSS pixels wide, check Today, Tasks, Focus, Settings, and Day Closure. Confirm there is no horizontal page overflow, controls remain reachable, dialogs fit vertically, and priority/status labels remain understandable. Repeat at tablet width and with reduced motion enabled. A successful desktop bundle build does not verify visual layout.
