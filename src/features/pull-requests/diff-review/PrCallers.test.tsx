import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { PrCallers } from "./PrCallers";

vi.mock("@/lib/azdoCommands", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/azdoCommands")>(),
  searchPrCallerFiles: vi.fn().mockRejectedValue(new Error("offline")),
  listPullRequestChanges: async () => ({
    targetCommitId: "head", baseCommitId: "base",
    files: [{ path: "/app.ts", changeType: "edit" }, { path: "/old.ts", changeType: "delete" }],
  }),
  getPullRequestFileDiff: async () => ({ targetContent: "await retry();" }),
}));

it("retains current PR callers and skips deleted files if Code Search fails", async () => {
  const pr = { organizationId: "org", repositoryId: "repo", projectId: "project", pullRequestId: 42 } as ReviewPullRequestSummary;
  render(<QueryClientProvider client={new QueryClient()}>
    <PrCallers pr={pr} name="retry" names={["retry"]} onChange={vi.fn()} close={vi.fn()} />
  </QueryClientProvider>);
  expect(await screen.findByRole("button", { name: /app.ts:1/ })).not.toBeNull();
  expect(screen.queryByText(/old.ts/)).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("Code Search is unavailable.");
});
