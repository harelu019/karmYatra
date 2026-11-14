export function ReorderInstructions({ announcement, enabled }: { announcement: string; enabled: boolean }) {
  return <>
    {enabled && <p className="mb-2 px-2 text-xs text-muted-foreground">
      <span className="task-reorder-mouse">Click and drag a task to reorder.</span>
      <span className="task-reorder-touch">Tap twice and hold to reorder.</span>
    </p>}
    <div className="sr-only" role="status">{announcement}</div>
  </>;
}
