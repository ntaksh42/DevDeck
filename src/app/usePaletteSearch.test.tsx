import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Organization } from "@/lib/azdoCommands";

const searchWiki = vi.fn();
const searchAll = vi.fn();
const searchLocalIndex = vi.fn();
const getActiveOrganization = vi.fn();
const listActionInboxItems = vi.fn();
const setActionInboxItemState = vi.fn();

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  searchWiki: (...args: unknown[]) => searchWiki(...args),
  searchAll: (...args: unknown[]) => searchAll(...args),
  searchLocalIndex: (...args: unknown[]) => searchLocalIndex(...args),
  getActiveOrganization: () => getActiveOrganization(),
  listActionInboxItems: (...args: unknown[]) => listActionInboxItems(...args),
  setActionInboxItemState: (...args: unknown[]) => setActionInboxItemState(...args),
}));

import { usePaletteSearch } from "./usePaletteSearch";
import { NAVIGATE_SEARCH_EVENT, NAVIGATE_WORK_ITEM_EVENT } from "@/lib/crossLinks";
import { OPEN_LINKED_DIFF } from "@/features/pull-requests/diff-review/openPrDiffReview";

const organizations = [
  { id: "org-1", name: "first" },
  { id: "org-2", name: "second" },
] as unknown as Organization[];
const openedWorkItem = vi.fn();
const openedDiff = vi.fn();
window.addEventListener(NAVIGATE_WORK_ITEM_EVENT, (event) => openedWorkItem((event as CustomEvent).detail));
window.addEventListener(OPEN_LINKED_DIFF, (event) => openedDiff((event as CustomEvent).detail));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const nothingLocal = { workItems: [], pullRequests: [], elapsedMs: 0 };
beforeEach(() => {
  searchLocalIndex.mockReset().mockResolvedValue(nothingLocal);
});

describe("usePaletteSearch wiki search", () => {
  const hit = {
    fileName: "Deploy-Guide.md",
    pagePath: "/Deploy Guide",
    projectId: "p-1",
    projectName: "Platform",
    wikiId: "w-1",
    wikiName: "Platform.wiki",
    webUrl: "https://dev.azure.com/contoso/Platform/_wiki/wikis/Platform.wiki?pagePath=%2FDeploy%20Guide",
  };

  beforeEach(() => {
    searchWiki.mockReset();
    getActiveOrganization.mockReset().mockResolvedValue(organizations[1]);
  });
  afterEach(cleanup);

  it("lists wiki pages behind the wiki: prefix and opens the in-app preview", async () => {
    searchWiki.mockResolvedValue({ count: 1, results: [hit], notice: null });
    const opened = vi.fn();
    window.addEventListener("azdodeck:wiki:open-page", opened);
    const { result } = renderHook(() => usePaletteSearch(true, organizations), {
      wrapper,
    });

    act(() => result.current.setPaletteSearchText("wiki: deploy"));

    await waitFor(() => {
      expect(result.current.paletteSearchItems.map((item) => item.label)).toEqual([
        "/Deploy Guide",
      ]);
    });
    expect(searchWiki).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: "org-2", query: "deploy" }),
    );

    act(() => result.current.paletteSearchItems[0].run());
    window.removeEventListener("azdodeck:wiki:open-page", opened);
    expect(opened).toHaveBeenCalledTimes(1);
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toEqual({
      organizationId: "org-2",
      hit,
    });
  });

  it("shows a single unavailable row when wiki search fails", async () => {
    searchWiki.mockRejectedValue(new Error("403"));
    const { result } = renderHook(() => usePaletteSearch(true, organizations), {
      wrapper,
    });

    act(() => result.current.setPaletteSearchText("wiki: deploy"));

    await waitFor(() => {
      expect(result.current.paletteSearchItems.map((item) => item.label)).toEqual([
        "Wiki Search is unavailable",
      ]);
    });
  });
});

describe("usePaletteSearch pasted links", () => {
  const linkedOrganizations = [
    { id: "org-1", name: "contoso", baseUrl: "https://dev.azure.com/contoso" },
  ] as unknown as Organization[];

  beforeEach(() => {
    searchAll.mockReset().mockResolvedValue({ workItems: [], pullRequests: [{ pullRequestId: 123, organizationId: "org-1", title: "Live PR" }], totals: { workItems: 0, pullRequests: 1 }, warnings: [] });
    getActiveOrganization.mockReset().mockResolvedValue(linkedOrganizations[0]);
    openedDiff.mockReset();
  });
  afterEach(cleanup);

  it("opens a pasted pull request URL instead of searching the text", async () => {
    const { result } = renderHook(
      () => usePaletteSearch(true, linkedOrganizations),
      { wrapper },
    );

    act(() =>
      result.current.setPaletteSearchText(
        "https://dev.azure.com/contoso/Web/_git/site/pullrequest/123",
      ),
    );

    await waitFor(() => {
      expect(result.current.paletteSearchItems.map((item) => item.label)).toEqual([
        "Open pull request !123",
      ]);
    });
    expect(result.current.paletteSearchEnabled).toBe(false);
    expect(searchAll).not.toHaveBeenCalled();

    act(() => result.current.paletteSearchItems[0].run());
    expect(openedDiff).toHaveBeenCalledWith({ organizationId: "org-1", pullRequestId: 123 });
  });
});

describe("usePaletteSearch opening results", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    getActiveOrganization.mockResolvedValue(organizations[0]);
    searchAll.mockResolvedValue({
      workItems: [{ id: 42, organizationId: "org-2", title: "Target item" }],
      pullRequests: [{ pullRequestId: 43, organizationId: "org-2", repositoryId: "repo", title: "Target PR" }],
      totals: { workItems: 1, pullRequests: 1 },
    });
  });
  afterEach(cleanup);

  it("opens a work item in the dialog and a pull request in the diff review", async () => {
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("target"));
    await waitFor(() => expect(result.current.paletteSearchItems).toHaveLength(2));
    act(() => result.current.paletteSearchItems[0].run());
    expect(openedWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org-2", workItemId: 42, item: expect.objectContaining({ title: "Target item" }),
    }));
    act(() => result.current.paletteSearchItems[1].run());
    expect(openedDiff).toHaveBeenCalledWith({ organizationId: "org-2", repositoryId: "repo", pullRequestId: 43 });
  });

  it("only lists recent items from the current organization", async () => {
    window.localStorage.setItem("azdodeck:workItems:recent", JSON.stringify(["org-1", "org-2"].map((organizationId) => ({
      key: `${organizationId}:p:42`, id: 42, organizationId, projectId: "p", projectName: "Project",
      title: "Target", viewedAt: new Date().toISOString(), webUrl: null,
    }))));
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    await waitFor(() => expect(result.current.paletteRecentItems).toHaveLength(1));
    act(() => result.current.paletteRecentItems[0].run());
    expect(openedWorkItem).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "org-1", workItemId: 42 }));
  });

  it("scopes normal searches to the active organization", async () => {
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("target"));
    await waitFor(() => expect(searchAll).toHaveBeenCalledWith({ organizationId: "org-1", query: "target", kind: "workItems" }));
    expect(searchAll).toHaveBeenCalledWith({ organizationId: "org-1", query: "target", kind: "pullRequests" });
    expect(searchAll).toHaveBeenCalledTimes(2);
  });

  const local = (id: number, title: string, more = {}) => ({ id, organizationId: "org-1", title, changedDate: "2026-01-01", ...more });

  it("shows synced items before Azure DevOps is asked, and adds its answers below without repeats", async () => {
    searchLocalIndex.mockResolvedValue({ ...nothingLocal, workItems: [local(7, "Old target")] });
    searchAll.mockImplementation(async ({ kind }: { kind: string }) => ({
      workItems: kind === "workItems" ? [local(8, "Newer target", { changedDate: "2026-02-01" }), local(7, "Old target")] : [],
      pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [],
    }));
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    await waitFor(() => expect(getActiveOrganization).toHaveBeenCalled());
    act(() => result.current.setPaletteSearchText("target"));
    await waitFor(() => expect(result.current.paletteSearchItems.map((item) => item.label)).toEqual(["#7 Old target"]));
    expect(searchAll).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.paletteSearchItems.map((item) => item.label)).toEqual(["#7 Old target", "#8 Newer target"]));
  });

  it("puts recently opened items first, then the user's own, and finds them by any word", async () => {
    getActiveOrganization.mockResolvedValue({ ...organizations[0], authenticatedUserDisplayName: "Sato" });
    window.localStorage.setItem("azdodeck:workItems:recent", JSON.stringify([{
      key: "org-1:p:1", id: 1, organizationId: "org-1", projectId: "p", projectName: "P", title: "Pay old", viewedAt: "2026-01-01", webUrl: null,
    }]));
    searchLocalIndex.mockResolvedValue({ ...nothingLocal, workItems: [
      local(3, "Pay newest", { assignedTo: "Kim", tags: "x sato", changedDate: "2026-03-01" }),
      local(2, "Pay mine", { assignedTo: "Sato" }),
      local(1, "Pay old", { assignedTo: "Sato" }),
      local(4, "Pay nobody"),
    ] });
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    await waitFor(() => expect(result.current.paletteRecentItems).toHaveLength(1));
    act(() => result.current.setPaletteSearchText("sato pay"));
    await waitFor(() => expect(result.current.paletteSearchItems.map((item) => item.label)).toEqual(["#1 Pay old", "#2 Pay mine", "#3 Pay newest"]));
  });

  it("shows the newer state of a synced pull request and stops offering a vote on it", async () => {
    const pr = { pullRequestId: 43, organizationId: "org-1", repositoryId: "repo", title: "Target PR", status: "active" };
    searchLocalIndex.mockResolvedValue({ ...nothingLocal, pullRequests: [pr] });
    searchAll.mockResolvedValue({ workItems: [], pullRequests: [{ ...pr, status: "completed" }], totals: { workItems: 0, pullRequests: 1 }, warnings: [] });
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("pr:43"));
    await waitFor(() => expect(result.current.paletteSearchItems).toHaveLength(3));
    await waitFor(() => expect(result.current.paletteSearchItems).toHaveLength(1));
    expect(result.current.paletteSearchItems[0].item?.state).toBe("Completed");
  });

  it("hides PR approve and reject actions in read-only mode", async () => {
    const pr = { pullRequestId: 43, organizationId: "org-1", repositoryId: "repo", title: "Target PR", status: "active" };
    searchLocalIndex.mockResolvedValue({ ...nothingLocal, pullRequests: [pr] });
    searchAll.mockResolvedValue({ workItems: [], pullRequests: [pr], totals: { workItems: 0, pullRequests: 1 }, warnings: [] });
    const { result } = renderHook(() => usePaletteSearch(true, organizations, false, true), { wrapper });
    act(() => result.current.setPaletteSearchText("pr:43"));
    await waitFor(() => expect(result.current.paletteSearchItems.map((item) => item.label)).toEqual(["!43 Target PR"]));
    expect(result.current.paletteSearchItems.some((item) => /^(Approve|Reject) PR/.test(item.label))).toBe(false);
  });

  it("reports a failed search of the synced items", async () => {
    searchLocalIndex.mockRejectedValue(new Error("database is locked"));
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("target"));
    await waitFor(() => expect(result.current.paletteSearchStatus).toContain("Synced items: database is locked"));
  });

  it.each([
    ["on a GitHub connection", { providerKind: "github" }, false],
    ["over a dialog", {}, true],
  ])("does not offer the Search view %s", async (_name, provider, overDialog) => {
    getActiveOrganization.mockResolvedValue({ ...organizations[0], ...provider });
    const { result } = renderHook(() => usePaletteSearch(true, organizations, overDialog), { wrapper });
    act(() => result.current.setPaletteSearchText("target"));
    await waitFor(() => expect(result.current.paletteSearchItems).toHaveLength(2));
    expect(result.current.paletteFallback).toBeUndefined();
  });

  it("asks for closed pull requests only by number", async () => {
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("43"));
    await waitFor(() => expect(searchAll).toHaveBeenCalledWith({
      organizationId: "org-1", query: "43", kind: "pullRequests", prStatuses: ["active", "completed", "abandoned"],
    }));
  });

  it("hands the same words to the Search view", async () => {
    const searched = vi.fn();
    const listener = (event: Event) => searched((event as CustomEvent).detail);
    window.addEventListener(NAVIGATE_SEARCH_EVENT, listener);
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("pr: target"));
    await waitFor(() => expect(result.current.paletteFallback).toBeDefined());
    act(() => result.current.paletteFallback?.run());
    window.removeEventListener(NAVIGATE_SEARCH_EVENT, listener);
    expect(searched).toHaveBeenCalledWith({ query: "target", scope: "pullRequests" });
  });

  it("searches for nothing behind >", async () => {
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("> sync"));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(searchAll).not.toHaveBeenCalled();
    expect(searchLocalIndex).not.toHaveBeenCalled();
    expect(result.current.paletteSearchItems).toEqual([]);
  });

  it("clears previous results when the active organization changes", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["activeOrganization"], organizations[0]);
    const { result } = renderHook(() => usePaletteSearch(true, organizations), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    act(() => result.current.setPaletteSearchText("target"));
    await waitFor(() => expect(result.current.paletteSearchItems).toHaveLength(2));
    searchAll.mockReturnValue(new Promise(() => {}));
    act(() => client.setQueryData(["activeOrganization"], organizations[1]));
    await waitFor(() => expect(searchAll).toHaveBeenLastCalledWith({ organizationId: "org-2", query: "target", kind: "pullRequests" }));
    expect(result.current.paletteSearchItems).toEqual([]);
  });

  describe("results that arrive one after the other", () => {
    const empty = { workItems: [], pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [] };
    const workItems = { ...empty, workItems: [{ id: 7, organizationId: "org-1", title: "Item" }], totals: { workItems: 1, pullRequests: 0 } };
    const pullRequests = { ...empty, pullRequests: [{ pullRequestId: 42, organizationId: "org-1", title: "PR" }], totals: { workItems: 0, pullRequests: 1 } };
    type Kind = "workItems" | "pullRequests";
    const type = (text: string) => {
      const answer = {} as Record<Kind, { resolve: (value: unknown) => void; reject: (error: Error) => void }>;
      searchAll.mockImplementation(({ kind }: { kind: Kind }) => new Promise((resolve, reject) => { answer[kind] = { resolve, reject }; }));
      const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
      act(() => result.current.setPaletteSearchText(text));
      return { answer, result, labels: () => result.current.paletteSearchItems.map((item) => item.label) };
    };
    const asked = () => waitFor(() => expect(searchAll).toHaveBeenCalledTimes(2));

    it("shows work items while the pull requests are still being looked through", async () => {
      const { answer, result, labels } = type("target");
      await asked();
      await act(async () => answer.workItems.resolve(workItems));
      await waitFor(() => expect(labels()).toEqual(["#7 Item"]));
      expect(result.current.searchAllQueryIsFetching).toBe(true);
      await act(async () => answer.pullRequests.resolve(pullRequests));
      await waitFor(() => expect(labels()).toEqual(["#7 Item", "!42 PR"]));
      expect(result.current.searchAllQueryIsFetching).toBe(false);
    });

    it.each(["target", "42"])("puts no row above one already shown for %s", async (text) => {
      const { answer, labels } = type(text);
      await asked();
      const [first, second] = text === "42" ? (["workItems", "pullRequests"] as const) : (["pullRequests", "workItems"] as const);
      await act(async () => answer[first].resolve(first === "workItems" ? workItems : pullRequests));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
      expect(labels()).toEqual([]);
      await act(async () => answer[second].resolve(second === "workItems" ? workItems : pullRequests));
      await waitFor(() => expect(labels()).toEqual(text === "42" ? ["!42 PR", "#7 Item"] : ["#7 Item", "!42 PR"]));
    });

    it("reports one failure beside the other results, and an error once both failed", async () => {
      const one = type("target");
      await asked();
      await act(async () => one.answer.workItems.reject(new Error("Work item search failed: 500")));
      expect(one.result.current.paletteSearchError).toBeUndefined();
      await act(async () => one.answer.pullRequests.resolve(pullRequests));
      await waitFor(() => expect(one.labels()).toEqual(["!42 PR"]));
      expect(one.result.current.paletteSearchStatus).toContain("Work item search failed: 500");
      expect(one.result.current.paletteSearchError).toBeUndefined();

      searchAll.mockReset();
      const both = type("target");
      await asked();
      await act(async () => both.answer.workItems.reject(new Error("offline")));
      await act(async () => both.answer.pullRequests.reject(new Error("offline")));
      await waitFor(() => expect(both.result.current.paletteSearchError).toBe("offline"));
    });
  });

  it("puts an exact PR ID ahead of work item title matches while keeping groups together", async () => {
    searchAll.mockResolvedValue({ workItems: [{ id: 118, organizationId: "org-1", title: "Handle 429 errors" }],
      pullRequests: [{ pullRequestId: 42, organizationId: "org-1", title: "Target PR" }],
      totals: { workItems: 1, pullRequests: 1 } });
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("42"));
    await waitFor(() => expect(result.current.paletteSearchItems).toHaveLength(2));
    expect(result.current.paletteSearchItems[0].label).toBe("!42 Target PR");
  });

  it("shows partial-search warnings", async () => {
    searchAll.mockResolvedValue({ workItems: [{ id: 42, title: "Target", organizationId: "org-1" }], pullRequests: [],
      totals: { workItems: 6, pullRequests: 0 }, warnings: ["PR search failed: 401"] });
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("target"));
    await waitFor(() => expect(result.current.paletteSearchItems).toHaveLength(1));
    expect(result.current.paletteSearchStatus).toContain("PR search failed: 401");
    expect(result.current.paletteSearchStatus).toContain("Demo data only");
    act(() => result.current.setPaletteSearchText("another"));
    expect(result.current.paletteSearchItems).toEqual([]);
  });

  it("reports API failures and sends an explicit kind for prefixed searches", async () => {
    searchAll.mockRejectedValue(new Error("permission denied"));
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("wi: #42"));
    await waitFor(() => expect(result.current.paletteSearchError).toBe("permission denied"));
    expect(searchAll).toHaveBeenCalledWith({ organizationId: "org-1", query: "42", kind: "workItems" });
    expect(result.current.paletteSearchItems).toEqual([]);
  });

  it("does not search while the active organization is unresolved", async () => {
    getActiveOrganization.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => usePaletteSearch(true, organizations), { wrapper });
    act(() => result.current.setPaletteSearchText("target"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(searchAll).not.toHaveBeenCalled();
    expect(result.current.paletteSearchItems).toEqual([]);
    expect(result.current.paletteRecentItems).toEqual([]);
  });

});

describe("usePaletteSearch inbox actions", () => {
  const inboxItem = (id: number, title: string) => ({
    id,
    organizationId: "org-1",
    title,
    repositoryName: "repo",
    author: "Alice",
    snippet: null,
  });

  beforeEach(() => {
    listActionInboxItems.mockReset().mockResolvedValue([
      inboxItem(1, "Fix null check"),
      inboxItem(2, "Rename helper"),
    ]);
    setActionInboxItemState.mockReset().mockResolvedValue(1);
    getActiveOrganization.mockReset().mockResolvedValue(organizations[0]);
  });
  afterEach(cleanup);

  it("lists open items behind inbox: and narrows them by text", async () => {
    const { result } = renderHook(() => usePaletteSearch(true, organizations), {
      wrapper,
    });

    act(() => result.current.setPaletteSearchText("inbox: rename"));

    await waitFor(() => {
      expect(result.current.paletteSearchItems.map((item) => item.label)).toEqual([
        "Done — Rename helper",
        "Snooze until tomorrow — Rename helper",
      ]);
    });
    expect(listActionInboxItems).toHaveBeenCalledWith({ state: "open" });
  });

  it("marks done and snoozes through the Inbox state command", async () => {
    const { result } = renderHook(() => usePaletteSearch(true, organizations), {
      wrapper,
    });

    act(() => result.current.setPaletteSearchText("inbox:"));
    await waitFor(() => expect(result.current.paletteSearchItems).toHaveLength(4));

    act(() => result.current.paletteSearchItems[0].run());
    expect(setActionInboxItemState).toHaveBeenLastCalledWith({
      ids: [1],
      state: "done",
      snoozedUntil: undefined,
    });

    act(() => result.current.paletteSearchItems[1].run());
    expect(setActionInboxItemState).toHaveBeenLastCalledWith({
      ids: [1],
      state: "snoozed",
      snoozedUntil: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
  });
});
