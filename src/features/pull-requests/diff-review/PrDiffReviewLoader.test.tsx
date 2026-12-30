import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { PrDiffReviewLoader } from "./PrDiffReviewLoader";

const { releaseView, viewReady, getFileDiff, getChanges } = vi.hoisted(() => {
  let releaseView!: () => void;
  const viewReady = new Promise<void>((resolve) => { releaseView = resolve; });
  return { releaseView, viewReady, getFileDiff: vi.fn(), getChanges: vi.fn() };
});

vi.mock("./PrDiffReview", async (importOriginal) => {
  await viewReady;
  return importOriginal();
});

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  listPullRequestChanges: getChanges,
  getPullRequestFileDiff: getFileDiff,
}));

it("fetches the selected file while the review screen is loading and reuses it after mounting", async () => {
  const pr = demoReviewPullRequests()[0];
  const path = "/src/second.txt";
  getChanges.mockResolvedValue({
    baseCommitId: "base",
    targetCommitId: "head",
    files: ["/src/first.txt", path].map((path) => ({ path, originalPath: null, changeType: "edit" })),
  });
  getFileDiff.mockResolvedValue({
    filePath: path,
    baseContent: "old text",
    targetContent: "diff loaded early",
    baseUnavailableReason: null,
    targetUnavailableReason: null,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrDiffReviewLoader pr={pr} initialPath={path} fallback={<p>Loading diff</p>} onClose={() => {}} />
    </QueryClientProvider>,
  );

  try {
    await waitFor(() => expect(getFileDiff).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ filePath: path, baseCommitId: "base", targetCommitId: "head" }),
    ));
    expect(screen.getByText("Loading diff")).toBeTruthy();
  } finally {
    releaseView();
  }
  expect(await screen.findByRole("dialog", { name: /Review files of pull request/i })).toBeTruthy();
  expect(getFileDiff.mock.calls.filter(([input]) => input.filePath === path)).toHaveLength(1);
});
