import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getLinkedPullRequestStatus,
  type LinkedPullRequestStatus,
  type WorkItemPreview,
  type WorkItemSummary,
} from "@/lib/azdoCommands";
import { LinkedPullRequestBadge } from "./LinkedPullRequestBadge";
import { WorkItemPullRequestsSection } from "./WorkItemPreviewLinkedSections";

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  getLinkedPullRequestStatus: vi.fn(),
}));
const lookup = vi.mocked(getLinkedPullRequestStatus);

const merged: LinkedPullRequestStatus = {
  pullRequestId: 9001,
  title: "Stop retrying",
  status: "completed",
  isDraft: false,
  closedDate: null,
  targetBranch: "main",
  approvals: 1,
  reviewerCount: 1,
  approved: true,
  changesRequested: false,
  hasConflicts: false,
  ciStatus: null,
  openCommentCount: null,
  myVoteLabel: "Approved",
};

function renderWithQueries(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const item = (overrides: Partial<WorkItemSummary>) =>
  ({ organizationId: "org", id: 1, hasActivePullRequest: false, hasDraftPullRequest: false, ...overrides }) as WorkItemSummary;

beforeEach(() => {
  lookup.mockReset();
  localStorage.clear();
});

describe("LinkedPullRequestBadge", () => {
  it("looks up the linked pull request without its comments and names its state", async () => {
    lookup.mockResolvedValue(merged);
    renderWithQueries(<LinkedPullRequestBadge item={item({ pullRequestIds: [9001] })} />);
    expect(await screen.findByText("Merged")).toBeTruthy();
    expect(lookup).toHaveBeenCalledWith({ organizationId: "org", pullRequestId: 9001, includeComments: false });
  });

  it("spells out a state that waits for the owner", async () => {
    lookup.mockResolvedValue({ ...merged, status: "active", changesRequested: true, approved: false });
    renderWithQueries(<LinkedPullRequestBadge item={item({ pullRequestIds: [9001] })} />);
    expect(await screen.findByText("Waiting")).toBeTruthy();
    expect(screen.getByText("Changes requested").className).toBe("sr-only");
  });

  it("never looks up a row that was scrolled past", async () => {
    const { unmount } = renderWithQueries(<LinkedPullRequestBadge item={item({ pullRequestIds: [9001] })} />);
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(lookup).not.toHaveBeenCalled();
  });

  it("falls back to the synced marker when the lookup fails", async () => {
    lookup.mockRejectedValue(new Error("offline"));
    renderWithQueries(
      <LinkedPullRequestBadge item={item({ pullRequestIds: [101], hasActivePullRequest: true })} />,
    );
    await waitFor(() => expect(lookup).toHaveBeenCalled());
    expect(await screen.findByRole("img", { name: "Has linked PR (Active)" })).toBeTruthy();
  });
});

describe("LinkedPullRequestBadge with marks turned off", () => {
  it("hides the chosen marks", async () => {
    localStorage.setItem("azdodeck:hiddenPrMarks", "Merged");
    lookup.mockResolvedValue(merged);
    renderWithQueries(<LinkedPullRequestBadge item={item({ pullRequestIds: [9001] })} />);
    await waitFor(() => expect(lookup).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("Merged")).toBeNull();
  });
});

describe("LinkedPullRequestBadge with several pull requests", () => {
  it("does not say Merged while another one could not be read", async () => {
    lookup.mockImplementation(({ pullRequestId }) =>
      pullRequestId === 9001 ? Promise.resolve(merged) : Promise.reject(new Error("offline")),
    );
    renderWithQueries(
      <LinkedPullRequestBadge item={item({ pullRequestIds: [101, 9001], hasActivePullRequest: true })} />,
    );
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("Merged")).toBeNull();
    expect(screen.getByRole("img", { name: "Has linked PR (Active)" })).toBeTruthy();
  });
});

describe("WorkItemPullRequestsSection", () => {
  it("updates the mark of the row with what it read", async () => {
    const active = { ...merged, status: "active", approved: false };
    lookup.mockImplementation(({ includeComments }) =>
      Promise.resolve(includeComments ? { ...active, ciStatus: "failed" } : active),
    );
    const client = new QueryClient();
    const ui = (open: boolean) => (
      <QueryClientProvider client={client}>
        <LinkedPullRequestBadge item={item({ pullRequestIds: [9001] })} />
        {open ? <WorkItemPullRequestsSection preview={preview} /> : null}
      </QueryClientProvider>
    );
    const { rerender } = render(ui(false));
    expect(await screen.findByText("In review")).toBeTruthy();
    rerender(ui(true));
    expect(await screen.findByText("CI ✕")).toBeTruthy();
  });

  const preview = {
    organizationId: "org",
    pullRequests: [
      { pullRequestId: 9001, repositoryId: null, title: null, status: null, myVoteLabel: null, webUrl: "https://x" },
    ],
  } as unknown as WorkItemPreview;

  it("names a merged pull request the local cache does not have, with my vote", async () => {
    lookup.mockResolvedValue(merged);
    renderWithQueries(<WorkItemPullRequestsSection preview={preview} />);
    expect(await screen.findByText("Stop retrying")).toBeTruthy();
    expect(screen.getByText("Completed")).toBeTruthy();
    expect(screen.getByText("✓ You approved")).toBeTruthy();
  });

  it("keeps the browser link when the status cannot be read", async () => {
    lookup.mockRejectedValue(new Error("offline"));
    renderWithQueries(<WorkItemPullRequestsSection preview={preview} />);
    expect(await screen.findByText(/could not load/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /9001/ }).disabled).toBe(false);
  });
});
