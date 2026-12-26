import { useQuery } from "@tanstack/react-query";
import {
  getReviewResultPreview,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { whenSettled } from "@/lib/settledFetch";
import { AgentResultPanel } from "@/components/agent-notes/AgentResultPanel";

// ── Result tab (local HTML review-result preview, moved from MyReviewsGrid) ──
// Hosts agent notes for the reviewing agent alongside the result, like the
// work item Result panel.

export function ResultTab({
  selectedPr,
  commentModeRequest = 0,
}: {
  selectedPr: Pick<ReviewPullRequestSummary, "pullRequestId"> &
    Partial<Pick<ReviewPullRequestSummary, "organizationId" | "projectId" | "repositoryId" | "repositoryName">>;
  commentModeRequest?: number;
}) {
  // The tab stays mounted behind Conversation, so this runs for every row passed.
  const previewQuery = useQuery({
    queryKey: [
      "reviewResultPreview",
      selectedPr.organizationId,
      selectedPr.repositoryId,
      selectedPr.pullRequestId,
    ],
    queryFn: async (context) => {
      await whenSettled({ list: "pr", id: selectedPr.pullRequestId }, context);
      return getReviewResultPreview({
        pullRequestId: selectedPr.pullRequestId,
        repositoryName: selectedPr.repositoryName,
      });
    },
  });

  // Finding links post their comment only when the pull request is fully known.
  const { organizationId, projectId, repositoryId, pullRequestId } = selectedPr;
  const pullRequest = projectId && repositoryId ? { organizationId, projectId, repositoryId, pullRequestId } : undefined;

  return (
    <AgentResultPanel
      item={{ target: "pull-request", itemId: selectedPr.pullRequestId }}
      hasFolder
      loading={previewQuery.isPending}
      error={previewQuery.isError ? previewQuery.error : null}
      preview={previewQuery.data ?? null}
      frameTitle={`Review result preview for PR${selectedPr.pullRequestId}`}
      noFolderMessage=""
      noMatchMessage={`No HTML file matched PR${selectedPr.pullRequestId}.`}
      commentModeRequest={commentModeRequest}
      primaryPreview
      pullRequest={pullRequest}
    />
  );
}
