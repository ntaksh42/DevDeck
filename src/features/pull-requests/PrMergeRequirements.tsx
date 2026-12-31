import { useQuery } from "@tanstack/react-query";
import {
  commandErrorMessage,
  listPullRequestPolicies,
  prLocator,
  type PrPolicy,
  type PrReviewer,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { ShortcutHint } from "@/components/ShortcutHint";
import { navigateToPipelineRun } from "@/lib/crossLinks";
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

/** The run to open for a build that failed; null for any other policy. */
export function failedRun(policy: PrPolicy): { buildId: number; definitionId: number } | null {
  const failed = policy.status === "rejected" || policy.status === "broken";
  return failed && policy.buildId != null && policy.buildDefinitionId != null
    ? { buildId: policy.buildId, definitionId: policy.buildDefinitionId }
    : null;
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
      <>
      <OpenRunKey blocked="The merge requirements could not be read." />
      <p className="px-3 py-1 text-2xs text-muted-foreground">
        Could not read the merge requirements: {commandErrorMessage(query.error)}
      </p>
      </>
    );
  }
  const unmet = (query.data ?? []).filter((policy) => policy.status !== "approved");
  const blocking = unmet.filter((policy) => policy.isBlocking).length;
  // The key opens the first one; the others have only their button.
  const firstFailed = unmet.find(failedRun);
  const openRun = (policy: PrPolicy) => {
    const run = failedRun(policy);
    if (run) navigateToPipelineRun({ organizationId: pr.organizationId, projectId: pr.projectId, ...run });
  };
  // Outside the section, which can be collapsed.
  const key = query.isLoading
    ? <OpenRunKey blocked="The merge requirements are still loading." />
    : firstFailed ? <OpenRunKey onOpen={() => openRun(firstFailed)} /> : null;
  if (blocking === 0) return key;

  return (
    <>
    {key}
    <PrPreviewSection
      title={`Merge requirements (${blocking} not met)`}
      collapseId="mergeRequirements"
      className="px-2"
    >
      <div className="[container-type:inline-size]">
      <ul className={`grid grid-cols-[fit-content(60%)_minmax(0,1fr)] items-baseline gap-x-4 gap-y-0.5 pb-2 text-xs ${PREVIEW_TEXT_INSET}`}>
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
              {failedRun(policy) ? <OpenRunButton name={policy.name} primary={policy === firstFailed} onOpen={() => openRun(policy)} /> : null}
            </span>
          </li>
        ))}
      </ul>
      </div>
    </PrPreviewSection>
    </>
  );
}

/** What Shift+Enter presses, see `clickAction`; `blocked` tells why there is nothing to open yet. */
function OpenRunKey({ onOpen, blocked }: { onOpen?: () => void; blocked?: string }) {
  return <button type="button" hidden data-pr-action="open-run" disabled={!!blocked} title={blocked} onClick={onOpen} />;
}

function OpenRunButton({ name, primary, onOpen }: { name: string; primary: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Open the failed run of ${name}`}
      aria-keyshortcuts={primary ? "Shift+Enter" : undefined}
      title={primary ? "Open run (Shift+Enter)" : undefined}
      onClick={onOpen}
      className="ml-2 inline-flex h-5 whitespace-nowrap items-center gap-1 rounded border border-border bg-card px-1.5 font-medium text-link hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring"
    >
      Open run {primary ? <span className="hidden [@container(min-width:26rem)]:inline-flex"><ShortcutHint>Shift+Enter</ShortcutHint></span> : null}
    </button>
  );
}
