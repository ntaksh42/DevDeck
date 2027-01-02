import type { PrChangedFile, PrIteration, PrThread, PullRequestChanges, PullRequestReview, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { ReactNode } from "react";
import type { CommentImageTarget } from "@/lib/commands/commentImages";
import type { MentionSearch } from "../prMentionSearch";
import type { usePrReviewActions } from "../usePrReviewActions";
import type { RepeatedChange } from "./crossFile";
import { CsharpGraphPanel } from "./CsharpGraphPanel";
import type { Place } from "./csharpGraph";
import { RepeatedChangesPanel } from "./CrossFilePanels";
import { LineHistoryPanel, type HistoryLine } from "./LineHistoryPanel";
import { MyCommentsPanel } from "./MyCommentsPanel";
import { PrCommentsPanel } from "./PrCommentsPanel";
import { PrCallers, type SymbolSearch } from "./PrCallers";
import { PrDiffGlobalSearch } from "./PrDiffGlobalSearch";
import { LaterPanel } from "./ReviewNoteCards";
import { locateNote, type ReviewNotes } from "./reviewNotes";
import type { DiffCorpusState } from "./useDiffCorpus";
import { threadJump, type PendingDiffJump } from "./useDiffPosition";
import type { useCodeSearch } from "./useCodeSearch";

/** The one panel open at the right of the diff. */
export type ReviewPanel =
  | { kind: SymbolSearch; name: string; names: string[]; path?: string }
  | { kind: "graph" }
  | { kind: "search"; seq: number }
  | { kind: "mine" | "repeated" | "later" | "prComments" }
  | { kind: "history"; target: HistoryLine };

export function ReviewPanels({
  changes,
  origin,
  focusReview,
  panel,
  setPanel,
  onClose,
  pr,
  files,
  allFiles,
  codeSearch,
  corpus,
  threads,
  iterations,
  latest,
  notes,
  repeated,
  dimmed,
  onDimmed,
  onJump,
  onToggleResolved,
  onSetStatus,
  onReveal,
  prComments,
}: {
  changes?: PullRequestChanges;
  origin?: Place;
  focusReview: () => void;
  panel: ReviewPanel | null;
  setPanel: (panel: ReviewPanel) => void;
  onClose: () => void;
  pr: ReviewPullRequestSummary;
  files: PrChangedFile[];
  /** Also those the list filter hides. */
  allFiles: PrChangedFile[];
  codeSearch: ReturnType<typeof useCodeSearch>;
  corpus: DiffCorpusState;
  threads: PrThread[];
  iterations: PrIteration[];
  latest: PullRequestChanges | undefined;
  notes: ReviewNotes;
  repeated: RepeatedChange[];
  dimmed: boolean;
  onDimmed: (value: boolean) => void;
  onJump: (jump: PendingDiffJump) => void;
  onToggleResolved: (thread: PrThread) => void;
  onSetStatus?: (thread: PrThread, status: "active" | "fixed") => Promise<unknown>;
  /** Makes sure the comment filter does not hide the thread. */
  onReveal: (thread: PrThread) => void;
  prComments?: { review?: PullRequestReview; actions: ReturnType<typeof usePrReviewActions>; mentionSearch?: MentionSearch; imageTarget?: CommentImageTarget; renderThread: (thread: PrThread, onReturnFocus?: () => void) => ReactNode };
}) {
  if (!panel) return null;
  const toLine = (path: string, line: number) => onJump({ kind: "line", path, line });
  switch (panel.kind) {
    case "graph":
      return <CsharpGraphPanel pr={pr} changes={changes} corpus={corpus} origin={origin} onClose={onClose}
        onOpen={(path, index) => { toLine(path, index); focusReview(); }} onFollow={toLine} />;
    case "callers":
    case "definition":
      return (
        <PrCallers
          key={`${panel.kind}:${panel.name}`}
          pr={pr}
          find={panel.kind}
          name={panel.name}
          names={panel.names}
          path={panel.path}
          onChange={(name) => setPanel({ ...panel, name })}
          close={onClose}
        />
      );
    case "search":
      return <PrDiffGlobalSearch corpus={corpus} files={files} allFiles={allFiles} search={codeSearch.state} results={codeSearch.results} focusSeq={panel.seq} onJump={toLine} onClose={onClose} />;
    case "mine":
      return (
        <MyCommentsPanel
          pr={pr}
          threads={threads}
          iterations={iterations}
          latest={latest}
          onToggleResolved={onToggleResolved}
          onSetStatus={onSetStatus}
          onClose={onClose}
          onOpen={(thread) => {
            onReveal(thread);
            onJump(threadJump(thread));
          }}
        />
      );
    case "repeated":
      return <RepeatedChangesPanel corpus={corpus} groups={repeated} dimmed={dimmed} onDimmed={onDimmed} onOpen={toLine} onClose={onClose} />;
    case "later":
      return (
        <LaterPanel
          marks={notes.later}
          onDone={(mark) => notes.removeLater(mark.id)}
          onClose={onClose}
          onOpen={(mark) => onJump({ kind: "find", path: mark.filePath, find: (lines) => locateNote(lines, mark.anchor) })}
        />
      );
    case "history":
      return <LineHistoryPanel key={`${panel.target.path}:${panel.target.line}`} pr={pr} target={panel.target} onClose={onClose} />;
    case "prComments":
      return prComments ? (
        <PrCommentsPanel pr={pr} review={prComments.review} threads={threads} actions={prComments.actions}
          mentionSearch={prComments.mentionSearch} imageTarget={prComments.imageTarget} renderThread={prComments.renderThread} onClose={onClose} />
      ) : null;
  }
}
