import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { LinkedWorkItemsPanel } from "./LinkedWorkItemsPanel";

const api = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (original) => {
  const actual = await original<typeof import("@/lib/azdoCommands")>();
  api.read.mockImplementation(actual.getWorkItemPreview);
  return { ...actual, getWorkItemPreview: api.read };
});

afterEach(cleanup);

const pr: ReviewPullRequestSummary = {
  organizationId: "contoso",
  projectId: "project-1",
  projectName: "Platform",
  repositoryId: "repo-1",
  repositoryName: "azdo-dashboard",
  pullRequestId: 101,
  title: "Test PR",
  createdBy: "Author",
  creationDate: "2026-06-14T00:00:00Z",
  targetRefName: "main",
  webUrl: "https://dev.azure.com/contoso/project/_git/repo/pullrequest/101",
  myVote: 0,
  myVoteLabel: "No vote",
  myIsRequired: false,
  isDraft: false,
  mergeStatus: null,
  ciStatus: null,
  ciContext: null,
  ciCheckCount: 0,
};

describe("LinkedWorkItemsPanel", () => {
  it("returns from a single item with ArrowUp and leaves text editing alone", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const key = [pr.organizationId, pr.repositoryId, pr.pullRequestId];
    client.setQueryData(["prWorkItems", ...key], [118]);
    client.setQueryData(["prReview", ...key], { description: "" });
    client.setQueryData(["prCommits", ...key], []);
    const { container } = render(
      <QueryClientProvider client={client}>
        <div data-primary-grid="true"><div role="row" tabIndex={0} /></div>
        <LinkedWorkItemsPanel pr={pr} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelector("[data-linked-work-items] [data-primary-preview]")).toBeTruthy());
    const preview = container.querySelector<HTMLElement>("[data-linked-work-items] [data-primary-preview]")!;
    const input = preview.appendChild(document.createElement("textarea"));
    input.focus();
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(document.activeElement).toBe(input);
    preview.focus();
    fireEvent.keyDown(preview, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByRole("row"));
  });

  it("lets the user pick between multiple linked work items with the arrow keys", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <LinkedWorkItemsPanel pr={pr} />
      </QueryClientProvider>,
    );
    // Demo API links 123 and 118; the demo description also mentions AB#187.
    const group = await screen.findByRole("radiogroup", { name: "Linked work items" });
    const radios = await screen.findAllByRole("radio");
    expect(radios).toHaveLength(3);
    // Sorted by id: 118 first, selected by default.
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(group, { key: "ArrowDown" });
    await waitFor(() =>
      expect(screen.getAllByRole("radio")[1].getAttribute("aria-checked")).toBe("true"),
    );
  });

  it("reads only the work item shown in full and lists the others by summary", async () => {
    api.read.mockClear();
    const read = () => api.read.mock.calls.map(([input]) => input.workItemId);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><LinkedWorkItemsPanel pr={pr} /></QueryClientProvider>);
    const radios = await screen.findAllByRole("radio");
    await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
    expect(radios[1].textContent).not.toBe("#123");
    expect(read()).toEqual([118]);
    fireEvent.click(radios[1]);
    await waitFor(() => expect(read()).toEqual([118, 123]));
  });
});
