import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrPolicy, PrReviewer, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { NAVIGATE_PIPELINE_RUN_EVENT } from "@/lib/crossLinks";
import { failedRun, PrMergeRequirements, policyDetail } from "./PrMergeRequirements";

afterEach(cleanup);

const policy = (extra: Partial<PrPolicy>): PrPolicy => ({
  name: "Reviewers", status: "rejected", isBlocking: true, minimumApproverCount: null, buildId: null, buildDefinitionId: null, ...extra,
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
    expect(await screen.findByText("Merge requirements (3 not met)")).toBeTruthy();
    expect(screen.getByText("1 of 2 approvals").className).toContain("text-destructive");
    const optionalName = screen.getByText(/\(optional\)/);
    expect(optionalName.className).toContain("text-muted-foreground");
    expect(optionalName.nextElementSibling?.className).toContain("text-muted-foreground");
    expect(optionalName.nextElementSibling?.className).not.toContain("text-destructive");
    expect(screen.getByText("PR build")).toBeTruthy();
  });

  it("opens the run of a failed build", async () => {
    const opened = vi.fn();
    window.addEventListener(NAVIGATE_PIPELINE_RUN_EVENT, opened);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Open the failed run of PR build" }));
    window.removeEventListener(NAVIGATE_PIPELINE_RUN_EVENT, opened);
    expect(opened.mock.calls[0][0].detail).toEqual({ organizationId: "contoso", projectId: "p", definitionId: 1, buildId: 1002 });
  });

  it("keeps the key working while the section is collapsed, and tells while loading", async () => {
    localStorage.clear();
    const opened = vi.fn();
    window.addEventListener(NAVIGATE_PIPELINE_RUN_EVENT, opened);
    mount();
    const key = () => document.querySelector<HTMLButtonElement>('[data-pr-action="open-run"]')!;
    expect(key().title).toContain("still loading");
    fireEvent.click(await screen.findByRole("button", { name: /Merge requirements/ }));
    expect(screen.queryByText("PR build")).toBeNull();
    key().click();
    window.removeEventListener(NAVIGATE_PIPELINE_RUN_EVENT, opened);
    localStorage.clear();
    expect(opened).toHaveBeenCalledOnce();
  });

  it("offers a run only for a build that failed and has one", () => {
    const run = { buildId: 5, buildDefinitionId: 2 };
    expect(failedRun(policy(run))).toEqual({ buildId: 5, definitionId: 2 });
    expect(failedRun(policy({ ...run, status: "running" }))).toBeNull();
    expect(failedRun(policy({ ...run, buildId: null }))).toBeNull();
  });

  it("takes no room when everything is met", async () => {
    const client = mount({ ...pr, pullRequestId: 210 });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByText(/Merge requirements/)).toBeNull();
  });
});
