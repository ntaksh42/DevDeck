import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { isTauriRuntime } from '@/lib/runtime';
import { reconcileReturns, seedDemoReturn } from './reviewReturnTracking';
import { reviewFingerprint, updatedReviewKeys } from './reviewFingerprint';
import { reviewTriageKey } from './myReviewsHelpers';
import { isNeedsMyReview } from './nextAction';

const NO_PRS: ReviewPullRequestSummary[] = [];

/** `reviews` is undefined until the review list has loaded (and in My Pull Requests). */
export function useReviewBadges(reviews: ReviewPullRequestSummary[] | undefined, organizationId: string) {
  const allPrs = reviews ?? NO_PRS;
  const loaded = reviews !== undefined;
  const [returnedKeys, setReturnedKeys] = useState<Set<string>>(new Set());
  const demoSeededRef = useRef(false);
  const voteSignature = useMemo(
    () => allPrs.map((pr) => `${reviewTriageKey(pr)}:${pr.myVote}`).join('|'),
    [allPrs],
  );
  useEffect(() => {
    // An empty list that is only still loading would drop every stored vote.
    if (!loaded) return;
    if (!demoSeededRef.current && !isTauriRuntime()) {
      demoSeededRef.current = true;
      const candidate = allPrs.find(isNeedsMyReview);
      if (candidate) seedDemoReturn(reviewTriageKey(candidate));
    }
    setReturnedKeys(
      reconcileReturns(
        allPrs.map((pr) => ({ key: reviewTriageKey(pr), myVote: pr.myVote })),
        `${organizationId}:`,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, voteSignature]);

  // PRs whose observable state changed since the user last opened them.
  const [updatedKeys, setUpdatedKeys] = useState<Set<string>>(new Set());
  const fingerprintSignature = useMemo(
    () => allPrs.map((pr) => `${reviewTriageKey(pr)}:${reviewFingerprint(pr)}:${pr.sourceCommitId ?? ''}`).join('|'),
    [allPrs],
  );
  useEffect(() => {
    if (!loaded) return;
    setUpdatedKeys(updatedReviewKeys(allPrs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, fingerprintSignature]);

  return { returnedKeys, setReturnedKeys, updatedKeys, setUpdatedKeys };
}
