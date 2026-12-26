import { useLayoutEffect, useState } from "react";
import { readStoredJson, storageKey, writeStoredJson } from "@/lib/storage";
import { clamp } from "@/lib/utils";
import { ResizeHandle } from "./ResizeHandle";

const previewNames = {
  workItems: "Work Items",
  inbox: "Inbox",
  pipelines: "Pipelines",
};
type PreviewKind = keyof typeof previewNames;
// Inbox puts the code beside the conversation, so both sides start equal.
const DEFAULT_RATIOS: Record<PreviewKind, number> = { workItems: 0.36, inbox: 0.5, pipelines: 0.36 };
// Bumped when a preview's columns change meaning, so an old width does not carry over.
const RATIO_VERSIONS: Record<PreviewKind, number> = { workItems: 1, inbox: 2, pipelines: 1 };

// Measure layout width for the breakpoint, but use viewport pixels for pointer
// deltas so the divider tracks the cursor at every preview zoom level.
export function usePreviewColumns(kind: PreviewKind, enabled = true) {
  const key = storageKey(`azdodeck:preview:${kind}:leftRatio`, RATIO_VERSIONS[kind]);
  const [ratio, setRatio] = useState(() =>
    readStoredJson(key, (raw) =>
      typeof raw === "number" && raw > 0 && raw < 1 ? raw : undefined, DEFAULT_RATIOS[kind]),
  );
  const [element, ref] = useState<HTMLDivElement | null>(null);
  const [{ width, pixels }, setSize] = useState({ width: 0, pixels: 0 });
  useLayoutEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const width = entry.contentRect.width;
      const pixels = element.getBoundingClientRect().width;
      setSize(prev => prev.width === width && prev.pixels === pixels ? prev : { width, pixels });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  // Work Items mounts this row only when its own layout selector requests it.
  const split = enabled && (kind === "workItems" || width >= 720);
  const className = split
    ? `relative group/columns grid [&>*]:min-w-0 ${kind === "inbox" ? "" : "[&>:last-child]:border-l [&>:last-child]:border-border"}`
    : "flex flex-col";

  // A forced split in a narrow Work Items pane must still leave both sides usable.
  const min = Math.min(0.42, 240 / width);
  const max = 1 - Math.min(0.42, 300 / width);
  const left = width ? clamp(ratio, min, max) : ratio;
  const position = `${left * 100}%`;
  const style = split ? { gridTemplateColumns: `${position} minmax(0, 1fr)` } : undefined;

  function update(next: number) {
    setRatio(next);
    writeStoredJson(key, next);
  }

  const divider = split && pixels > 0 ? (
    <div
      className="absolute inset-y-0 z-20 w-2 -translate-x-1/2 overflow-clip focus-within:bg-primary/20"
      style={{ left: position }}
      onKeyDown={(event) => {
        if (event.defaultPrevented) event.stopPropagation();
      }}
    >
      <ResizeHandle
        ariaLabel={`Resize ${previewNames[kind]} preview columns`}
        className="relative h-full touch-none hover:bg-primary/20 focus:bg-primary/20 focus:ring-inset [&>svg]:opacity-50"
        direction={1}
        min={Math.round(min * pixels)}
        max={Math.round(max * pixels)}
        value={left * pixels}
        onChange={(value) => update(value / pixels)}
        onReset={() => update(DEFAULT_RATIOS[kind])}
      />
    </div>
  ) : null;

  return { ref, split, className, style, divider };
}
