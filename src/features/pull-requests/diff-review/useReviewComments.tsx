import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  commandErrorMessage,
  prLocator,
  type PrChangedFile,
  type PrFileDiff,
  type PrThread,
  type PullRequestChanges,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { useLatestRef } from "@/lib/useLatestRef";
import type { MentionSearch } from "../prMentionSearch";
import { reviewTriageKey } from "../myReviewsHelpers";
import type { usePrReviewActions } from "../usePrReviewActions";
import { anchorComment, type AnchoredComment } from "./commentVersions";
import type { DiffLine } from "./diffModel";
import type { DiffRange } from "./PrDiffRangeSelect";
import type { WrittenComment } from "./PrDiffLineComposer";
import { LaterCard, PendingCard } from "./ReviewNoteCards";
import { anchorOf, useReviewNotes, type NoteAnchor, type ReviewNote } from "./reviewNotes";
import { SuggestionBlock } from "./SuggestionBlock";
import type { DiffSide } from "./threadPlacement";

/**
 * Writing on the review: comments sent at once or kept for later and private
 * marks, plus how all of them and the real threads are drawn under their lines.
 */
export function useReviewComments(input: {
  pr: ReviewPullRequestSummary;
  range: DiffRange;
  shown: PullRequestChanges | undefined;
  latest: PullRequestChanges | undefined;
  actions: ReturnType<typeof usePrReviewActions>;
  mentionSearch: MentionSearch;
  drawThread: (thread: PrThread, renderSuggestion?: (code: string | null) => ReactNode) => ReactNode;
  backToReview: () => void;
  /** Show every note on one line. */
  folded: boolean;
}) {
  const { pr, range, shown, latest, actions, mentionSearch, drawThread, backToReview, folded } = input;
  const client = useQueryClient();
  const notes = useReviewNotes(reviewTriageKey(pr), pr.title);
  const [newMark, setNewMark] = useState<string | null>(null);

  const onLatest = !!shown && shown.targetCommitId === latest?.targetCommitId;
  const visible: ReviewNote[] = useMemo(
    () => [...notes.pending, ...notes.later],
    [notes.pending, notes.later],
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

  const handlers = useLatestRef({ notes, actions });
  const supported = latest?.iterationId != null;
  // Changes only with what a card shows: a new one redraws every line of the files on screen.
  const renderThread = useCallback((thread: PrThread, lines: DiffLine[], byId: ReadonlyMap<number, ReviewNote>): ReactNode => {
    const note = byId.get(thread.id);
    if (note) return renderNote(note);
    return drawThread(thread, (code) => (
      <SuggestionBlock
        pr={pr}
        thread={thread}
        code={code}
        lines={lines}
        onLatest={onLatest}
        supported={supported}
        onApplied={() => {
          if (!thread.isResolved) handlers.current.actions.statusMutation.mutate({ ...prLocator(pr), threadId: thread.id, status: "fixed" });
        }}
      />
    ));

    function renderNote(note: ReviewNote): ReactNode {
      if (note.kind === "pending") {
        return (
          <PendingCard
            note={note}
            organizationId={pr.organizationId}
            folded={folded}
            mentionSearch={mentionSearch}
            onEdit={(content) => handlers.current.notes.editPending(note.id, content)}
            onDelete={() => handlers.current.notes.removePending(note.id)}
            onReturnFocus={backToReview}
          />
        );
      }
      return (
        <LaterCard
          mark={note}
          folded={folded}
          autoFocus={newMark === note.id}
          onChange={(text) => handlers.current.notes.editLater(note.id, text)}
          onDone={() => handlers.current.notes.removeLater(note.id)}
          onLeave={() => setNewMark(null)}
          onReturnFocus={backToReview}
        />
      );
    }
  }, [pr, drawThread, onLatest, supported, folded, mentionSearch, newMark, backToReview, handlers]);

  return {
    notes,
    /** Pending comments and marks of all files. */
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
      setNewMark(notes.toggleLater(path, anchor, lines));
    },
    renderThread,
  };
}
