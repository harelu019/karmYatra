# Appearance and motion rollout

The Focus Cycle & Break Configurator is the visual reference. Use one short highlight and one contact shadow. Reserve the inset treatment for fields, tracks and active controls. Keep reading surfaces quiet, including large lists during scrolling and reordering.

| Step | Work and acceptance criteria |
| --- | --- |
| 1. Establish theme ownership | Register the persisted palette identity and its light/dark family together. Use role tokens for the canvas, panels, fields, foregrounds, borders, focus rings, chart series and popup indicators. Derive depth from the active surface. Theme extensions are described in THEMES.md. |
| 2. Gate rendering | Start flat for new and existing users without a saved preference. Low resource mode suspends depth and disables its Appearance control. Turning low resource mode off restores the saved choice. Apply the effective class to the document so portals inherit it. |
| 3. Apply depth by role | Share raised and inset recipes across the Focus reference, shared panels, controls, fields and popup surfaces. Keep selection, invalid, disabled and focus states recognizable using color, borders or outlines. Transparent page surfaces keep their fill policy. Overlays retain an opaque reading surface. |
| 4. Link motion to its opener | Use a live, visible trigger when available. The bounded panel moves a short distance from its opener and reverses when dismissed. Project the marker onto the facing edge. Keyboard shortcuts and automated prompts use a neutral entrance when no opener exists. Sheets retain their docking edge. |
| 5. Handle interruption | Verify immediate reopen during exit, Esc after outside click, nested duration pickers, opening from a scrolled list, removed triggers, viewport resize and virtual keyboards. Retain the owning component's focus trap, validation and save/dismiss rules. |
| 6. Constrain rendering cost | Keep shadows compact and stationary on large panels. Animate opacity and transforms on overlays. Coalesce viewport measurements. Honor OS and app reduced motion, reduced transparency and forced colors. Avoid persistent animation on idle controls. |
| 7. Check regressions | Run typechecking and repository unit tests. Review both theme families and system-theme changes, saved appearance settings, selected and disabled controls, and CSS specificity in portal and transparent surfaces. |
| 8. Visual acceptance and release | On instruction, test web and Tauri at desktop and narrow sizes using a mouse, touch and keyboard. Check the Focus reference, Today agenda, tasks, goals, planner, settings, nested dialogs and programmatic alerts. Compare shadow separation in light and dark, test dismiss/reopen and focus return, and inspect scrolling and opening on a lower-powered device. Perform final builds and version increment on instruction. |

## Adding a component

Use the appropriate shared control, card, dialog, sheet or popover. For a bespoke panel, reuse an existing surface class. Keep layout, background opacity and elevation independent. Prefer control state attributes already exposed by the interaction (such as aria-pressed or data-state). For controlled dialogs, pass the actual opener when available. A timer completion or global shortcut may have no opener.

The theme contract covers application chrome and shared component surfaces. Immersion scenes, uploaded media, and user-assigned category colors have separate meaning. Test content and controls sitting on those surfaces whenever their palette changes.
