# Goal Calendar

Goal Calendar connects existing goals to a continuous calendar and an evening closure ritual. The route is `/goal-calendar`, also available next to Goals in the sidebar and through command search. The former `/kaalchakra` route redirects to the new route so existing bookmarks continue to work. Press **G then L** to open it. The shortcut appears in keyboard help and can be remapped in Settings. On mobile it is in More navigation.

## Product behaviour

- Manage goal links selects existing active goals, edits their existing deadline, and pins a main countdown. Linked completed/archived goals remain available until explicitly unlinked.
- The right goal panel groups the goal selector, countdown, deadline and management actions. It moves below the calendar on narrow screens. The goal pill switches between all linked goals and a single goal without resetting calendar position. With all goals selected, the latest explicit active pin wins; otherwise the next upcoming deadline is used.
- Calendars begin with the current month and continue forward. Jump to month can inspect history or distant deadlines. No off-month date is duplicated into an adjacent month.
- Countdown values use local calendar arithmetic and actual month boundaries. Today is shown as Due today; overdue and completed states are explicit. Closing a day never changes the arithmetic.
- Crosses are optional: opening a review never prepares one, and saved or queued reviews without an explicit ritual stay uncrossed. Cross today or dragging onto today prepares a cross; Remove cross cancels it. Complete Day & Rest saves the choice. Only chosen, saved rituals receive a permanent cross; chosen, queued rituals show a dashed cross. Reopening a review starts with no new cross selected.
- The cross can be dragged only onto today; Cross today provides an equivalent direct and keyboard action inside the review. Invalid drops return to the controls. The date is checked again at the persistence boundary. Midnight never silently retargets an existing review.
- A chosen cross is shared across all goal calendars. Linked tasks finished on a date appear as contribution evidence separately from the closure cross.
- The compact calendar follows the evening journal. Its spotlight expands and returns without unmounting the review. Journal text, triage, rating, selected goal/date, and spotlight scroll are preserved.
- Short all-day or timed events share their records with Schedule. Native event editing preserves identity, source metadata and goal links. Google events remain read-only. Daily blocks still use the existing block editor.
- The About dialog names Don’t Break the Chain / Seinfeld strategy and Life Calendar inspirations, links supporting research, and distinguishes evidence for progress monitoring from this particular gesture.

## Implementation

Existing collections remain the source of truth. Goal Calendar uses optional goal fields `showInGoalCalendar` and `goalCalendarPinnedAt`; optional `calendarEvents.goalIds` connects events to existing goals. The goal adapter also reads and writes legacy `showInKaalchakra` and `kaalchakraPinnedAt` fields for compatibility with existing devices and older app versions. `dayRecords.closureRitual` records the gesture's acknowledgement timestamp when it accompanies a saved review; null explicitly records a review saved without a cross. Its stored `kind: "kaalchakra"` discriminator and the `kaalchakraSelection` device-cache key remain stable for backward compatibility. Existing backups already preserve these fields; no new persistent collection or backup format is introduced.

`GoalCalendarContext` shares goal perspective across the route, review card and spotlight. Selection is cached per workspace. Existing Goals and Calendar providers supply shared data.

ContinuousCalendar uses fixed six-week month geometry and a small overscan window. It renders nearby months rather than every day until a distant deadline. Month history readers share one subscription per workspace/month, release it after the last consumer leaves, and retain at most 24 detached snapshots. Recent day history keeps its existing 60-record limit. Request errors offer retry; cached history is identified in the UI.

The device data adapter now supports the exclusive upper date bound used by month queries, array membership for linked events, and atomic array removal. Deleting a goal removes its native event links without replacing unrelated links or deleting events. Google cache data is not written into cloud event documents.

The crossing ritual adds metadata to the existing day-closure intent, durable IndexedDB queue, and atomic replay. The review remains available if queuing fails. Account guards, replay identity, conflict handling and task triage use the existing closure mechanisms. Historical queue replay does not reject a previously valid gesture merely because midnight has passed.

The evening-review shell now uses the existing Radix dialog system. Spotlight, goal links and event editing each own their focus scope. Normal dismissal preserves the draft; changes are also cached after a brief pause and when a review unmounts. Successful queued saves retain the existing draft-clear/recovery behaviour.

Motion uses the existing Framer Motion and finite CSS transitions. The calendar frame expands into the spotlight; counters crossfade; the prepared cross draws in two strokes. No per-cell animation loop, new animation dependency, or background polling loop is added. Existing reduced-motion and performance settings apply, including removal of stroke animation delays.

## November 2026 refinement

The full view gives the calendar the main column and groups tracked-goal information in a 280–340 px right panel. Day details follow the goal panel. Calendar cells and the available page width are larger; calendar scrolling behaviour is unchanged. Review today opens an unmarked review. The fixed bottom banner is removed; the optional crossing controls live inside the evening review and its spotlight.

Type checking, the existing automated suite, and a production build passed during implementation. The explicit-cross change adds regression coverage for saved reviews, queued reviews, and clearing an earlier cross when a reopened review is saved without the ritual. Visual verification uses owner-provided screenshots; no further browser inspection is being performed at the owner's request.

## Acceptance checks for the owner

1. Open Goal Calendar, link two existing goals, change a deadline and pin one. Confirm Goals reflects the date change and all-goal/single-goal perspectives stay consistent.
2. Scroll through several months, jump to a far year, return to Today, and resize the window. Check weekday alignment, no duplicated off-month dates, and a bounded number of mounted months.
3. Drag to yesterday/tomorrow and cancel a drag. Then place the cross on today, complete a journal, expand, scroll, minimize and return. Confirm the draft and selections survive and cancellation never permanently crosses today.
4. Complete the day and inspect all goal views. Close/reopen the app while a review is waiting to save. Check pending/conflict presentation and that retry never repeats task triage.
5. Leave a review open across midnight. Confirm only the new local date accepts a new gesture while the historical review text remains intact.
6. Create all-day and timed events in Goal Calendar. Edit them from Schedule and confirm the event stays an event, retains its identity, and appears in the correct goal view. Check Google details are read-only.
7. Delete or unlink a goal and confirm other event links and the event itself survive. Check local device workspace and signed-in workspace independently.
8. Navigate dialogs by keyboard, close nested layers with Escape, and check focus returns to their openers. Review a narrow phone layout, light/dark themes, reduced motion and performance mode.
9. Export and restore a backup and confirm goal visibility/pin, event links and closure metadata survive.

Optional future additions from the proposal—independent milestones, a year overview and richer monthly retrospectives—can build on the existing event/deadline/history model. They are not separate subsystems in this release.
