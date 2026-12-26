import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { useOpenFileDiff } from "./diff-review/usePrDiffData";
import { PrCodeSnippet } from "./PrCodeSnippet";

const api = vi.hoisted(() => ({ listPullRequestChanges: vi.fn(), getPullRequestFileDiff: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (original) => ({ ...(await original<typeof import("@/lib/azdoCommands")>()), ...api }));

const pr = demoReviewPullRequests()[0];
const file = { path: "/one.ts", originalPath: "/before.ts", changeType: "rename", contentId: null, changeTrackingId: null };
const changes = { baseCommitId: "base", targetCommitId: "head", iterationId: 1, compareTo: 0, files: [file] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime(60_000);
  api.listPullRequestChanges.mockReset().mockResolvedValue(changes);
  api.getPullRequestFileDiff.mockReset().mockImplementation(async ({ filePath }) => ({
    filePath, baseContent: "old", targetContent: `code of ${filePath}`, baseUnavailableReason: null, targetUnavailableReason: null,
  }));
});
afterEach(() => vi.useRealTimers());

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it("shares the file with the review, which finds it again within half an hour", async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const snippet = render(<PrCodeSnippet {...pr} filePath="/one.ts" line={1} onNewSide />, { wrapper });
  await wait(10);
  expect(screen.getByText("code of /one.ts")).toBeTruthy();
  expect(api.getPullRequestFileDiff).toHaveBeenCalledTimes(1);
  expect(api.getPullRequestFileDiff).toHaveBeenCalledWith(expect.objectContaining({ originalPath: "/before.ts", changeType: "rename" }));
  snippet.unmount();

  await wait(20 * 60_000);
  const review = renderHook(() => useOpenFileDiff(pr, changes, file, null), { wrapper });
  expect(review.result.current.data?.targetContent).toBe("code of /one.ts");
  await wait(1000);
  expect(api.getPullRequestFileDiff).toHaveBeenCalledTimes(1);
  review.unmount();

  // Kept for a while, not for good.
  await wait(31 * 60_000);
  expect(client.getQueryCache().findAll({ queryKey: ["prFileDiff"] })).toHaveLength(0);
});

it("shows the code of a file the latest version did not touch", async () => {
  render(<PrCodeSnippet {...pr} filePath="/other.ts" line={1} onNewSide />, {
    wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>,
  });
  await wait(10);
  expect(screen.getByText("code of /other.ts")).toBeTruthy();
  expect(api.getPullRequestFileDiff).toHaveBeenCalledWith(expect.objectContaining({ originalPath: null, changeType: "edit", baseCommitId: "base" }));
});
