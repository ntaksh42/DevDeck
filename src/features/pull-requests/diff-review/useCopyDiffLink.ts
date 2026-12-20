import { useState } from "react";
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
  const [message, setMessage] = useState<string | null>(null);
  const copy = (wholeFile: boolean) => {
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
        // Columns only hold when neither end of the selection was a removed line.
        const exact = textSelection && lines[from].kind !== "del" && lines[to].kind !== "del";
        url = linesWebUrl(fileUrl, start, end, exact ? textSelection : undefined);
        copied = start === end ? `Link to line ${start} copied` : `Link to lines ${start}-${end} copied`;
      }
    }
    const report = (text: string) => {
      setMessage(text);
      window.setTimeout(() => setMessage(null), 2000);
    };
    void navigator.clipboard?.writeText(url).then(
      () => report(copied),
      () => report("Copy failed"),
    );
  };
  return { message, copy };
}
