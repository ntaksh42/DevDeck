import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { clampFileListWidth, DEFAULT_FILE_LIST_WIDTH, MAX_FILE_LIST_WIDTH, MIN_FILE_LIST_WIDTH } from "./reviewPrefs";

/**
 * The bar between the file list and the diff. Drag it, or focus it with Tab
 * and use ← / → (Shift for bigger steps), Home / End; double-click or Enter
 * puts the default width back.
 */
export function PaneSplitter({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: width };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    onResize(clampFileListWidth(drag.current.startWidth + event.clientX - drag.current.startX));
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 64 : 16;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = width - step;
    else if (event.key === "ArrowRight") next = width + step;
    else if (event.key === "Home") next = MIN_FILE_LIST_WIDTH;
    else if (event.key === "End") next = MAX_FILE_LIST_WIDTH;
    else if (event.key === "Enter") next = DEFAULT_FILE_LIST_WIDTH;
    if (next == null) return;
    event.preventDefault();
    event.stopPropagation();
    onResize(clampFileListWidth(next));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize file list"
      aria-valuenow={width}
      aria-valuemin={MIN_FILE_LIST_WIDTH}
      aria-valuemax={MAX_FILE_LIST_WIDTH}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => onResize(DEFAULT_FILE_LIST_WIDTH)}
      onKeyDown={onKeyDown}
      className="group relative w-2 shrink-0 cursor-col-resize touch-none outline-none"
    >
      <span className="absolute inset-y-2 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-transparent transition-colors group-hover:bg-primary/50 group-focus-visible:bg-primary group-active:bg-primary" />
    </div>
  );
}
