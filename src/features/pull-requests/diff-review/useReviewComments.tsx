import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  commandErrorMessage,
  getReviewResultPreview,
  prLocator,
  type PrChangedFile,
  type PrFileDiff,
  type PrThread,
  type PullRequestChanges,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { commentKey, rememberPosted, wasPosted } from "@/components/agent-notes/resultComment";
import type { MentionSearch } from "../prMentionSearch";
import { reviewTriageKey } from "../myReviewsHelpers";
import type { usePrReviewActions } from "../usePrReviewActions";
import { anchorComment, type AnchoredComment } from "./commentVersions";
import type { DiffLine } from "./diffModel";
import type { DiffRange } from "./PrDiffRangeSelect";
import type { WrittenComment } from "./PrDiffLineComposer";
import { FindingCard, LaterCard, PendingCard } from "./ReviewNoteCards";
import { anchorOf, openFindings, readFindings, useReviewNotes, type Finding, type NoteAnchor, type ReviewNote } from "./reviewNotes";
import { SuggestionBlock } from "./SuggestionBlock";
import type { DiffSide } from "./threadPlacement";

/**
 * Writing on the review: comments sent at once or kept for later, private
 * marks, and the findings of the automatic review, plus how all of them and
 * the real threads are drawn under their lines.
 */
export function useReviewComments(input: {
  pr: ReviewPullRequestSummary;
  range: DiffRange;
  shown: PullRequestChanges | undefined;
  latest: PullRequestChanges | undefined;
  threads: PrThread[];
  actions: ReturnType<typeof usePrReviewActions>;
  mentionSearch: MentionSearch;
  drawThread: (thread: PrThread, renderSuggestion?: (code: string | null) => ReactNode) => ReactNode;
  backToReview: () => void;
}) {
  const { pr, range, shown, latest, threads, actions, mentionSearch, drawThread, backToReview } = input;
  const client = useQueryClient();
  const notes = useReviewNotes(reviewTriageKey(pr));
  const [newMark, setNewMark] = useState<string | null>(null);

  const result = useQuery({
    // Shared with the Result tab.
    queryKey: ["reviewResultPreview", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: () => getReviewResultPreview({ pullRequestId: pr.pullRequestId, repositoryName: pr.repositoryName }),
    retry: false,
  });
  const scope = `${pr.organizationId ?? ""}:${pr.projectId}:${pr.repositoryId}:${pr.pullRequestId}`;
  const findings = useMemo(() => {
    const all = readFindings(result.data?.tooLarge ? null : result.data?.html);
    return openFindings(all, threads, notes.dismissed, notes.pending).filter((finding) => !wasPosted(postedKey(scope, finding)));
  }, [result.data, threads, notes.dismissed, notes.pending, scope]);
  // A finding is about a line of the latest version; on another one its number means something else.
  const onLatest = !!shown && shown.targetCommitId === latest?.targetCommitId;
  const visible: ReviewNote[] = useMemo(
    () => [...notes.pending, ...notes.later, ...(onLatest ? findings : [])],
    [notes.pending, notes.later, findings, onLatest],
  );
  const [writeError, setWriteError] = useState<string | null>(null);

  const send = (comment: AnchoredComment) => actions.commentMutation.mutateAsync({ ...prLocator(pr), ...comment }).then(() => undefined);

  /** Ties a written comment to the version it is about. */
  async function prepare(written: WrittenComment, file: PrChangedFile, diff: PrFileDiff): Promise<AnchoredComment> {
    setWriteError(null);
    try {
      if (!shown) throw new Error("The changes are not loaded yet.");
      return await anchorComment({ client, pr, range, file, shown, latest, diff, ...written });
    } catch (error) {
      setWriteError(`The comment was not sent: ${commandErrorMessage(error)}`);
      throw error;
    }
  }

  /** A finding is about the latest version, whatever is on screen. */
  const findingComment = (finding: Finding): AnchoredComment => {
    const file = latest?.files.find((candidate) => candidate.path === finding.filePath);
    const version =
      latest?.iterationId != null && file?.changeTrackingId != null
        ? { iterationId: latest.iterationId, compareTo: 0, changeTrackingId: file.changeTrackingId }
        : {};
    return { content: finding.content, filePath: finding.filePath, rightLine: finding.anchor.line, ...version };
  };

  function renderNote(note: ReviewNote): ReactNode {
    if (note.kind === "pending") {
      return (
        <PendingCard
          note={note}
          mentionSearch={mentionSearch}
          onEdit={(content) => notes.editPending(note.id, content)}
          onDelete={() => notes.removePending(note.id)}
          onReturnFocus={backToReview}
        />
      );
    }
    if (note.kind === "later") {
      return (
        <LaterCard
          mark={note}
          autoFocus={newMark === note.id}
          onChange={(text) => notes.editLater(note.id, text)}
          onDone={() => notes.removeLater(note.id)}
          onReturnFocus={() => {
            setNewMark(null);
            backToReview();
          }}
        />
      );
    }
    return (
      <FindingCard
        finding={note}
        busy={actions.commentMutation.isPending}
        onPost={() => send(findingComment(note)).then(() => rememberPosted(postedKey(scope, note)))}
        onAddToReview={() => notes.addPending({ filePath: note.filePath, anchor: note.anchor, comment: findingComment(note) })}
        onDismiss={() => notes.dismissFinding(note.id)}
        onReturnFocus={backToReview}
      />
    );
  }

  return {
    notes,
    /** Pending comments, marks and open findings of all files. */
    visible,
    /** Why a comment could not be tied to a line; the text stays in its box. */
    writeError,
    post: async (written: WrittenComment, file: PrChangedFile, diff: PrFileDiff) => send(await prepare(written, file, diff)),
    addToReview: async (written: WrittenComment, file: PrChangedFile, diff: PrFileDiff, anchor: NoteAnchor | null) =>
      notes.addPending({ filePath: file.path, anchor, comment: await prepare(written, file, diff) }),
    /** B: marks the line and puts the caret in its note, or takes the mark off. */
    toggleLater(path: string, lines: DiffLine[], line: number, side: DiffSide) {
      const anchor = anchorOf(lines, line, line, side);
      if (!anchor) return;
      setNewMark(notes.toggleLater(path, anchor));
    },
    renderThread(thread: PrThread, lines: DiffLine[], byId: ReadonlyMap<number, ReviewNote>): ReactNode {
      const note = byId.get(thread.id);
      if (note) return renderNote(note);
      return drawThread(thread, (code) => (
        <SuggestionBlock
          pr={pr}
          thread={thread}
          code={code}
          lines={lines}
          onLatest={onLatest}
          supported={latest?.iterationId != null}
          onApplied={() => {
            if (!thread.isResolved) actions.statusMutation.mutate({ ...prLocator(pr), threadId: thread.id, status: "fixed" });
          }}
        />
      ));
    },
  };
}

const postedKey = (scope: string, finding: Finding) =>
  commentKey(scope, { filePath: finding.filePath, line: finding.anchor.line, content: finding.content });
