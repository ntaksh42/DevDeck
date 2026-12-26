import { useEffect, useState } from "react";
import type { DiffLine } from "./diffModel";
import type { CodeTextSelection } from "./diffTextSelection";
import { linesWebUrl } from "./openPrDiffReview";

/**
 * Copies the Azure DevOps link to the selected lines (or the cursor line).
 * Removed lines have no number on the new side, so they copy the file's link.
 */
export function useCopyDiffLink({
  fileUrl, lines, cursor, anchor, textSelection,
}: {
  fileUrl: string | null;
  lines: DiffLine[];
  cursor: number | null;
  anchor: number | null;
  textSelection: CodeTextSelection | null;
}) {
  // An object, so copying the same thing twice restarts the timer.
  const [report, setReport] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!report) return;
    const timer = window.setTimeout(() => setReport(null), 2000);
    return () => window.clearTimeout(timer);
  }, [report]);
  const copy = async (wholeFile: boolean) => {
    if (!fileUrl) return;
    let url = fileUrl;
    let copied = "File link copied";
    if (!wholeFile && cursor != null) {
      const from = textSelection?.startIndex ?? Math.min(anchor ?? cursor, cursor);
      const to = textSelection?.endIndex ?? Math.max(anchor ?? cursor, cursor);
      const picked = lines.slice(from, to + 1).filter((line) => line.kind !== "del");
      const start = picked[0]?.targetLine;
      const end = picked[picked.length - 1]?.targetLine;
      if (start != null && end != null) {
        // Columns only hold on the right side when neither end of the selection was a removed line.
        const exact =
          textSelection &&
          textSelection.side !== "left" &&
          lines[from] &&
          lines[to] &&
          lines[from].kind !== "del" &&
          lines[to].kind !== "del";
        url = linesWebUrl(fileUrl, start, end, exact ? textSelection : undefined);
        copied = start === end ? `Link to line ${start} copied` : `Link to lines ${start}-${end} copied`;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setReport({ text: copied });
    } catch {
      setReport({ text: "Copy failed" });
    }
  };
  return { message: report?.text ?? null, copy };
}
