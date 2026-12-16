import { useLayoutEffect, useState } from "react";

// Measure the available width after zoom, not the window. Keep both columns
// inside the existing scroll target so PageUp/PageDown still work from the grid.
export function usePreviewColumns(enabled = true) {
  const [element, ref] = useState<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWide(entry.contentRect.width >= 720);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  const split = enabled && wide;
  const className = split
    ? "group/columns grid grid-cols-[36%_64%] [&>*]:min-w-0 [&>:last-child]:border-l [&>:last-child]:border-border"
    : "flex flex-col";
  return { ref, split, className };
}
