import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

export function DayReviewSection({ title, count, busy, children }: {
  title: string; count?: number; busy?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <Collapsible open={open} onOpenChange={setOpen} className="border-t border-border/50 pt-3">
    <CollapsibleTrigger disabled={busy}
      className="group flex w-full items-center justify-between gap-2 rounded-xl px-2 py-2 text-left text-sm font-semibold hover:bg-muted/40 focus-visible:outline-ring disabled:opacity-60">
      <span>{title}{count !== undefined && <span className="ml-2 text-xs font-normal text-muted-foreground">{count}</span>}</span>
      <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
    </CollapsibleTrigger>
    <CollapsibleContent className="day-review-collapse overflow-hidden"><div className="space-y-2 px-1 py-2">{children}</div></CollapsibleContent>
  </Collapsible>;
}
