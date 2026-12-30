import { useEffect, useRef } from "react";
import type { PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { commitReadBefore } from "@/lib/readCommits";
import { reviewTriageKey } from "../myReviewsHelpers";
import type { DiffRange } from "./PrDiffRangeSelect";
import { loadViewedMarks } from "./viewedStore";

/**
 * What the review opens with: after an earlier review what changed since, unless a link leads to a
 * certain file or comment. A pull request only looked at, without a vote or a Viewed mark, shows everything.
 */
export function openingRange(pr: ReviewPullRequestSummary, linked: boolean): DiffRange {
  const begun = !!pr.myVote || Object.keys(loadViewedMarks(pr)).length > 0;
  const commitId = linked || !begun ? null : commitReadBefore(reviewTriageKey(pr), pr.sourceCommitId);
  return commitId ? { kind: "since", commitId } : { kind: "all" };
}

/** Goes on to all changes when nothing changed since the last review, or that cannot be told. Only on opening. */
export function useOpeningFallback(
  range: DiffRange,
  changes: PullRequestChanges | undefined,
  sinceIsEmpty: boolean,
  setRange: (range: DiffRange) => void,
) {
  const opening = useRef(range.kind === "since");
  useEffect(() => {
    if (!opening.current) return;
    if (range.kind === "since" && !sinceIsEmpty && !changes?.files.length) return;
    opening.current = false;
    if (sinceIsEmpty && range.kind === "since") setRange({ kind: "all" });
  }, [range.kind, changes, sinceIsEmpty, setRange]);
}
