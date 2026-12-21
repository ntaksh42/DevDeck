import { useEffect, useState, type RefObject } from "react";
import { enclosingDeclarationEntry, type DeclarationEntry, type DiffLine } from "./diffModel";

/**
 * Floating VS Code-style sticky scope bar at the top of the diff scroll pane.
 * Shows the function, class, or Markdown heading enclosing the top visible
 * diff line while scrolled, and jumps back to that declaration when clicked.
 */
export function PrDiffStickyScope({
  lines,
  language,
  scrollContainerRef,
  onJump,
}: {
  lines: DiffLine[];
  language: string | null;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  onJump: (lineIndex: number) => void;
}) {
  const [scope, setScope] = useState<DeclarationEntry | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !language || lines.length === 0) {
      setScope(null);
      return;
    }

    const compute = () => {
      if (el.scrollTop <= 2) {
        setScope(null);
        return;
      }
      const paneTop = el.getBoundingClientRect().top;
      const rows = el.querySelectorAll<HTMLElement>("[data-diff-line]");
      let topLineIndex: number | null = null;
      for (const row of rows) {
        if (row.getBoundingClientRect().bottom > paneTop + 4) {
          const parsed = Number(row.dataset.diffLine);
          if (!Number.isNaN(parsed)) topLineIndex = parsed;
          break;
        }
      }
      if (topLineIndex == null) {
        setScope(null);
        return;
      }
      setScope(enclosingDeclarationEntry(lines, topLineIndex - 1, language));
    };

    compute();
    el.addEventListener("scroll", compute, { passive: true });
    return () => el.removeEventListener("scroll", compute);
  }, [lines, language, scrollContainerRef]);

  if (!scope) return null;

  return (
    <div
      role="region"
      aria-label="Current scope"
      data-sticky-scope={scope.text}
      className="pointer-events-auto absolute left-0 right-3 top-0 z-20 flex h-6 items-center justify-between gap-2 border-b border-border/80 bg-card/95 px-3 font-code text-xs text-muted-foreground shadow-xs backdrop-blur-xs"
    >
      <button
        type="button"
        onClick={() => onJump(scope.lineIndex)}
        title="Jump to enclosing declaration"
        className="min-w-0 truncate text-left text-foreground/90 hover:text-link hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {scope.text}
      </button>
      {scope.lineNumber != null ? (
        <span className="shrink-0 tabular-nums text-2xs">L{scope.lineNumber}</span>
      ) : null}
    </div>
  );
}
