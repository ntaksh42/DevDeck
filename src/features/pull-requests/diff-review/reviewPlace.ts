import { useLayoutEffect, useRef } from "react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { reviewTriageKey } from "../myReviewsHelpers";
import type { DiffRange } from "./PrDiffRangeSelect";
import type { PendingDiffJump } from "./useDiffPosition";

/** Where the reader left a pull request's files. */
export type ReviewPlace = { range: DiffRange; path: string; jump: PendingDiffJump | null };

/** Each place holds the lines of one file, so only the latest are kept. */
const MAX_PLACES = 20;
const places = new Map<string, ReviewPlace & { sourceCommitId: string | null | undefined }>();

/**
 * The place to open at again, until the app closes. A push drops it: the review then opens with what is new.
 * The list of own pull requests does not know their commit, so there the place is kept and the line found by its text.
 */
export function placeToReturn(pr: ReviewPullRequestSummary): ReviewPlace | null {
  const place = places.get(reviewTriageKey(pr));
  return place && place.sourceCommitId === pr.sourceCommitId ? place : null;
}

export function forgetPlaces() {
  places.clear();
}

/** Remembers the place when the review closes or goes on to another pull request; null drops the last one, undefined keeps it. */
export function useRememberPlace(pr: ReviewPullRequestSummary, read: (() => ReviewPlace) | null | undefined) {
  const latest = useRef({ pr, read });
  latest.current = { pr, read };
  // A layout effect: its cleanup runs while the lines are still in the document.
  useLayoutEffect(() => () => {
    const { pr, read } = latest.current;
    const key = reviewTriageKey(pr);
    // A pull request opened from a link comes without its commit: it must not replace a place that has one.
    if (read === undefined || (pr.sourceCommitId == null && places.get(key)?.sourceCommitId != null)) return;
    places.delete(key);
    if (read) places.set(key, { ...read(), sourceCommitId: pr.sourceCommitId });
    if (places.size > MAX_PLACES) places.delete(places.keys().next().value!);
  }, []);
}
