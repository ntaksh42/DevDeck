import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrPolicy, PrReviewer, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { PrMergeRequirements, policyDetail } from "./PrMergeRequirements";

afterEach(cleanup);

const policy = (extra: Partial<PrPolicy>): PrPolicy => ({
  name: "Reviewers", status: "rejected", isBlocking: true, minimumApproverCount: null, ...extra,
});

const pr = {
  organizationId: "contoso", projectId: "p", repositoryId: "r", pullRequestId: 101, status: "active",
  webUrl: "https://dev.azure.com/contoso/P/_git/r/pullrequest/101",
} as ReviewPullRequestSummary;

function mount(target = pr) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <PrMergeRequirements pr={target} reviewers={[{ vote: 10 } as PrReviewer]} />
    </QueryClientProvider>,
  );
  return client;
}

describe("PrMergeRequirements", () => {
  it("counts approvals only while some are still missing", () => {
    const two = policy({ minimumApproverCount: 2 });
    expect(policyDetail(two, [{ vote: 10 }, { vote: 0 }])).toBe("1 of 2 approvals");
    expect(policyDetail(two, [{ vote: 10 }, { vote: 5 }])).toBe("Not met");
    expect(policyDetail(policy({ status: "running" }), [])).toBe("Running");
  });

  it("lists the unmet policies and tells optional ones apart", async () => {
    mount();
    expect(await screen.findByText("Merge requirements (2 not met)")).toBeTruthy();
    expect(screen.getByText("1 of 2 approvals").className).toContain("text-destructive");
    const optionalName = screen.getByText(/\(optional\)/);
    expect(optionalName.className).toContain("text-muted-foreground");
    expect(optionalName.nextElementSibling?.className).toContain("text-muted-foreground");
    expect(optionalName.nextElementSibling?.className).not.toContain("text-destructive");
    expect(screen.queryByText("PR build")).toBeNull();
  });

  it("takes no room when everything is met", async () => {
    const client = mount({ ...pr, pullRequestId: 210 });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByText(/Merge requirements/)).toBeNull();
  });
});
