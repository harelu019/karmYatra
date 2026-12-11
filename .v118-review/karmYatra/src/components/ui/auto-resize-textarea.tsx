import * as React from "react";
import { cn } from "@/lib/utils";

export interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  minHeight?: number;
  maxHeight?: number;
}

export const AutoResizeTextarea = React.forwardRef<
  HTMLTextAreaElement,
  AutoResizeTextareaProps
>(({ className, value, minHeight = 72, maxHeight, onChange, ...props }, ref) => {
  const internalRef = React.useRef<HTMLTextAreaElement | null>(null);

  React.useImperativeHandle(ref, () => internalRef.current!);

  const adjustHeight = React.useCallback(() => {
    const el = internalRef.current;
    if (!el) return;
    el.style.height = "auto";
    const scrollH = el.scrollHeight;
    const targetH = maxHeight ? Math.min(scrollH, maxHeight) : scrollH;
    el.style.height = `${Math.max(targetH, minHeight)}px`;
  }, [minHeight, maxHeight]);

  React.useEffect(() => {
    adjustHeight();
  }, [value, adjustHeight]);

  React.useEffect(() => {
    window.addEventListener("resize", adjustHeight);
    return () => window.removeEventListener("resize", adjustHeight);
  }, [adjustHeight]);

  return (
    <textarea
      ref={internalRef}
      value={value}
      onChange={(e) => {
        onChange?.(e);
        adjustHeight();
      }}
      className={cn(
        "w-full resize-none transition-[height] duration-75 overflow-hidden",
        className
      )}
      style={{ minHeight: `${minHeight}px` }}
      {...props}
    />
  );
});

AutoResizeTextarea.displayName = "AutoResizeTextarea";
