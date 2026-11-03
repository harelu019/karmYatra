# 1. Patch useFocusTimer.ts
with open('src/hooks/useFocusTimer.ts', 'r', encoding='utf-8') as f:
    timer_code = f.read()

# Fix line 150: Property 'mode' does not exist on type 'never'
bad_line = """    if (!activeSession) {
      setRemainingSeconds(
        (activeSession?.mode === "ultradian"
          ? settings.ultradianFocusDuration
          : settings.pomodoroFocusDuration) * 60
      );"""

good_line = """    if (!activeSession) {
      setRemainingSeconds(
        (settings.defaultMode === "ultradian"
          ? settings.ultradianFocusDuration
          : settings.pomodoroFocusDuration) * 60
      );"""

timer_code = timer_code.replace(bad_line, good_line)

# Also make setLinkedTask support creating activeSession if null
old_set_linked = """  const setLinkedTask = (
    taskId: string | null,
    taskTitle: string | null,
    segmentId: string | null = null,
    segmentName: string | null = null
  ) => {
    if (!activeSession) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      taskId,
      taskTitle,
      segmentId,
      segmentName,
    };
    persistActiveSession(updated);
    toast.success(taskId ? `Linked to "${taskTitle}"` : "Task unlinked");
  };"""

new_set_linked = """  const setLinkedTask = (
    taskId: string | null,
    taskTitle: string | null,
    segmentId: string | null = null,
    segmentName: string | null = null
  ) => {
    const base: ActiveFocusSession = activeSession ?? {
      schemaVersion: 1,
      sessionId: `sess_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      mode: (settings.defaultMode as FocusMode) || "pomodoro",
      phase: "focus",
      status: "paused",
      startedAt: Date.now(),
      targetDurationSeconds: settings.pomodoroFocusDuration * 60,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
      round: 1,
      taskId: null,
      taskTitle: null,
      segmentId: null,
      segmentName: null,
      subject: settings.defaultSubject as FocusSubject,
      notes: "",
      distractions: [],
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: Date.now(),
    };
    const updated: ActiveFocusSession = {
      ...base,
      taskId,
      taskTitle,
      segmentId,
      segmentName,
    };
    persistActiveSession(updated);
    toast.success(taskId ? `Linked to "${taskTitle}"` : "Task unlinked");
  };"""

timer_code = timer_code.replace(old_set_linked, new_set_linked)

with open('src/hooks/useFocusTimer.ts', 'w', encoding='utf-8') as f:
    f.write(timer_code)

print("useFocusTimer.ts patched.")

# 2. Patch focus.tsx
with open('src/pages/focus.tsx', 'r', encoding='utf-8') as f:
    focus_code = f.read()

# Replace body of FocusPage cleanly
new_focus_body = """export default function FocusPage() {
  const [location] = useLocation();
  const searchParams = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const initialTab = searchParams.get("tab") === "stats" ? "stats" : "timer";
  const [activeTab, setActiveTab] = React.useState<"timer" | "stats">(initialTab);

  const {
    sessions,
    addSession,
    editSession,
    deleteSession,
    getFocusSecondsForTask,
    todayFocusSeconds,
    exportData,
  } = useFocusSessions();

  const timer = useFocusTimer(async (sessionInput) => {
    return await addSession(sessionInput);
  });

  const { allTasks } = useTasks();

  React.useEffect(() => {
    const taskId = searchParams.get("taskId");
    if (taskId && !timer.activeSession?.taskId && allTasks && allTasks.length > 0) {
      const targetTask = allTasks.find((t) => t.id === taskId);
      if (targetTask) {
        timer.setLinkedTask(
          targetTask.id,
          targetTask.title,
          targetTask.segmentId ?? null,
          targetTask.segmentName ?? null
        );
        toast.info(`Linked task: ${targetTask.title}`);
      }
    }
  }, [allTasks, timer.activeSession?.taskId]);"""

# Replace the start of FocusPage until timer declaration
import re
focus_code = re.sub(
    r'export default function FocusPage\(\) \{[\s\S]*?const timer = useFocusTimer\(async \(sessionInput\) => \{[\s\S]*?\}\);',
    new_focus_body,
    focus_code,
    count=1
)

with open('src/pages/focus.tsx', 'w', encoding='utf-8') as f:
    f.write(focus_code)

print("focus.tsx patched.")
