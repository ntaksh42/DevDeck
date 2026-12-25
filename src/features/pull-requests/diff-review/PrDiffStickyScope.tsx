import { useEffect, useState, type RefObject } from "react";
import { indexBelow } from "./diffWindow";
import { enclosingDeclarationEntry, type DeclarationEntry, type DiffLine } from "./diffModel";

const HIDE_AFTER_MS = 200;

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
        window.clearTimeout(hiding);
        setScope(null);
        return;
      }
      const paneTop = el.getBoundingClientRect().top;
      const rows = el.querySelectorAll<HTMLElement>("[data-diff-line]");
      const row = rows[indexBelow(rows, paneTop + 4)];
      show(row ? enclosingDeclarationEntry(lines, Number(row.dataset.diffLine) - 1, language) : null);
    };
    // Between two functions the bar stays until the scrolling stops: coming and
    // going over the top line with every function passed, it makes the code flicker.
    let hiding = 0;
    const show = (next: DeclarationEntry | null) => {
      window.clearTimeout(hiding);
      if (next) setScope((now) => (now?.lineIndex === next.lineIndex && now.text === next.text ? now : next));
      else hiding = window.setTimeout(() => setScope(null), HIDE_AFTER_MS);
    };

    // Another file: the bar of the last one must not linger over it.
    setScope(null);
    compute();
    el.addEventListener("scroll", compute, { passive: true });
    return () => {
      window.clearTimeout(hiding);
      el.removeEventListener("scroll", compute);
    };
  }, [lines, language, scrollContainerRef]);

  if (!scope) return null;

  return (
    <div
      role="region"
      aria-label="Current scope"
      data-sticky-scope={scope.text}
      className="pointer-events-auto absolute left-0 right-3 top-0 z-20 flex h-6 items-center justify-between gap-2 border-b border-border/80 bg-card px-3 font-code text-xs text-muted-foreground shadow-xs"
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
