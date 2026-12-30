import type { PrPolicy } from "@/lib/azdoCommands";

const policy = (
  name: string,
  status: string,
  extra: Partial<Omit<PrPolicy, "name" | "status">> = {},
): PrPolicy => ({ name, status, isBlocking: true, minimumApproverCount: null, buildId: null, buildDefinitionId: null, ...extra });

export function demoPrPolicies(pullRequestId = 0): PrPolicy[] {
  // #210 is the demo's "Ready to merge" pull request.
  if (pullRequestId === 210) {
    return [policy("Minimum number of reviewers", "approved", { minimumApproverCount: 1 }), policy("PR build", "approved")];
  }
  return [
    policy("Minimum number of reviewers", "rejected", { minimumApproverCount: 2 }),
    policy("Comment requirements", "rejected"),
    policy("Work item linking", "rejected", { isBlocking: false }),
    // #101 is the demo pull request with a failed check; its run is in the demo pipelines.
    pullRequestId === 101
      ? policy("PR build", "rejected", { buildId: 1002, buildDefinitionId: 1 })
      : policy("PR build", "approved"),
  ];
}
