import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { demoThreadsFor } from "@/lib/demo/prReview";
import { PrDiffReviewLoader } from "./PrDiffReviewLoader";

const mockGetChanges = vi.hoisted(() => vi.fn());
const mockGetDiff = vi.hoisted(() => vi.fn());
const mockGetReview = vi.hoisted(() => vi.fn());
const mockListIterations = vi.hoisted(() => vi.fn());
const mockListCommits = vi.hoisted(() => vi.fn());

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  listPullRequestChanges: mockGetChanges,
  getPullRequestFileDiff: mockGetDiff,
  getPullRequestReview: mockGetReview,
  listPullRequestIterations: mockListIterations,
  listPullRequestCommits: mockListCommits,
  listPullRequestChangesSince: vi.fn().mockResolvedValue(null),
  listPullRequestChangesForRange: vi.fn().mockResolvedValue(null),
  getPullRequestFileImages: vi.fn().mockResolvedValue({}),
}));

it("ignores C while an SVG is shown in Image mode and allows commenting in Source mode", async () => {
  const pr = demoReviewPullRequests()[0];
  const svgFile = { path: "/icon.svg", changeType: "edit", originalPath: null };
  mockGetChanges.mockResolvedValue({
    baseCommitId: "base",
    targetCommitId: "head",
    iterationId: 1,
    compareTo: null,
    files: [svgFile],
  });
  mockGetDiff.mockResolvedValue({
    filePath: "/icon.svg",
    baseContent: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    targetContent: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4"/></svg>',
    baseUnavailableReason: null,
    targetUnavailableReason: null,
  });
  mockGetReview.mockResolvedValue({
    description: "",
    reviewers: [],
    participants: [],
    threads: demoThreadsFor(pr.pullRequestId).filter(() => false),
  });
  mockListIterations.mockResolvedValue([]);
  mockListCommits.mockResolvedValue([]);

  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PrDiffReviewLoader pr={pr} initialPath="/icon.svg" onClose={onClose} />
    </QueryClientProvider>,
  );

  // Wait for SVG image view
  expect(await screen.findByAltText("After: /icon.svg")).toBeTruthy();

  const root = screen.getByRole("dialog", { name: /Review files of pull request/i });
  root.focus();
  fireEvent.keyDown(root, { key: "c" });
  expect(screen.queryByPlaceholderText("Write a comment…")).toBeNull();

  // Pressing Escape twice must close the review (no invisible composer swallowing the first Escape).
  fireEvent.keyDown(root, { key: "Escape" });
  fireEvent.keyDown(root, { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();

  // Switching to Source allows line commenting again.
  fireEvent.click(screen.getByRole("button", { name: "Source" }));
  await screen.findByText(/circle/);
  root.focus();
  fireEvent.keyDown(root, { key: "j" });
  fireEvent.keyDown(root, { key: "c" });
  expect(await screen.findByPlaceholderText("Write a comment…")).toBeTruthy();

  // Back in Image mode the box and its lines are gone, so nothing may wait for it to be closed.
  fireEvent.click(screen.getByRole("button", { name: "Image" }));
  expect(screen.queryByPlaceholderText("Write a comment…")).toBeNull();
  onClose.mockClear();
  fireEvent.keyDown(root, { key: "Escape" });
  fireEvent.keyDown(root, { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Source" }));
  expect(screen.queryByPlaceholderText("Write a comment…")).toBeNull();

  // Selected code goes with the lines as well.
  const line = document.querySelector("[data-diff-code-line]")!;
  const range = document.createRange();
  range.selectNodeContents(line);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  fireEvent.mouseUp(line);
  expect(screen.getByRole("button", { name: /Comment selection/ })).toBeTruthy();
  window.getSelection()!.removeAllRanges();
  fireEvent.click(screen.getByRole("button", { name: "Image" }));
  expect(screen.queryByRole("button", { name: /Comment selection/ })).toBeNull();

  // A comment on the whole file is still on screen, so it stays open.
  fireEvent.keyDown(root, { key: "c", altKey: true });
  expect(await screen.findByPlaceholderText("Comment on this file…")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Source" }));
  fireEvent.click(screen.getByRole("button", { name: "Image" }));
  expect(screen.getByPlaceholderText("Comment on this file…")).toBeTruthy();
});
