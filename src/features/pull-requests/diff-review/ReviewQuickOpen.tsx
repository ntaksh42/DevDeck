import { useMemo } from "react";
import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import type { DiffLine } from "./diffModel";
import { buildFileTree, orderedFiles } from "./fileTree";
import { PrDiffQuickOpen } from "./PrDiffQuickOpen";
import type { QuickOpenFacts } from "./quickOpenItems";
import { threadJump, type PendingDiffJump } from "./useDiffPosition";

/** Go to file, wired to the review: where each kind of result leads. */
export function ReviewQuickOpen({ initialQuery, organizationId, files, threads, lines, recent, facts, selectFile, jumpTo, showThread, showLine, searchCode, onClose, onDismiss }: {
  initialQuery: string;
  organizationId: string;
  files: PrChangedFile[];
  threads: PrThread[];
  lines: DiffLine[];
  recent: string[];
  facts: (file: PrChangedFile) => QuickOpenFacts;
  selectFile: (file: PrChangedFile) => void;
  jumpTo: (jump: PendingDiffJump) => void;
  showThread: (thread: PrThread) => void;
  showLine: (index: number) => void;
  searchCode: (text: string) => void;
  onClose: () => void;
  /** Closes without handing focus back to the review. */
  onDismiss: () => void;
}) {
  const ordered = useMemo(() => orderedFiles(buildFileTree(files)), [files]);
  return (
    <PrDiffQuickOpen
      initialQuery={initialQuery} organizationId={organizationId}
      files={ordered} threads={threads} lines={lines} recent={recent} facts={facts}
      onPick={(file, line, keepOpen) => {
        selectFile(file);
        if (line != null) {
          jumpTo({ kind: "find", path: file.path, find: (all) => {
            const at = all.findIndex((candidate) => candidate.targetLine === line);
            return at < 0 ? null : at;
          } });
        }
        if (!keepOpen) onClose();
      }}
      onThread={(thread) => {
        showThread(thread);
        jumpTo(threadJump(thread));
        onClose();
      }}
      onSymbol={(index) => { showLine(index); onClose(); }}
      onSearchCode={(text) => { onDismiss(); searchCode(text); }}
      onClose={onClose}
    />
  );
}
