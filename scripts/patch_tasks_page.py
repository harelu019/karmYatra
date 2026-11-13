with open('src/pages/tasks.tsx', 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Imports
if "import { Link } from 'wouter';" not in code:
    code = "import { Link } from 'wouter';\n" + code

if "Timer," not in code:
    code = code.replace("Clock3,", "Clock3,\n  Timer,")

if "useFocusSessions" not in code:
    code = code.replace("import { useTasks } from '@/hooks/useTasks';", "import { useTasks } from '@/hooks/useTasks';\nimport { useFocusSessions } from '@/hooks/useFocusSessions';")

# 2. TaskItem interface
code = code.replace(
    "  task: SegmentTask;\n  showDate?: boolean;",
    "  task: SegmentTask;\n  focusSeconds?: number;\n  showDate?: boolean;"
)

code = code.replace(
    "function TaskItem({\n  task,\n  showDate,",
    "function TaskItem({\n  task,\n  focusSeconds,\n  showDate,"
)

# 3. TaskItem duration display
old_dur = """              {task.estimatedMinutes !== undefined && (
                <span className="inline-flex items-center gap-0.5">
                  <Clock className="h-2.5 w-2.5" />
                  {task.estimatedMinutes}m
                </span>
              )}"""

new_dur = """              {focusSeconds !== undefined && focusSeconds > 0 ? (
                <span className="inline-flex items-center gap-0.5 text-primary">
                  <Timer className="h-2.5 w-2.5" />
                  {Math.round(focusSeconds / 60)}m
                  {task.estimatedMinutes !== undefined && ` / ${task.estimatedMinutes}m`}
                </span>
              ) : task.estimatedMinutes !== undefined ? (
                <span className="inline-flex items-center gap-0.5">
                  <Clock className="h-2.5 w-2.5" />
                  {task.estimatedMinutes}m
                </span>
              ) : null}"""

code = code.replace(old_dur, new_dur, 1)

# 4. Focus link button before edit button
edit_btn = """        {!isEditing && !isDone && (
          <button
            type="button"
            onClick={handleEditOpen}"""

focus_and_edit = """        {!isEditing && !isDone && (
          <Link
            href={`/focus?taskId=${task.id}`}
            aria-label={`Focus on ${task.title}`}
            title="Focus on this task (Shift+F)"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
          >
            <Timer className="h-3.5 w-3.5" />
          </Link>
        )}
        {!isEditing && !isDone && (
          <button
            type="button"
            onClick={handleEditOpen}"""

code = code.replace(edit_btn, focus_and_edit, 1)

# 5. In TasksPage hook calls
code = code.replace(
    "  const { todaySegments } = useHabits();",
    "  const { todaySegments } = useHabits();\n  const { getFocusSecondsForTask } = useFocusSessions();"
)

# 6. Pass focusSeconds to TaskItem
code = code.replace(
    "<TaskItem\n                          key={task.id}\n                          task={task}",
    "<TaskItem\n                          key={task.id}\n                          task={task}\n                          focusSeconds={getFocusSecondsForTask(task.id)}"
)

with open('src/pages/tasks.tsx', 'w', encoding='utf-8') as f:
    f.write(code)

print("tasks.tsx patched successfully.")
