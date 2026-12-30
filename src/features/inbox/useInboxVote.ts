import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { commandErrorMessage, prLocator, submitPullRequestVote } from "@/lib/azdoCommands";
import { useExperimentalFlags } from "@/features/settings/useExperimentalFlags";
import { VOTES, VOTE_SAVING, type VoteValue } from "@/features/pull-requests/PrVoteButtons";
import { reviewTriageKey } from "@/features/pull-requests/myReviewsHelpers";
import { recordOwnVote } from "@/features/pull-requests/reviewReturnTracking";
import { pushNotice, pushToast } from "@/lib/toast";
import { recordUsage } from "@/lib/usageStats";
import { rowIdOf } from "./inboxGroups";
import type { InboxEntry } from "./inboxPresentation";

/** Votes on the pull request of a review request. */
export function useInboxVote(onVoted: (entry: InboxEntry) => void) {
  const queryClient = useQueryClient();
  const { usageStats } = useExperimentalFlags();
  /** The row whose vote is being saved. */
  const [votingId, setVotingId] = useState<number | null>(null);
  // A retry from a toast sees the state of the render it was made in.
  const saving = useRef(false);

  async function send(entry: InboxEntry, vote: VoteValue): Promise<void> {
    const locator = prLocator({ ...entry, pullRequestId: entry.subjectId });
    saving.current = true;
    setVotingId(rowIdOf(entry));
    try {
      await submitPullRequestVote({ ...locator, vote });
    } catch (error) {
      pushToast(`Could not vote on !${entry.subjectId}: ${commandErrorMessage(error)}`, () => cast(entry, vote));
      return;
    } finally {
      saving.current = false;
      setVotingId(null);
    }
    recordOwnVote(reviewTriageKey({ ...locator, organizationId: entry.organizationId }), vote);
    recordUsage("votes", usageStats);
    void queryClient.invalidateQueries({ queryKey: ["prReview", entry.organizationId, entry.repositoryId, entry.subjectId] });
    void queryClient.invalidateQueries({ queryKey: ["myReviews"] });
    void queryClient.invalidateQueries({ queryKey: ["myCreatedPullRequests"] });
    const title = VOTES.find((option) => option.vote === vote)?.title;
    pushNotice(title ? `Voted on !${entry.subjectId}: ${title}` : `Vote on !${entry.subjectId} reset`);
    if (vote !== 0) onVoted(entry);
  }

  function cast(entry: InboxEntry, vote: VoteValue) {
    if (saving.current) pushNotice(VOTE_SAVING);
    else void send(entry, vote);
  }

  return { votingId, vote: cast };
}
