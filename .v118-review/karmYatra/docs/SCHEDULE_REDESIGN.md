# Schedule redesign

## Workspace

- Keep date navigation and the creation menu above a bounded scroll area. Open Today near the current time, and keep the time gutter and date headers visible in the calendar.
- In Day, place plans and recorded time side by side when both are present. In Week, use side-by-side collision columns inside each day. Month shows the first few planned items and a count that opens the selected day.
- Give events a consistent calendar color and allow a per-event override for manual events. Use category color for tasks, a quieter accent for blocks, and distinct Focus and Break treatments. Mark imported events with a source icon. Use an overtime accent and duration on the Break card.
- Keep unscheduled tasks and all-day events on the same shelf, with a collapsed preview. Keep planning feedback, the recorded summary and templates within reach of the calendar toolbar.

## Interactions

| Item | Move | Resize | Details |
| --- | --- | --- | --- |
| Local timed event | Drag across days and time on Day or Week | Drag the top or bottom edge | Click to edit, delete or set reminders |
| Local all-day event | Drag to a day shelf or month cell | Set times in the editor | Click to edit |
| Pending scheduled task | Drag to a new slot or back to the shelf | Adjust scheduled start or estimate from an edge | Click its name for details or its checkbox to complete |
| Pending unscheduled task | Drag onto the time grid or move it between days | Schedule it first | Click its name for details |
| Imported Google or ICS event | Edit in its source | Edit in its source | Inspect the event and set a local reminder |
| Saved Focus or Break | Use the recorded-time editor | Use the recorded-time editor | Click the session |
| Daily block | Use its existing controls in Day | Use its existing controls in Day | Click for the block editor and tracking |

Use a five-minute snap and an explicit minimum duration for direct manipulation. Show the destination while dragging and make one write at the end. Escape cancels. Touch uses a dedicated drag area so the grid remains scrollable. Keyboard shortcuts cover earlier or later ranges, Today, Now, event creation and view changes. A focused card supports keyboard moves and resizing, and retains its existing editor for precise entry.

## Data and verification

Use the existing task recurrence commands, calendar events storage, reminder identities and recorded-session editors. Calendar-day geometry follows local wall-clock time. Keep recorded totals and app activity-day attribution separate where the calendar presents civil dates. Exercise dense overlaps, edits at midnight, read-only imports, touch cancellation, keyboard-only flows and reduced motion. Leave the final build, live browser pass and version bump for the requested checkpoint.

## Interaction references

- [Google Calendar event appearance](https://support.google.com/calendar/answer/15619910)
- [Google Calendar event editing and drag gesture](https://support.google.com/calendar/answer/72143?co=GENIE.Platform%3DAndroid)
- [Google Calendar keyboard shortcuts](https://support.google.com/calendar/answer/37034)
