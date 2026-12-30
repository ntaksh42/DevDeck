import type { ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { adoptCommits, changedSince, fingerprintOf } from '@/lib/lastSeen';
import { prepareReadCommits } from '@/lib/readCommits';
import { reviewTriageKey } from './myReviewsHelpers';

/**
 * Observable PR state whose change since the last view counts as an update.
 * Excludes the user's own vote on purpose: voting is the user's action, not
 * something that happened to the PR.
 */
export function reviewFingerprint(
  pr: Pick<ReviewPullRequestSummary, 'title' | 'isDraft' | 'mergeStatus' | 'ciStatus' | 'targetRefName'>,
): string {
  return fingerprintOf(pr.title, pr.isDraft, pr.mergeStatus, pr.ciStatus, pr.targetRefName);
}

/** What is recorded when a review PR is viewed, and compared after a sync. */
export function reviewSeenState(pr: ReviewPullRequestSummary) {
  return { key: reviewTriageKey(pr), fingerprint: reviewFingerprint(pr), commit: pr.sourceCommitId };
}

/**
 * Keys of the PRs that changed, or were pushed to, since they were last viewed.
 * Also stores the current commit for PRs viewed before commits were recorded.
 */
export function updatedReviewKeys(prs: readonly ReviewPullRequestSummary[]): Set<string> {
  const items = prs.map(reviewSeenState);
  prepareReadCommits();
  adoptCommits(items);
  return changedSince(items);
}
