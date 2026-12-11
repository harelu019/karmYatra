# Karmyatra 1.3.0

- Task titles wrap and rows grow in Today, Tasks, Planner, task tracking, and calendar shelves. Weekly shelves share the tallest content height to keep the hourly grid aligned.
- Completing the evening review starts a 360 ms closing transition and a four-second canvas confetti/fireworks celebration. Saving continues independently of the modal, with a background activity, per-user review draft, failure notification, and retry. Reduced-motion preferences suppress the particles.
- Planner and calendars share recurring-occurrence previews. Merely navigating a calendar does not write future tasks. Interacting with an occurrence saves it under its stable series/date identity. Completion, skipped/deleted occurrences, repeat rules, end dates, and occurrence limits remain date-specific.
- Blur and backdrop-saturation effects are replaced by neutral translucent tints. Ambient colour uses inexpensive radial gradients. No new dependencies were added.
- Desktop and frontend versions are 1.3.0; the navigation footer displays the version. Existing desktop identity, launcher, local libraries, Google OAuth configuration, and user data are preserved.

Validation: type checking, recurrence and background-save regressions, existing offline/reliability tests, web production build, and interactive checks in an isolated localhost device workspace. Native build and installation use the existing Fedora desktop setup.
