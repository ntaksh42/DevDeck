import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { isTauriRuntime } from '@/lib/runtime';
import { reconcileReturns, seedDemoReturn } from './reviewReturnTracking';
import { reviewFingerprint, updatedReviewKeys } from './reviewFingerprint';
import { reviewTriageKey } from './myReviewsHelpers';

export function useReviewBadges(allPrs: ReviewPullRequestSummary[], authored: boolean) {
  const [returnedKeys, setReturnedKeys] = useState<Set<string>>(new Set());
  const demoSeededRef = useRef(false);
  const voteSignature = useMemo(
    () => allPrs.map((pr) => `${reviewTriageKey(pr)}:${pr.myVote}`).join('|'),
    [allPrs],
  );
  useEffect(() => {
    if (authored) return;
    if (!demoSeededRef.current && !isTauriRuntime()) {
      demoSeededRef.current = true;
      const candidate = allPrs.find((pr) => pr.myVote === 0 && !pr.isDraft);
      if (candidate) seedDemoReturn(reviewTriageKey(candidate));
    }
    setReturnedKeys(
      reconcileReturns(
        allPrs.map((pr) => ({ key: reviewTriageKey(pr), myVote: pr.myVote })),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authored, voteSignature]);

  // PRs whose observable state changed since the user last opened them.
  const [updatedKeys, setUpdatedKeys] = useState<Set<string>>(new Set());
  const fingerprintSignature = useMemo(
    () => allPrs.map((pr) => `${reviewTriageKey(pr)}:${reviewFingerprint(pr)}:${pr.sourceCommitId ?? ''}`).join('|'),
    [allPrs],
  );
  useEffect(() => {
    if (authored) return;
    setUpdatedKeys(updatedReviewKeys(allPrs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authored, fingerprintSignature]);

  return { returnedKeys, setReturnedKeys, updatedKeys, setUpdatedKeys };
}
