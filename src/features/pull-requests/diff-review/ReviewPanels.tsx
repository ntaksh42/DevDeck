import type { PrChangedFile, PrIteration, PrThread, PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { MovedBlock, RepeatedChange } from "./crossFile";
import { MovedCodePanel, RepeatedChangesPanel } from "./CrossFilePanels";
import { LineHistoryPanel, type HistoryLine } from "./LineHistoryPanel";
import { MyCommentsPanel } from "./MyCommentsPanel";
import { PrCallers, type SymbolSearch } from "./PrCallers";
import { PrDiffGlobalSearch } from "./PrDiffGlobalSearch";
import { LaterPanel } from "./ReviewNoteCards";
import { locateNote, type ReviewNotes } from "./reviewNotes";
import type { DiffCorpusState } from "./useDiffCorpus";
import type { PendingDiffJump } from "./useDiffPosition";

/** The one panel open at the right of the diff. */
export type ReviewPanel =
  | { kind: SymbolSearch; name: string; names: string[] }
  | { kind: "search"; seq: number }
  | { kind: "mine" | "repeated" | "later" }
  | { kind: "moved"; initial?: MovedBlock }
  | { kind: "history"; target: HistoryLine };

export function ReviewPanels({
  panel,
  setPanel,
  onClose,
  pr,
  files,
  corpus,
  threads,
  iterations,
  latest,
  notes,
  moved,
  repeated,
  dimmed,
  onDimmed,
  onJump,
  onToggleResolved,
  onReveal,
}: {
  panel: ReviewPanel | null;
  setPanel: (panel: ReviewPanel) => void;
  onClose: () => void;
  pr: ReviewPullRequestSummary;
  files: PrChangedFile[];
  corpus: DiffCorpusState;
  threads: PrThread[];
  iterations: PrIteration[];
  latest: PullRequestChanges | undefined;
  notes: ReviewNotes;
  moved: MovedBlock[];
  repeated: RepeatedChange[];
  dimmed: boolean;
  onDimmed: (value: boolean) => void;
  onJump: (jump: PendingDiffJump) => void;
  onToggleResolved: (thread: PrThread) => void;
  /** Makes sure the comment filter does not hide the thread. */
  onReveal: (thread: PrThread) => void;
}) {
  if (!panel) return null;
  const toLine = (path: string, line: number) => onJump({ kind: "line", path, line });
  switch (panel.kind) {
    case "callers":
    case "definition":
      return (
        <PrCallers
          key={`${panel.kind}:${panel.name}`}
          pr={pr}
          find={panel.kind}
          name={panel.name}
          names={panel.names}
          onChange={(name) => setPanel({ ...panel, name })}
          close={onClose}
        />
      );
    case "search":
      return <PrDiffGlobalSearch corpus={corpus} files={files} focusSeq={panel.seq} onJump={toLine} onClose={onClose} />;
    case "mine":
      return (
        <MyCommentsPanel
          pr={pr}
          threads={threads}
          iterations={iterations}
          latest={latest}
          onToggleResolved={onToggleResolved}
          onClose={onClose}
          onOpen={(thread) => {
            onReveal(thread);
            onJump({
              kind: "find",
              path: thread.filePath ?? "",
              find: (_lines, byLine) => [...byLine].find(([, list]) => list.some((candidate) => candidate.id === thread.id))?.[0] ?? null,
            });
          }}
        />
      );
    case "moved":
      return <MovedCodePanel corpus={corpus} blocks={moved} initial={panel.initial} onOpen={toLine} onClose={onClose} />;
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
  }
}
