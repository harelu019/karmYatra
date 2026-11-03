# Goals, promises and focus improvements

Goals and Promises share `GoalWallBoard`, `CommitmentSpotlight`, and `CommitmentCarousel`. Goal-specific task/habit history stays inside `GoalSpotlight`. Broken commitments remain on their wall with dark cracked styling and can return to active. Completed commitments form the foundation. Existing records need no migration.

## Images

Up to three raster images are decoded, resized to at most 1280 pixels, and compressed to at most 60 KiB each before saving. The bounded data URLs travel through the existing Firestore/device storage and backup paths, without a separate upload service or orphan-file cleanup. The optional localStorage startup cache stores metadata only; durable storage supplies the images. Read and write boundaries validate attachments, and backup validation rejects invalid image payloads before restore. For a future large media library, move this bounded image contract to a dedicated media store rather than raising these limits.

The shared carousel shuffles its initial image order, crossfades every seven seconds, and offers previous, pause/play and next controls. It pauses while off-screen, while the tab is hidden, during pointer/keyboard interaction, and under reduced-motion preferences. Manual navigation pauses playback until the user chooses Play.

## Focus

`FocusStage` is shared by the regular focus page and the single immersive dialog. The current clock rotates left; cycle counts rotate right. Focus tools live in a separate dialog. Container-height rules simplify the stage on short screens; sound choices open above the bottom pill without changing layout.

`FocusTaskPicker` stores a queue of up to 50 unique task snapshots in the active session. Users can reorder, focus any queued task, advance, mark a task finished, unlink, or create a task using the same `GlobalQuickAddModal` as Q. Advancing does not mark a task finished. Dropped/deleted tasks are skipped when choosing the next target. Task creation from focus adds and links the new task.

Switching tasks retains the phase countdown and accumulates per-task focus time. The completed block keeps one rating and one cycle; task breakdowns, task totals and exports retain each task's share, including time without a task. Editing duration preserves proportions; explicitly changing a historical session's task replaces its breakdown. Queue, phase identity and time attribution are additive fields, compatible with older sessions.

Immersive dismissal uses a stable phase identity so pause/resume does not reopen a dismissed break. A later break has a fresh identity. Dialogs use Radix focus management and support Escape. Task hover controls also reveal on keyboard focus and remain available on touch devices.

## Manual browser checks (left to the project owner)

- Goals and Promises: attach three images, save, reload, navigate slides, pause/play, and remove an image. Check title and notes below images.
- Complete a commitment, mark another broken, restore it, drag/reorder each, and reload. Check light and dark themes. Promises should still require its PIN.
- Focus and Immersion: check a narrow phone, a short landscape window, and desktop. Check the mirrored clock/cycles, empty task title, hover/focus/touch controls, and bottom sound pill.
- Select and reorder three tasks. Advance without finishing, explicitly mark one done, choose no task, and create a task with the shared quick capture. Reload the active timer and check queue order.
- Finish a block after switching tasks. Check one rating prompt, one completed cycle, and correct per-task time in Stats and exports.
- Dismiss an automatic break, pause/resume, and check that it stays dismissed. The next break should open normally. Check Escape and keyboard focus through nested task and quick-add dialogs.
