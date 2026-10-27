with open('src/pages/focus.tsx', 'r', encoding='utf-8') as f:
    code = f.read()

if "import { useTasks } from '@/hooks/useTasks';" not in code:
    code = code.replace(
        "import { useLocation } from \"wouter\";",
        "import { useLocation } from \"wouter\";\nimport { useTasks } from \"@/hooks/useTasks\";"
    )

task_param_logic = """  const { allTasks } = useTasks();

  React.useEffect(() => {
    const taskId = searchParams.get("taskId");
    if (taskId && !timer.taskId && allTasks && allTasks.length > 0) {
      const targetTask = allTasks.find((t) => t.id === taskId);
      if (targetTask) {
        timer.setLinkedTask({
          id: targetTask.id,
          title: targetTask.title,
          segmentId: targetTask.segmentId,
          segmentName: targetTask.segmentName,
        });
        toast.info(`Linked task: ${targetTask.title}`);
      }
    }
  }, [allTasks, timer.taskId]);"""

if "const { allTasks } = useTasks();" not in code:
    code = code.replace(
        "  const timer = useFocusTimer(async (sessionInput) => {",
        task_param_logic + "\n\n  const timer = useFocusTimer(async (sessionInput) => {"
    )

with open('src/pages/focus.tsx', 'w', encoding='utf-8') as f:
    f.write(code)

print("focus.tsx patched successfully.")
