import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MyCreatedPullRequestSummary } from "@/lib/azdoCommands";
import * as commands from "@/lib/azdoCommands";
import { useAgentListScope } from "@/components/agent/agentListScope";
import { useAgentSubject } from "@/components/agent/agentSubject";
import { MyPullRequestsGrid } from "./MyPullRequestsGrid";

afterEach(cleanup);

const writeText = vi.fn(() => Promise.resolve());

beforeEach(() => {
  window.localStorage.clear();
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});

const pr: MyCreatedPullRequestSummary = {
  organizationId: "contoso",
  projectId: "project-1",
  projectName: "Platform",
  repositoryId: "repo-1",
  repositoryName: "azdo-dashboard",
  pullRequestId: 77,
  title: "Add [draft] toggle",
  creationDate: "2026-06-14T00:00:00Z",
  sourceRefName: "refs/heads/feature/x",
  targetRefName: "refs/heads/main",
  webUrl: "https://dev.azure.com/contoso/project/_git/repo/pullrequest/77",
  isDraft: false,
  approvals: 0,
  reviewerCount: 0,
  readyToMerge: false,
};

describe("MyPullRequestsGrid copy shortcuts", () => {
  it("shows a project warning while keeping successful PRs usable", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    client.setQueryData(["myCreatedPullRequests", "contoso"], {
      pullRequests: [pr],
      warnings: ["Restricted"],
    });
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );

    const grid = await screen.findByRole("grid", { name: "My pull requests" });
    expect(screen.getByText("Could not fetch 1 project(s): Restricted.")).toBeTruthy();
    expect(within(grid).getByText(pr.title)).toBeTruthy();
    fireEvent.keyDown(grid, { key: "l" });
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("!77")));
  });

  it("keeps the selected PR when a sync adds a newer one above it", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    const older = { ...pr, pullRequestId: 70, title: "Older change", creationDate: "2026-06-01T00:00:00Z" };
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [pr, older], warnings: [] });
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );
    const grid = await screen.findByRole("grid", { name: "My pull requests" });
    fireEvent.keyDown(grid, { key: "j" });
    const selectedTitle = () =>
      within(grid).getAllByRole("row").find((row) => row.getAttribute("aria-selected") === "true")?.textContent ?? "";
    await waitFor(() => expect(selectedTitle()).toContain("Older change"));
    const newer = { ...pr, pullRequestId: 90, title: "Newest change", creationDate: "2026-07-01T00:00:00Z" };
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [newer, pr, older], warnings: [] });
    await waitFor(() => expect(within(grid).getByText("Newest change")).toBeTruthy());
    expect(selectedTitle()).toContain("Older change");
  });

  it("loads the linked work items only once their dock is unfolded", async () => {
    vi.spyOn(commands, "listPullRequestWorkItems").mockResolvedValue([1201]);
    const preview = vi.spyOn(commands, "getWorkItemPreview");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [pr], warnings: [] });
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );
    const show = await screen.findByRole("button", { name: "Show linked work items" });
    await waitFor(() => expect(show.textContent).toMatch(/\([1-9]/));
    expect(preview).not.toHaveBeenCalled();
    fireEvent.click(show);
    await waitFor(() => expect(preview).toHaveBeenCalled());
    vi.restoreAllMocks();
  });

  it("asks nothing about the PRs passed while the arrow key is held", async () => {
    const review = vi.spyOn(commands, "getPullRequestReview");
    const changes = vi.spyOn(commands, "listPullRequestChanges");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    const pullRequests = [1, 2, 3, 4, 5, 6].map((id) => ({ ...pr, pullRequestId: 100 - id }));
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests, warnings: [] });
    // The last selection is shared between tests: open the list long after the previous test's.
    const now = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 10_000);
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );
    const grid = await screen.findByRole("grid", { name: "My pull requests" });
    now.mockReturnValue(1000);
    for (let i = 0; i < 5; i += 1) fireEvent.keyDown(grid, { key: "ArrowDown" });
    now.mockRestore();
    await waitFor(() => expect(review).toHaveBeenCalledWith(expect.objectContaining({ pullRequestId: 94 })));
    // The first row and the row it stopped on; steps this soon after another selection wait.
    const asked = (spy: { mock: { calls: { pullRequestId: number }[][] } }) =>
      [...new Set(spy.mock.calls.map(([input]) => input.pullRequestId))];
    expect(asked(review)).toEqual([99, 94]);
    expect(asked(changes)).not.toContain(96);
    vi.restoreAllMocks();
  });

  it("keeps the list when a refresh fails, and says so", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [pr], warnings: [] });
    vi.spyOn(commands, "listMyCreatedPullRequests").mockRejectedValue(new Error("Database is locked"));
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );
    await screen.findByRole("grid", { name: "My pull requests" });
    await client.invalidateQueries({ queryKey: ["myCreatedPullRequests"] });
    expect(await screen.findByText(/Database is locked/)).toBeTruthy();
    expect(within(screen.getByRole("grid", { name: "My pull requests" })).getByText(pr.title)).toBeTruthy();
    vi.restoreAllMocks();
  });

  it("jumps between conflicting, CI-failed and ready PRs with N / Shift+N", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    const row = (id: number, title: string, extra: Partial<MyCreatedPullRequestSummary>) => ({
      ...pr, pullRequestId: id, title, creationDate: `2026-06-${id}T00:00:00Z`, ...extra,
    });
    client.setQueryData(["myCreatedPullRequests", "contoso"], {
      pullRequests: [
        row(25, "Waiting one", {}),
        row(24, "Conflicting one", { mergeStatus: "conflicts" }),
        row(23, "Waiting two", { ciStatus: "succeeded" }),
        row(22, "Failing one", { ciStatus: "failed" }),
        row(21, "Ready one", { readyToMerge: true }),
      ],
      warnings: [],
    });
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );
    const grid = await screen.findByRole("grid", { name: "My pull requests" });
    const selected = () =>
      within(grid).getAllByRole("row").find((r) => r.getAttribute("aria-selected") === "true")?.textContent ?? "";
    // Groups put what needs the author first, so the list opens on it.
    await waitFor(() => expect(selected()).toContain("Conflicting one"));
    for (const title of ["Failing one", "Ready one", "Conflicting one"]) {
      fireEvent.keyDown(grid, { key: "n" });
      await waitFor(() => expect(selected()).toContain(title));
    }
    fireEvent.keyDown(grid, { key: "N", shiftKey: true });
    await waitFor(() => expect(selected()).toContain("Ready one"));
  });

  it("copies the selected PR as a Markdown link with L", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [pr], warnings: [] });
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );

    const grid = await screen.findByRole("grid", { name: "My pull requests" });
    fireEvent.keyDown(grid, { key: "l" });

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "[!77 Add draft toggle](https://dev.azure.com/contoso/project/_git/repo/pullrequest/77)",
      ),
    );
    expect(await screen.findByText("Markdown link copied")).toBeTruthy();
  });

  it("opens the folded filter with / like Ctrl+F", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [pr], warnings: [] });
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );

    const grid = await screen.findByRole("grid", { name: "My pull requests" });
    expect(screen.queryByRole("combobox", { name: "Filter pull requests" })).toBeNull();
    fireEvent.keyDown(grid, { key: "/" });

    expect(document.activeElement).toBe(await screen.findByRole("combobox", { name: "Filter pull requests" }));
  });

  it("filters by the PR number as the row shows it (#77)", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    const other = { ...pr, pullRequestId: 80, title: "Other change" };
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [pr, other], warnings: [] });
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );
    const grid = await screen.findByRole("grid", { name: "My pull requests" });
    fireEvent.keyDown(grid, { key: "/" });
    const filter = await screen.findByRole("combobox", { name: "Filter pull requests" });
    fireEvent.change(filter, { target: { value: "#77" } });
    await waitFor(() => expect(within(grid).queryByText("Other change")).toBeNull());
    expect(within(grid).getByText(pr.title)).toBeTruthy();
  });

  it("hides draft PRs with the always-visible Show Drafts checkbox", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    const draft = { ...pr, pullRequestId: 78, title: "WIP refactor", isDraft: true };
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [pr, draft], warnings: [] });
    render(
      <QueryClientProvider client={client}>
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );

    const grid = await screen.findByRole("grid", { name: "My pull requests" });
    expect(within(grid).getByText("WIP refactor")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Show Drafts (1)" }));
    expect(within(grid).queryByText("WIP refactor")).toBeNull();
    expect(within(grid).getByText(pr.title)).toBeTruthy();
    expect(screen.getByText("1 of 2 items")).toBeTruthy();
  });

  it("offers the visible list and the selected PR to the Agent panel", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["activeOrganization"], { id: "contoso" });
    const draft = { ...pr, pullRequestId: 78, title: "WIP refactor", isDraft: true };
    client.setQueryData(["myCreatedPullRequests", "contoso"], { pullRequests: [pr, draft], warnings: [] });
    function Probe() {
      const scope = useAgentListScope();
      const subject = useAgentSubject();
      return (
        <>
          <output data-testid="scope">{scope ? `${scope.id}:${scope.count}` : ""}</output>
          <output data-testid="subject">{subject && subject.kind === "pull-request" ? `${subject.kind}:${subject.id}` : ""}</output>
          <output data-testid="markdown">{scope?.markdown() ?? ""}</output>
        </>
      );
    }
    render(
      <QueryClientProvider client={client}>
        <Probe />
        <MyPullRequestsGrid />
      </QueryClientProvider>,
    );

    await screen.findByRole("grid", { name: "My pull requests" });
    await waitFor(() => expect(screen.getByTestId("scope").textContent).toBe("my-pull-requests:2"));
    expect(screen.getByTestId("subject").textContent).toBe("pull-request:77");
    expect(screen.getByTestId("markdown").textContent).toContain("| !78 | WIP refactor |");

    fireEvent.click(screen.getByRole("checkbox", { name: "Show Drafts (1)" }));
    await waitFor(() => expect(screen.getByTestId("scope").textContent).toBe("my-pull-requests:1"));
  });
});
