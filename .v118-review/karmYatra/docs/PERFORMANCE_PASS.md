# Performance pass before release

The interface retains its palettes, glass tints, typography, completion feedback, and immersion entry/exit sequence.

## Changes

- The focus engine publishes countdown changes through a small external store. Clock readouts subscribe to that store; session controls no longer receive a changing context value on every tick. Stable action dispatchers call the latest session logic.
- Desktop overlay snapshots are sent when session state changes or on request. The overlay derives the current display from timestamped session state rather than receiving one message every second.
- Today calculates recorded focus minutes once per session-history update and passes each row its value.
- Focus session and notes histories render 30 matching sessions initially, with Load more. Search and filters inspect the complete dataset. Charts, totals and export retain their complete inputs. This bounds initial rendered rows; it does not paginate database subscriptions or cap total stored history.
- The focus queue uses simulated glass in low resource mode. Optional blur is reduced to 6px and respects reduced-transparency preferences.
- Sidebar expansion retains one width animation; labels use fades rather than independent width/position animations.
- Loading placeholders share one IntersectionObserver and one document visibility listener. Decorative shimmer uses CSS transforms, stops when offscreen/hidden, and is disabled by low-resource/reduced-motion settings. Permanent decorative status pulses are steady indicators.
- The focus progress indicator scales its fill rather than changing layout width.

## Verification and remaining release checks

Type checking, the production build and all 111 regression tests passed for this pass. Live browser/Tauri testing is intentionally left to the user. These are structural reductions in work, not measured CPU, memory or frame-rate gains.

Compare the production build on representative lower-powered hardware with a running focus timer, a long Today list, large session history, and repeated immersion transitions. Check timer/queue alarms in foreground and background, overlay synchronization, keyboard focus after Load more, low-resource mode, and reduced-motion/transparency behavior. Large immersion layers are retained pending a graphics trace; their visual geometry has not been changed speculatively.
