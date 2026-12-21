import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { fileDiffQuery } from "./fileDiffQuery";
import { LineHistoryPanel } from "./LineHistoryPanel";
import { traceLine } from "./lineOrigin";

const api = vi.hoisted(() => ({
  listFileCommits: vi.fn(),
  getPullRequestFileDiff: vi.fn(),
  openExternalUrl: vi.fn(),
}));
vi.mock("@/lib/openExternal", () => api);
vi.mock("@/lib/azdoCommands", async original => ({ ...await original<typeof import("@/lib/azdoCommands")>(), ...api }));

const pr = demoReviewPullRequests()[0];
const target = { path: "/file", commitId: "0", line: 1, text: "current" };
const first = { commitId: "0", comment: "initial", webUrl: "https://example.org/commit" };
let client: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient();
  api.listFileCommits.mockResolvedValue([first]);
  api.getPullRequestFileDiff.mockResolvedValue({ targetContent: "current" });
});
function show(text = "current") {
  render(<QueryClientProvider client={client}>
    <LineHistoryPanel pr={pr} target={{ ...target, text }} onClose={vi.fn()} />
  </QueryClientProvider>);
}

it("opens the introducing commit and marks the file boundary", async () => {
  show(" ");
  expect(screen.getByText("(blank line)")).toBeTruthy();
  expect(screen.getByText(/Comparing older/)).toBeTruthy();
  expect(await screen.findByText(/added or renamed/)).toBeTruthy();
  expect(screen.getByText(/Unknown/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("option"), { key: "Enter" });
  expect(api.openExternalUrl).toHaveBeenCalledWith(first.webUrl);
});

it.each([null, "rename"])("shows the replacing PR with title %s", async pullRequestTitle => {
  api.listFileCommits.mockResolvedValue([{ ...first, pullRequestTitle, pullRequestId: 13,
    authorName: "Sam", authorDate: "2026-01-01" }, { commitId: "1" }]);
  api.getPullRequestFileDiff.mockImplementation(({ targetCommitId }) => ({
    targetContent: targetCommitId === "0" ? "const value = 2;" : "const value = 1;",
  }));
  show("const value = 2;");
  expect(await screen.findByText("const value = 1;")).toBeTruthy();
  expect(screen.getByText(/!13/).textContent).toContain(pullRequestTitle ?? "!13");
  fireEvent.click(screen.getByText(/Open pull request/));
  expect(api.openExternalUrl).toHaveBeenCalledWith(first.webUrl);
});

it("reports unavailable versions", async () => {
  api.getPullRequestFileDiff.mockResolvedValue({ targetUnavailableReason: "binary" });
  show();
  expect(await screen.findByText(/cannot be shown as text/)).toBeTruthy();
});

it("does not open a link when history runs out", async () => {
  api.listFileCommits.mockResolvedValue([]);
  show();
  expect(await screen.findByText(/last 0 commits/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("option"), { key: "Enter" });
  expect(api.openExternalUrl).not.toHaveBeenCalled();
});

const trace = (line = 1) => traceLine(client, pr, target, line, new AbortController().signal);
it("distinguishes the history limit from file creation", async () => {
  api.listFileCommits.mockResolvedValue(Array.from({ length: 40 }, (_, i) => ({ commitId: String(i) })));
  expect(await trace()).toEqual({ commit: null, previous: null, searched: 40, fileStart: false });
  expect(api.getPullRequestFileDiff).toHaveBeenCalledTimes(40);
});

it("stops at a missing parent", async () => {
  api.listFileCommits.mockResolvedValue([first, { commitId: "1" }]);
  api.getPullRequestFileDiff.mockResolvedValueOnce({ targetContent: "current" })
    .mockResolvedValueOnce({ targetUnavailableReason: "missing" });
  expect(await trace()).toMatchObject({ commit: first, fileStart: true });
});

it("distinguishes inserted lines from out-of-range lines", async () => {
  api.listFileCommits.mockResolvedValue([first, { commitId: "1" }]);
  api.getPullRequestFileDiff.mockResolvedValueOnce({ targetContent: "current\nprior" })
    .mockResolvedValueOnce({ targetContent: "prior" });
  show();
  expect(await screen.findByText("initial")).toBeTruthy();
  expect(screen.queryByText("It replaced")).toBeNull();
  expect(screen.queryByText(/added or renamed/)).toBeNull();
  await expect(trace(3)).rejects.toThrow(/not in this version/);
});

it("uses edit defaults without file metadata", async () => {
  await fileDiffQuery(pr, undefined, null).queryFn();
  expect(api.getPullRequestFileDiff).toHaveBeenCalledWith(expect.objectContaining({
    filePath: "", originalPath: null, changeType: "edit",
  }));
});

it("keeps a replaced blank line visible", async () => {
  client.setQueryData(["lineOrigin", pr.organizationId, pr.repositoryId, target.path, target.commitId, 1],
    { commit: first, previous: "", fileStart: false, searched: 1 });
  show();
  expect(screen.getByText("It replaced").nextElementSibling?.textContent).toBe(" ");
});
