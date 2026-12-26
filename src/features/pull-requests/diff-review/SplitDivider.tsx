import { useRef, type KeyboardEvent, type PointerEvent } from "react";

// Each side keeps at least 30%, so code on the narrow side never wraps letter by letter.
export const MIN_SPLIT_RATIO = 0.3;
export const MAX_SPLIT_RATIO = 0.7;

export function clampSplitRatio(ratio: number): number {
  return Math.round(Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio)) * 100) / 100;
}

/**
 * The line between the old and new sides of the split view. Drag it, or Tab
 * to it and use ← / → (Shift for bigger steps); Enter or a double-click puts
 * the sides back to half and half.
 */
export function SplitDivider({ ratio, onChange }: { ratio: number; onChange: (ratio: number) => void }) {
  const dragging = useRef(false);

  function fromPointer(event: PointerEvent<HTMLDivElement>) {
    const host = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!host || host.width === 0) return;
    onChange(clampSplitRatio((event.clientX - host.left) / host.width));
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.1 : 0.02;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = ratio - step;
    else if (event.key === "ArrowRight") next = ratio + step;
    else if (event.key === "Home") next = MIN_SPLIT_RATIO;
    else if (event.key === "End") next = MAX_SPLIT_RATIO;
    else if (event.key === "Enter") next = 0.5;
    if (next == null) return;
    event.preventDefault();
    event.stopPropagation();
    onChange(clampSplitRatio(next));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize old and new sides"
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={MIN_SPLIT_RATIO * 100}
      aria-valuemax={MAX_SPLIT_RATIO * 100}
      tabIndex={0}
      title="Drag to resize the sides · double-click for half and half"
      style={{ left: `${ratio * 100}%` }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        dragging.current = true;
      }}
      onPointerMove={(event) => dragging.current && fromPointer(event)}
      onPointerUp={(event) => {
        dragging.current = false;
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      }}
      onPointerCancel={() => (dragging.current = false)}
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={() => onChange(0.5)}
      onKeyDown={onKeyDown}
      className="group absolute inset-y-0 z-[5] w-2 -translate-x-1/2 cursor-col-resize touch-none outline-none"
    >
      <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors group-hover:bg-primary/50 group-focus-visible:bg-primary group-active:bg-primary" />
    </div>
  );
}
