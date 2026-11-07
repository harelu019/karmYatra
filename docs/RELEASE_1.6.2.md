# Karmyatra 1.6.2

Task completion now has a shared 350 ms cancellation window. A second click during this window cancels the write. Once saving starts, repeated clicks are ignored until it finishes; failures restore interaction and report an error. Pending completion timers are cancelled when their view closes. Recurrence, undo and focus attribution continue through the existing persistence API.

Today, Tasks, Planner, both board layouts and the overdue views use shared exit motion: slide right across the card width before collapsing the vacant space. Schedule and habit blocks retain completed entries in place. Checkboxes and titles provide immediate feedback, and habit tracking retains its existing three-state cycle.

Task celebrations reuse one canvas and a preallocated pool of at most 32 particles, including during rapid repeated bursts. Rendering uses elapsed time, caps pixel density, stops while idle or hidden, and honors reduced motion. Optional synthetic audio reuses an AudioContext and never blocks persistence. The separate end-of-day celebration remains unchanged.

The desktop shell was restored from revision 2d2e4a8 because it was removed in the current revision. Its existing app identifier and launcher are retained. Frontend and desktop versions are 1.6.2.

Regression coverage includes settling cancellation, concurrent completions, save deduplication, failures and retries, timer cleanup, old-save isolation, renderer particle limits, canvas reuse, idle sleep and reduced motion. Browser testing was stopped at the user's request; an isolated device-workspace check had verified cancellation before that request. Target-device frame rates have not been measured.

Validation: the full automated test suite passed, including the new completion and renderer regressions. Type checking, lint and the desktop frontend production build passed. Native release build and installation are recorded in the release handoff.
