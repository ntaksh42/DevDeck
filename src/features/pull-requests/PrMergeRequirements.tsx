import { useQuery } from "@tanstack/react-query";
import {
  commandErrorMessage,
  listPullRequestPolicies,
  prLocator,
  type PrPolicy,
  type PrReviewer,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { PREVIEW_TEXT_INSET } from "@/components/PreviewBand";
import { PrPreviewSection } from "./PrPreviewSection";

const STATUS: Record<string, { label: string; className: string }> = {
  rejected: { label: "Not met", className: "text-destructive" },
  broken: { label: "Error", className: "text-destructive" },
  running: { label: "Running", className: "text-warning" },
  queued: { label: "Waiting", className: "text-warning" },
};

/** "1 of 2 approvals" for a reviewer-count policy, else the plain status. */
export function policyDetail(policy: PrPolicy, reviewers: Pick<PrReviewer, "vote">[]): string {
  const label = STATUS[policy.status]?.label ?? policy.status;
  if (!policy.minimumApproverCount) return label;
  const approvals = reviewers.filter((reviewer) => reviewer.vote >= 5).length;
  // Enough approvals but still unmet: the rule also looks at who or when.
  if (approvals >= policy.minimumApproverCount) return label;
  return `${approvals} of ${policy.minimumApproverCount} approvals`;
}

/**
 * The branch policies still keeping the pull request from completing. Hidden
 * once they are all met, so it takes no room on a PR that is ready.
 */
export function PrMergeRequirements({
  pr,
  reviewers,
}: {
  pr: ReviewPullRequestSummary;
  reviewers: PrReviewer[];
}) {
  const isOpen = pr.status !== "completed" && pr.status !== "abandoned";
  const query = useQuery({
    // Under the review's key, so a vote or a manual refresh re-reads it too.
    queryKey: ["prReview", pr.organizationId, pr.repositoryId, pr.pullRequestId, "policies"],
    queryFn: () => listPullRequestPolicies(prLocator(pr)),
    // Branch policies exist only on Azure DevOps.
    enabled: isOpen && !!pr.webUrl?.includes("/_git/"),
    staleTime: 60_000,
    retry: false,
  });
  if (!isOpen) return null;
  if (query.isError) {
    return (
      <p className="px-3 py-1 text-2xs text-muted-foreground">
        Could not read the merge requirements: {commandErrorMessage(query.error)}
      </p>
    );
  }
  const unmet = (query.data ?? []).filter((policy) => policy.status !== "approved");
  const blocking = unmet.filter((policy) => policy.isBlocking).length;
  if (blocking === 0) return null;

  return (
    <PrPreviewSection
      title={`Merge requirements (${blocking} not met)`}
      collapseId="mergeRequirements"
      className="px-2"
    >
      <ul className={`grid grid-cols-[fit-content(60%)_minmax(0,1fr)] gap-x-4 gap-y-0.5 pb-2 text-xs ${PREVIEW_TEXT_INSET}`}>
        {unmet.map((policy, index) => (
          <li key={`${policy.name}:${index}`} className="contents">
            <span
              className={`min-w-0 truncate ${policy.isBlocking ? "" : "text-muted-foreground"}`}
              title={policy.name}
            >
              {policy.name}
              {policy.isBlocking ? null : " (optional)"}
            </span>
            <span
              className={`min-w-0 ${
                policy.isBlocking
                  ? `font-semibold ${STATUS[policy.status]?.className ?? "text-muted-foreground"}`
                  : "font-medium text-muted-foreground"
              }`}
            >
              {policyDetail(policy, reviewers)}
            </span>
          </li>
        ))}
      </ul>
    </PrPreviewSection>
  );
}
