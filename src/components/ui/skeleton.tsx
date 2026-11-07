import { useVisibleAnimation } from "@/hooks/useVisibleAnimation"
import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  const { ref, active } = useVisibleAnimation<HTMLDivElement>();
  return (
    <div
      ref={ref}
      data-animate={active}
      className={cn("loading-shimmer rounded-md bg-muted/60", className)}
      {...props}
    />
  )
}

export { Skeleton }
