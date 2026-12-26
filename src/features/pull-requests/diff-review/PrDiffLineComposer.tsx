import { lineCommentSide } from "./threadPlacement";
import { useState } from "react";
import { Code2 } from "lucide-react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { CommentImageTarget } from "@/lib/commands/commentImages";
import type { MentionSearch } from "../prMentionSearch";
import { CommentComposer } from "../CommentComposer";
import type { CommentAnchor } from "./commentVersions";
import { oldText, type DiffLine } from "./diffModel";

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
  const slice = lines.slice(lo, hi + 1);
  const first = slice[0];
  // If every selected line is a deletion, anchor on the left (base) side.
  const onLeft = lineCommentSide(slice, side ?? "right") === "left";
  // Columns belong to the line they were picked on: without that line on this side, take whole lines.
  const endsOnSide = [slice[0], slice[slice.length - 1]].every((line) => line && line.kind !== (onLeft ? "add" : "del"));
  const hasColumns = offStart != null && offEnd != null && endsOnSide && (lo !== hi || offEnd > offStart);

  const colSuffix = (singleLine: boolean) => {
    if (!hasColumns) return "";
    return singleLine ? ` (col ${offStart}–${offEnd})` : ` (col ${offStart} → ${offEnd})`;
  };

  /** Columns picked by hand, or all of the lines: an end column is exclusive, so without one the last line is left out. */
  const columns = (single: boolean) => {
    if (hasColumns) return { start: offStart, end: offEnd };
    const last = slice.filter((line) => line.kind !== (onLeft ? "add" : "del")).pop();
    return single || !last ? null : { start: 1, end: (onLeft ? oldText(last) : last.text).length + 1 };
  };

  if (onLeft) {
    const allDeleted = slice.every((line) => line.kind === "del");
    const baseLines = slice.map((line) => line.baseLine).filter((n): n is number => n != null);
    const start = baseLines[0];
    const end = baseLines[baseLines.length - 1];
    const note = allDeleted ? "removed" : "before";
    const singleNote = allDeleted ? "removed line" : "before";
    const single = start == null || end == null || end <= start;
    const label = single
      ? `line ${start ?? ""}${colSuffix(true)} (${singleNote})`
      : `lines ${start}–${end}${colSuffix(false)} (${note})`;
    const range = columns(single);
    return {
      label,
      leftLine: start,
      leftLineEnd: end,
      ...(range ? { leftOffset: range.start, leftOffsetEnd: range.end } : {}),
      suggestionCode: slice.filter((line) => line.baseLine != null).map(oldText).join("\n"),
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
  const range = columns(single);
  return {
    label,
    rightLine: start,
    rightLineEnd: !single ? end : undefined,
    ...(range ? { rightOffset: range.start, rightOffsetEnd: range.end } : {}),
    suggestionCode: slice.filter((line) => line.targetLine != null).map((line) => line.text).join("\n"),
  };
}

/** A comment as written, with the position on the version on screen. */
export type WrittenComment = { content: string; anchor: CommentAnchor | null; label: string; code: string };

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
  busy,
  mentionSearch,
  imageTarget,
  onPost,
  onAddToReview,
  onClose,
  onSubmitted,
}: {
  pr: ReviewPullRequestSummary;
  filePath: string;
  lines: DiffLine[];
  target: ComposerTarget;
  busy: boolean;
  mentionSearch: MentionSearch;
  imageTarget?: CommentImageTarget;
  onPost: (comment: WrittenComment) => Promise<void>;
  /** Keeps the comment until the review is sent (Ctrl+Shift+Enter). */
  onAddToReview: (comment: WrittenComment) => Promise<void>;
  onClose: () => void;
  /** The comment was sent; another box may have been opened while it was on its way. */
  onSubmitted: (movedOn?: boolean) => void;
}) {
  const [append, setAppend] = useState({ seq: 0, text: "" });

  const anchor =
    target.kind === "lines"
      ? buildLineCommentAnchor(lines, target.startIndex, target.endIndex, target.startOffset, target.endOffset, target.side)
      : null;

  function insertSuggestion(code: string) {
    // A code block inside the lines (Markdown) must not end the suggestion.
    const inner = Math.max(2, ...[...code.matchAll(/^[ \t]*(`{3,})/gm)].map((match) => match[1].length));
    const fence = "`".repeat(inner + 1);
    setAppend(({ seq }) => ({ seq: seq + 1, text: `${fence}suggestion\n${code}\n${fence}\n` }));
  }

  const where = anchor ? `${anchor.leftLine != null ? "L" : "R"}${anchor.leftLine ?? anchor.rightLine}-${anchor.leftLineEnd ?? anchor.rightLineEnd ?? ""}` : "file";
  const draftKey = `new:${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}:${filePath}:${where}`;
  const payload = (content: string): WrittenComment => {
    if (!anchor) return { content, anchor: null, label: `file ${filePath}`, code: "" };
    const { label, suggestionCode, ...position } = anchor;
    return { content, anchor: position, label, code: suggestionCode };
  };

  return (
    <div data-diff-composer className="rounded-md border border-primary bg-card p-2 shadow-pane">
      <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {!anchor
            ? `New comment on file ${filePath.split("/").pop()}`
            : `New comment on ${anchor.label}`}
        </span>
        {anchor && !anchor.leftLine ? (
          <button
            type="button"
            onClick={() => insertSuggestion(anchor.suggestionCode)}
            title="Insert a code suggestion block for the selected line(s)"
            className="inline-flex items-center gap-1 rounded border border-input bg-field px-1.5 py-0.5 text-2xs font-medium text-foreground hover:bg-accent"
          >
            <Code2 className="h-3 w-3" aria-hidden="true" />
            Insert suggestion
          </button>
        ) : null}
      </div>
      <CommentComposer
        key={draftKey}
        draftKey={draftKey}
        append={append}
        autoFocus
        placeholder={target.kind === "file" ? "Comment on this file…" : "Write a comment…"}
        busy={busy}
        mentionSearch={mentionSearch}
        imageTarget={imageTarget}
        onCancel={onClose}
        onSubmit={(content) => onPost(payload(content))}
        onAltSubmit={(content) => onAddToReview(payload(content))}
        altSubmitLabel="Add to review"
        altSubmitHint="Keep it until you submit the review (Ctrl+Shift+Enter)"
        onSubmitted={onSubmitted}
      />
    </div>
  );
}
