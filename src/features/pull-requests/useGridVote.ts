import { useRef, type Dispatch, type SetStateAction } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  commandErrorMessage,
  prLocator,
  submitPullRequestVote,
  type ReviewPullRequestSummary,
} from '@/lib/azdoCommands';
import { pushToast } from '@/lib/toast';
import { recordUsage } from '@/lib/usageStats';
import { useExperimentalFlags } from '@/features/settings/useExperimentalFlags';
import { markRead } from '@/lib/readCommits';
import { recordOwnVote } from './reviewReturnTracking';
import { reviewTriageKey } from './myReviewsHelpers';

type PrVote = -10 | -5 | 0 | 5 | 10;

/** Votes cast with the grid's single-key shortcuts, reported in the grid's toast. */
export function useGridVote({
  authored,
  organizationId,
  setCopyToast,
}: {
  authored: boolean;
  organizationId: string;
  setCopyToast: Dispatch<SetStateAction<string | null>>;
}) {
  const queryClient = useQueryClient();
  const experimental = useExperimentalFlags();
  /** PRs whose vote is being saved; a repeated key on one of them is ignored. */
  const votingKeys = useRef(new Set<string>());
  const voteMutation = useMutation({
    mutationFn: submitPullRequestVote,
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['myCreatedPullRequests'] });
      void queryClient.invalidateQueries({ queryKey: ['myReviews', organizationId] });
      // The preview reads "Your vote" from the PR's review, cached separately.
      void queryClient.invalidateQueries({
        queryKey: ['prReview', variables.organizationId, variables.repositoryId, variables.pullRequestId],
      });
    },
  });

  /** Leaves a later message alone when its time is up. */
  function showToast(message: string, durationMs: number) {
    setCopyToast(message);
    setTimeout(() => setCopyToast((current) => (current === message ? null : current)), durationMs);
  }

  function submitVote(pr: ReviewPullRequestSummary, vote: PrVote, label: string) {
    const key = reviewTriageKey(pr);
    if (votingKeys.current.has(key)) return;
    votingKeys.current.add(key);
    // Awaited rather than passed as `mutate` callbacks, which only run for the
    // latest call: votes on several PRs can be in flight at once.
    voteMutation.mutateAsync({ ...prLocator(pr), vote }).then(
      () => {
        if (!authored) {
          recordOwnVote(key, vote);
          if (vote !== 0) markRead(key, pr.sourceCommitId);
        }
        recordUsage('votes', experimental.usageStats);
        showToast(`Voted: ${label}`, 1500);
      },
      (error) => {
        const message = `Vote failed: ${commandErrorMessage(error)}`;
        if (experimental.retryToasts) pushToast(message, () => submitVote(pr, vote, label));
        else showToast(message, 3000);
      },
    ).finally(() => votingKeys.current.delete(key));
  }

  return submitVote;
}
