import { useState } from "react";
import { Code2 } from "lucide-react";
import { prLocator, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { CommentImageTarget } from "@/lib/commands/commentImages";
import type { MentionSearch } from "../prMentionSearch";
import { CommentComposer } from "../CommentComposer";
import type { usePrReviewActions } from "../usePrReviewActions";
import type { DiffLine } from "./diffModel";

export type ComposerTarget =
  | { kind: "file" }
  | { kind: "lines"; startIndex: number; endIndex: number; startOffset?: number; endOffset?: number; side?: "left" | "right" };

/** Resolves the Azure DevOps line & column range payload for a selection. */
export function buildLineCommentAnchor(
  lines: DiffLine[],
  startIndex: number,
  endIndex: number,
  startOffset?: number,
  endOffset?: number,
  side?: "left" | "right",
): {
  label: string;
  rightLine?: number;
  rightLineEnd?: number;
  rightOffset?: number;
  rightOffsetEnd?: number;
  leftLine?: number;
  leftLineEnd?: number;
  leftOffset?: number;
  leftOffsetEnd?: number;
  suggestionCode: string;
} {
  const reversed = startIndex > endIndex;
  const lo = reversed ? endIndex : startIndex;
  const hi = reversed ? startIndex : endIndex;
  const offStart = reversed ? endOffset : startOffset;
  const offEnd = reversed ? startOffset : endOffset;
  const hasColumns = offStart != null && offEnd != null && (lo !== hi || offEnd > offStart);
  const slice = lines.slice(lo, hi + 1);
  const first = slice[0];
  const suggestionCode = slice.map((line) => line.text).join("\n");

  const colSuffix = (singleLine: boolean) => {
    if (!hasColumns) return "";
    return singleLine ? ` (col ${offStart}–${offEnd})` : ` (col ${offStart} → ${offEnd})`;
  };

  // If every selected line is a deletion, anchor on the left (base) side.
  const allDeleted = slice.every((line) => line.kind === "del");
  if (allDeleted || (side === "left" && slice.some((line) => line.kind !== "add"))) {
    const baseLines = slice.map((line) => line.baseLine).filter((n): n is number => n != null);
    const start = baseLines[0];
    const end = baseLines[baseLines.length - 1];
    const note = allDeleted ? "removed" : "before";
    const singleNote = allDeleted ? "removed line" : "before";
    const single = start == null || end == null || end <= start;
    const label = single
      ? `line ${start ?? ""}${colSuffix(true)} (${singleNote})`
      : `lines ${start}–${end}${colSuffix(false)} (${note})`;
    return {
      label,
      leftLine: start,
      leftLineEnd: end,
      ...(hasColumns ? { leftOffset: offStart, leftOffsetEnd: offEnd } : {}),
      suggestionCode,
    };
  }

  // Otherwise anchor on the target (right) side using the first and last non-deleted lines.
  const targetLines = slice.map((line) => line.targetLine).filter((n): n is number => n != null);
  const start = targetLines[0];
  const end = targetLines[targetLines.length - 1];
  const single = start == null || end == null || end <= start;
  const label = single
    ? `line ${start ?? first?.baseLine ?? ""}${colSuffix(true)}`
    : `lines ${start}–${end}${colSuffix(false)}`;
  return {
    label,
    rightLine: start,
    rightLineEnd: !single ? end : undefined,
    ...(hasColumns ? { rightOffset: offStart, rightOffsetEnd: offEnd } : {}),
    suggestionCode,
  };
}

/**
 * Inline or file-level comment composer for the diff review. Supports single
 * lines, multi-line ranges, file-level comments, and inserting a ```suggestion
 * code block prefilled with the selected lines.
 */
export function PrDiffLineComposer({
  pr,
  filePath,
  lines,
  target,
  actions,
  mentionSearch,
  imageTarget,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  filePath: string;
  lines: DiffLine[];
  target: ComposerTarget;
  actions: ReturnType<typeof usePrReviewActions>;
  mentionSearch: MentionSearch;
  imageTarget?: CommentImageTarget;
  onClose: () => void;
}) {
  const [composerKey, setComposerKey] = useState(0);
  const [seed, setSeed] = useState("");

  const anchor =
    target.kind === "lines"
      ? buildLineCommentAnchor(lines, target.startIndex, target.endIndex, target.startOffset, target.endOffset, target.side)
      : null;

  function insertSuggestion() {
    if (!anchor) return;
    setSeed(`\`\`\`suggestion\n${anchor.suggestionCode}\n\`\`\`\n`);
    setComposerKey((k) => k + 1);
  }

  return (
    <div data-diff-composer className="rounded-md border border-primary bg-card p-2 shadow-pane">
      <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {target.kind === "file"
            ? `New comment on file ${filePath.split("/").pop()}`
            : `New comment on ${anchor?.label ?? "line"}`}
        </span>
        {anchor && !anchor.leftLine ? (
          <button
            type="button"
            onClick={insertSuggestion}
            title="Insert a code suggestion block for the selected line(s)"
            className="inline-flex items-center gap-1 rounded border border-input bg-field px-1.5 py-0.5 text-2xs font-medium text-foreground hover:bg-accent"
          >
            <Code2 className="h-3 w-3" aria-hidden="true" />
            Insert suggestion
          </button>
        ) : null}
      </div>
      <CommentComposer
        key={composerKey}
        initialValue={seed}
        autoFocus
        placeholder={target.kind === "file" ? "Comment on this file…" : "Write a comment…"}
        busy={actions.commentMutation.isPending}
        mentionSearch={mentionSearch}
        imageTarget={imageTarget}
        onCancel={onClose}
        onSubmit={(content) =>
          actions.commentMutation
            .mutateAsync({
              ...prLocator(pr),
              content,
              filePath,
              ...(anchor
                ? {
                    rightLine: anchor.rightLine,
                    rightLineEnd: anchor.rightLineEnd,
                    rightOffset: anchor.rightOffset,
                    rightOffsetEnd: anchor.rightOffsetEnd,
                    leftLine: anchor.leftLine,
                    leftLineEnd: anchor.leftLineEnd,
                    leftOffset: anchor.leftOffset,
                    leftOffsetEnd: anchor.leftOffsetEnd,
                  }
                : {}),
            })
            .then(() => undefined)
        }
        onSubmitted={onClose}
      />
    </div>
  );
}
