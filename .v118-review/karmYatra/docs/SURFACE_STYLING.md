# Shared panel and popup surfaces

- `--app-panel-fill` is the shared neutral in-page background: the same 72% card tint used by Today's task list. `.app-panel` includes that fill, border, corners and shadow. `.app-panel-fill` applies only the fill so existing layout and geometry can stay intact. Reduced-transparency preference gives both solid backgrounds.
- Neutral task/habit lists, archives, statistics, planning and settings groups use this fill. Semantic status colors, category colors, selected rows, form controls, sticky calendar/grid cells, navigation and the 60% sidebar remain purpose-specific.
- `.app-popup-surface` enforces a fully opaque theme-aware popover background, without background blur or decorative background images. Shared dialog, alert dialog, drawer, sheet, menu, select, popover, tooltip and hover-card components carry the class. Custom popup panels also opt in.
- Dialog/menu/listbox roles provide a defensive solid-surface fallback. Full-screen positioning wrappers use `data-popup-frame` (or `kc-modal-frame`), with the actual inner panel carrying `.app-popup-surface`. Immersion is explicitly excluded so its curtain animation is unaffected.
- Dimming scrims remain translucent; entrance/exit animations may still fade the popup briefly. At rest its content has no page transparency. Editable fields can use a subtle local fill over the opaque panel without exposing the page behind it.

Live visual verification is left to the user: check Today versus tasks/habits/planner/settings/archives; then Notes & distractions, focus queue, goal/promise editors, review flows, search, menus, selectors and tooltips in both themes, including inside immersion.
