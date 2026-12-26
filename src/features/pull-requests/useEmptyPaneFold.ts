import { useCallback, useState } from "react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { useResultPresence } from "@/components/agent-notes/useResultPresence";
import { useAgentNoteSummary } from "@/components/agent-notes/useAgentNoteSummaries";

type Pane = "result" | "linked";

/**
 * Which of the Result / Work Items panes have nothing to show for the selected
 * PR and should fold to their tab strip. Opening one by hand keeps it open
 * until another PR is selected.
 */
export function useEmptyPaneFold(pr: ReviewPullRequestSummary | null, prKey: string | null) {
  const hasResult = useResultPresence("pull-request", pr?.pullRequestId);
  const notes = useAgentNoteSummary("pull-request", pr?.pullRequestId ?? -1);
  // The last settled answer, so a pane does not flap while the next PR loads.
  const [resultEmpty, setResultEmpty] = useState(false);
  if (hasResult !== undefined && resultEmpty !== (!hasResult && !notes)) setResultEmpty(!hasResult && !notes);
  const [linkedEmpty, setLinkedEmpty] = useState(false);
  const [opened, setOpened] = useState<{ result: string | null; linked: string | null }>({ result: null, linked: null });
  const open = useCallback((pane: Pane) => setOpened((prev) => ({ ...prev, [pane]: prKey })), [prKey]);
  // Opening holds only while that PR stays selected.
  if ((opened.result && opened.result !== prKey) || (opened.linked && opened.linked !== prKey)) {
    setOpened({ result: null, linked: null });
  }
  // A pane that had something for this PR stays open, e.g. after its last note is deleted.
  if ((hasResult || notes) && opened.result !== prKey) open("result");
  const onLinkedEmptyChange = useCallback(
    (empty: boolean) => {
      setLinkedEmpty(empty);
      if (!empty) open("linked");
    },
    [open],
  );

  return {
    foldResult: resultEmpty && opened.result !== prKey,
    foldLinked: linkedEmpty && opened.linked !== prKey,
    onLinkedEmptyChange,
    open,
  };
}
