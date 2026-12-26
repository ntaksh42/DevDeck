import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SearchView } from "./SearchView";
import { SEARCH_HISTORY_STORAGE_KEY } from "./searchHistory";

const mockInvoke = vi.fn();
const mockOpenLinkedDiff = vi.fn();
vi.mock("@/lib/commands/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/commands/runtime")>();
  return {
    ...actual,
    invokeCommand: (...args: unknown[]) => mockInvoke(...args),
  };
});
vi.mock("@/features/pull-requests/diff-review/openPrDiffReview", () => ({
  openLinkedDiff: (...args: unknown[]) => mockOpenLinkedDiff(...args),
}));
vi.mock("@/lib/useActiveConnection", () => ({
  useActiveOrganizationId: () => "contoso",
}));
vi.mock("@/lib/openExternal", () => ({
  openExternalUrl: vi.fn(),
}));

const ORGANIZATIONS = [
  {
    id: "contoso",
    name: "contoso",
    displayName: "Contoso",
    baseUrl: "https://dev.azure.com/contoso",
    authProvider: "pat",
    authenticatedUserId: "u1",
    authenticatedUserDisplayName: "Alice",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    providerKind: "azdo" as const,
  },
];

function renderSearch() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <SearchView organizations={ORGANIZATIONS} />
    </QueryClientProvider>,
  );
}

describe("SearchView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockInvoke.mockReset();
    mockOpenLinkedDiff.mockReset();
    mockInvoke.mockImplementation(async (command: string, args?: { input?: { kind?: string } }) => {
      if (command === "list_work_item_projects") {
        return [{ projectId: "p1", projectName: "Platform" }];
      }
      if (command === "search_local_index") {
        return { pullRequests: [], workItems: [], elapsedMs: 0 };
      }
      if (command === "search_all") {
        if (args?.input?.kind === "pullRequests") {
          return {
            workItems: [],
            pullRequests: [
              {
                organizationId: "contoso",
                projectId: "p1",
                projectName: "Platform",
                repositoryId: "r1",
                repositoryName: "api",
                pullRequestId: 42,
                title: "Fix auth flow",
                status: "active",
                createdBy: "Alice",
                creationDate: "2026-05-01T00:00:00Z",
                closedDate: null,
                sourceRefName: "fix/auth",
                targetRefName: "main",
                webUrl: "https://dev.azure.com/contoso/Platform/_git/api/pullrequest/42",
                isDraft: false,
              },
            ],
            totals: { workItems: 0, pullRequests: 1 },
            warnings: [],
          };
        }
        return {
          workItems: [
            {
              organizationId: "contoso",
              projectId: "p1",
              projectName: "Platform",
              id: 88,
              title: "Auth timeout bug",
              workItemType: "Bug",
              state: "Active",
              assignedTo: "Bob",
              changedDate: "2026-05-02T00:00:00Z",
              webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/88",
            },
          ],
          pullRequests: [],
          totals: { workItems: 1, pullRequests: 0 },
          warnings: [],
        };
      }
      if (command === "search_wiki") {
        return {
          count: 1,
          results: [
            {
              fileName: "Auth.md",
              pagePath: "/Auth",
              projectId: "p1",
              projectName: "Platform",
              wikiId: "w1",
              wikiName: "Platform.wiki",
              webUrl: "https://dev.azure.com/contoso/Platform/_wiki/wikis/Platform.wiki?pagePath=%2FAuth",
            },
          ],
          notice: null,
        };
      }
      if (command === "search_code") {
        return {
          count: 1,
          results: [
            {
              fileName: "auth.ts",
              path: "/src/auth.ts",
              projectName: "Platform",
              repositoryName: "api",
              branchName: "main",
              webUrl: "https://dev.azure.com/contoso/Platform/_git/api?path=%2Fsrc%2Fauth.ts&version=GBmain",
            },
          ],
          notice: null,
        };
      }
      return null;
    });
  });

  it("searches PR, Work Items, Wiki, and Code together and records history", async () => {
    renderSearch();
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "auth" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    const listbox = await screen.findByRole("listbox", { name: "Search result rows" });
    expect(await within(listbox).findByText(/Fix auth flow/)).toBeTruthy();
    expect(await within(listbox).findByText(/Auth timeout bug/)).toBeTruthy();
    expect(await within(listbox).findByText("/Auth")).toBeTruthy();
    expect(await within(listbox).findByText("auth.ts")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Code/ }));
    expect(within(listbox).queryByText(/Fix auth flow/)).toBeNull();
    expect(within(listbox).getByText("auth.ts")).toBeTruthy();

    const stored = JSON.parse(window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY) ?? "[]");
    expect(stored).toHaveLength(1);
    expect(stored[0].query).toBe("auth");
  });

  it("shows partial failure warning without hiding other results", async () => {
    mockInvoke.mockImplementation(async (command: string, args?: { input?: { kind?: string } }) => {
      if (command === "list_work_item_projects") return [];
      if (command === "search_local_index") return { pullRequests: [], workItems: [], elapsedMs: 0 };
      if (command === "search_code") throw new Error("Code Search is not enabled");
      if (command === "search_wiki") return { count: 0, results: [], notice: null };
      if (command === "search_all" && args?.input?.kind === "pullRequests") {
        return {
          workItems: [],
          pullRequests: [],
          totals: { workItems: 0, pullRequests: 0 },
          warnings: [],
        };
      }
      return {
        workItems: [
          {
            organizationId: "contoso",
            projectId: "p1",
            projectName: "Platform",
            id: 77,
            title: "Keep me visible",
            workItemType: "Task",
            state: "Active",
            assignedTo: null,
            changedDate: "2026-05-02T00:00:00Z",
            webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/77",
          },
        ],
        pullRequests: [],
        totals: { workItems: 1, pullRequests: 0 },
        warnings: [],
      };
    });

    renderSearch();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "keep" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    const listbox = await screen.findByRole("listbox", { name: "Search result rows" });
    expect(await within(listbox).findByText(/Keep me visible/)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("Code Search is not enabled");
    });
  });

  it("toggles filters and enables Completed PR search", async () => {
    renderSearch();
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    fireEvent.click(screen.getByLabelText("Completed"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "auth" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() => {
      const prCall = mockInvoke.mock.calls.find(
        ([cmd, args]) => cmd === "search_all" && args?.input?.kind === "pullRequests",
      );
      expect(prCall?.[1]?.input?.prStatuses).toEqual(["active", "completed"]);
    });
  });

  it("shows local FTS results instantly and deduplicates them against live hits", async () => {
    mockInvoke.mockImplementation(async (command: string, args?: { input?: { kind?: string } }) => {
      if (command === "list_work_item_projects") return [];
      if (command === "search_local_index") {
        return {
          pullRequests: [
            {
              organizationId: "contoso",
              projectId: "p1",
              projectName: "Platform",
              repositoryId: "r1",
              repositoryName: "api",
              pullRequestId: 42,
              title: "Fix auth flow",
              status: "active",
              createdBy: "Alice",
              creationDate: "2026-05-01T00:00:00Z",
              closedDate: null,
              sourceRefName: "fix/auth",
              targetRefName: "main",
              webUrl: null,
              isDraft: false,
            },
            {
              organizationId: "contoso",
              projectId: "p1",
              projectName: "Platform",
              repositoryId: "r1",
              repositoryName: "api",
              pullRequestId: 99,
              title: "Cached only PR",
              status: "active",
              createdBy: "Bob",
              creationDate: "2026-05-01T00:00:00Z",
              closedDate: null,
              sourceRefName: "feat/cache",
              targetRefName: "main",
              webUrl: null,
              isDraft: false,
            },
          ],
          workItems: [],
          elapsedMs: 1,
        };
      }
      if (command === "search_all" && args?.input?.kind === "pullRequests") {
        return {
          workItems: [],
          pullRequests: [
            {
              organizationId: "contoso",
              projectId: "p1",
              projectName: "Platform",
              repositoryId: "r1",
              repositoryName: "api",
              pullRequestId: 42,
              title: "Fix auth flow",
              status: "active",
              createdBy: "Alice",
              creationDate: "2026-05-01T00:00:00Z",
              closedDate: null,
              sourceRefName: "fix/auth",
              targetRefName: "main",
              webUrl: null,
              isDraft: false,
            },
          ],
          totals: { workItems: 0, pullRequests: 1 },
          warnings: [],
        };
      }
      if (command === "search_all") {
        return { workItems: [], pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [] };
      }
      if (command === "search_wiki" || command === "search_code") {
        return { count: 0, results: [], notice: null };
      }
      return null;
    });

    renderSearch();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "auth" } });
    const listbox = await screen.findByRole("listbox", { name: "Search result rows" });
    expect(await within(listbox).findByText(/Cached only PR/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => {
      expect(within(listbox).getAllByText(/Fix auth flow/)).toHaveLength(1);
      expect(within(listbox).getByText(/Cached only PR/)).toBeTruthy();
    });
  });

  it("drops stale remote results when the input changes to a different ID before submit", async () => {
    mockInvoke.mockImplementation(
      async (command: string, args?: { input?: { kind?: string; query?: string } }) => {
        if (command === "list_work_item_projects") {
          return [{ projectId: "p1", projectName: "Platform" }];
        }
        if (command === "search_local_index") {
          if (args?.input?.query === "98") {
            return {
              pullRequests: [
                {
                  organizationId: "contoso",
                  projectId: "p1",
                  projectName: "Platform",
                  repositoryId: "r1",
                  repositoryName: "api",
                  pullRequestId: 98,
                  title: "New target PR",
                  status: "active",
                  createdBy: "Bob",
                  creationDate: "2026-05-03T00:00:00Z",
                  closedDate: null,
                  sourceRefName: "feat/98",
                  targetRefName: "main",
                  webUrl: null,
                  isDraft: false,
                },
              ],
              workItems: [],
              elapsedMs: 1,
            };
          }
          return { pullRequests: [], workItems: [], elapsedMs: 1 };
        }
        if (command === "search_all" && args?.input?.kind === "pullRequests") {
          if (args?.input?.query === "42") {
            return {
              workItems: [],
              pullRequests: [
                {
                  organizationId: "contoso",
                  projectId: "p1",
                  projectName: "Platform",
                  repositoryId: "r1",
                  repositoryName: "api",
                  pullRequestId: 42,
                  title: "Old PR",
                  status: "active",
                  createdBy: "Alice",
                  creationDate: "2026-05-01T00:00:00Z",
                  closedDate: null,
                  sourceRefName: "fix/42",
                  targetRefName: "main",
                  webUrl: null,
                  isDraft: false,
                },
              ],
              totals: { workItems: 0, pullRequests: 1 },
              warnings: [],
            };
          }
          return { workItems: [], pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [] };
        }
        if (command === "search_all") {
          return { workItems: [], pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [] };
        }
        if (command === "search_wiki" || command === "search_code") {
          return { count: 0, results: [], notice: null };
        }
        return null;
      },
    );

    renderSearch();
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "#42" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.submit(input.closest("form")!);

    const listbox = await screen.findByRole("listbox", { name: "Search result rows" });
    expect(await within(listbox).findByText(/Old PR/)).toBeTruthy();

    fireEvent.change(input, { target: { value: "#98" } });
    expect(await within(listbox).findByText(/New target PR/)).toBeTruthy();
    expect(within(listbox).queryByText(/Old PR/)).toBeNull();
    expect(screen.getByRole("tab", { name: /Pull Requests/ }).textContent).toContain("1");

    fireEvent.keyDown(input, { key: "ArrowDown" });
    const options = within(listbox).getAllByRole("option");
    expect(document.activeElement).toBe(options[0]);
    fireEvent.keyDown(options[0]!, { key: "Enter" });
    expect(mockOpenLinkedDiff).toHaveBeenCalledWith({
      organizationId: "contoso",
      repositoryId: "r1",
      pullRequestId: 98,
    });
  });

  it("closes history on Escape and returns focus to input on Escape and history selection", async () => {
    window.localStorage.setItem(
      SEARCH_HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          id: "contoso|all|auth||active||||",
          query: "auth",
          scope: "all",
          organizationId: "contoso",
          projectName: "",
          prStatuses: ["active"],
          wiState: "",
          createdBy: "",
          fromDate: "",
          toDate: "",
          usedAt: "2026-05-01T00:00:00Z",
        },
      ]),
    );

    renderSearch();
    const input = screen.getByRole("searchbox");
    fireEvent.focus(input);

    const menu = await screen.findByRole("menu", { name: "Recent searches" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const historyItem = within(menu).getByRole("menuitem");
    expect(document.activeElement).toBe(historyItem);

    fireEvent.keyDown(historyItem, { key: "Escape" });
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole("menu", { name: "Recent searches" })).toBeNull();

    // Reopen history and confirm the entry
    fireEvent.blur(input);
    fireEvent.focus(input);
    const reopened = await screen.findByRole("menu", { name: "Recent searches" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const itemToPick = within(reopened).getByRole("menuitem");
    expect(document.activeElement).toBe(itemToPick);

    fireEvent.click(itemToPick);
    expect(screen.queryByRole("menu", { name: "Recent searches" })).toBeNull();
    expect(document.activeElement).toBe(input);

    const listbox = await screen.findByRole("listbox", { name: "Search result rows" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(document.activeElement).toBe(within(listbox).getAllByRole("option")[0]);
  });
});
