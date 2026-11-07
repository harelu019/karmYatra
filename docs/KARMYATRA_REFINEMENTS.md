# Karmyatra interface and focus refinements

## Maintenance notes

- `src/lib/features.ts` owns the temporary `taskBoards` switch. Enable it to restore Matrix (Eisenhower and Kanban). While disabled, navigation and route preloading skip the screen and direct links redirect to Tasks. Source and saved board data are retained.
- `src/lib/toast.ts` is the app notification entry point. Success/info confirmations are suppressed; errors, warnings and scheduled reminders are retained. Focus deadlines use warning notifications so they remain visible.
- Task undo/redo uses existing datastore transactions and version checks. Default shortcuts are Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl/Cmd+Y. Typing fields keep their native editing shortcuts. Remapping is available in Settings. Deleted tasks remain accessible from Settings → Data & Storage → Task trash.
- `autoCapitalizeTasks` and `showFloatingFocusStarter` default to true. Capitalization applies on creation/title edits, leaving existing stored titles unchanged until edited.
- The Promises PIN remains an optional tab access gate, using existing security storage and PIN hashing. Changing or removing it requires the current PIN. It is not content encryption.
- Unallocated time collection is no longer mounted in the header. Existing manually logged focus records are retained.
- Timer duration adjustments apply to the current phase. Technique changes are locked after starting and through pauses/breaks. Per-task queue deadlines use time attributed to that task in the current run, including time before switching away and back.
- Session notes and distractions use existing persisted focus records and are exposed through the third Focus tab.

## User verification (live browser and Tauri testing intentionally left to the user)

1. Open Promises without a PIN; add one, leave and return, unlock, change/remove it with current-PIN verification.
2. Open goal/promise cards and their edit dialogs at desktop and narrow sizes.
3. Add a task via search, navigate to Today, and scroll the content; check sidebar scrolling separately.
4. Undo and redo completion/move/delete operations with shortcuts; check typing-field undo and restore via Task trash.
5. In immersion, choose multiple tasks, enter time limits, save the queue, and switch between tasks; confirm the deadline alert corresponds to each task's accumulated run time.
6. Increase/decrease a phase by five minutes; confirm presets remain unchanged. Attempt technique changes while running, paused and on break.
7. Select brown noise, restart, and start/resume focus; verify ambient playback and explicit mute. Browsers may require an initial gesture for audio.
8. Add notes/distractions, finish and save the session, then review, add as task, and delete entries in Notes history.
9. Check floating/pinned timers, settings toggles, immersion controls and centered sound/notes pills on the actual desktop app.

## Automated validation

TypeScript checking, the production web build, and all 107 tests passed. Live browser and Tauri interaction checks were intentionally not run.
