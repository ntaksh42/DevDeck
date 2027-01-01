import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SearchView } from "./SearchView";

const mockInvoke = vi.fn();
vi.mock("@/lib/commands/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/commands/runtime")>();
  return {
    ...actual,
    invokeCommand: (...args: unknown[]) => mockInvoke(...args),
  };
});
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
  {
    id: "fabrikam",
    name: "fabrikam",
    displayName: "Fabrikam",
    baseUrl: "https://dev.azure.com/fabrikam",
    authProvider: "pat",
    authenticatedUserId: "u1",
    authenticatedUserDisplayName: "Alice",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    providerKind: "azdo" as const,
  },
];

describe("SearchView organization and project filters", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockInvoke.mockReset();
  });

  it("clears draft and submitted project filters when switching organizations", async () => {
    mockInvoke.mockImplementation(
      async (
        command: string,
        args?: { organizationId?: string; input?: { organizationId?: string; kind?: string; projectName?: string } },
      ) => {
        const orgId = args?.organizationId ?? args?.input?.organizationId;
        if (command === "list_work_item_projects") {
          return orgId === "fabrikam"
            ? [{ projectId: "pf1", projectName: "Retail" }]
            : [{ projectId: "p1", projectName: "Platform" }];
        }
        if (command === "search_local_index") {
          return { pullRequests: [], workItems: [], elapsedMs: 0 };
        }
        if (command === "search_all" && args?.input?.kind === "pullRequests") {
          const matchesFabrikam =
            orgId === "fabrikam" && (!args.input.projectName || args.input.projectName === "Retail");
          return {
            workItems: [],
            pullRequests: matchesFabrikam
              ? [
                  {
                    organizationId: "fabrikam",
                    projectId: "pf1",
                    projectName: "Retail",
                    repositoryId: "rf1",
                    repositoryName: "shop",
                    pullRequestId: 7,
                    title: "Fabrikam dashboard",
                    status: "active",
                    createdBy: "Carol",
                    creationDate: "2026-05-03T00:00:00Z",
                    closedDate: null,
                    sourceRefName: "feat/dashboard",
                    targetRefName: "main",
                    webUrl: null,
                    isDraft: false,
                  },
                ]
              : [],
            totals: { workItems: 0, pullRequests: matchesFabrikam ? 1 : 0 },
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
      },
    );

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <SearchView organizations={ORGANIZATIONS} />
      </QueryClientProvider>,
    );

    const projectSelect = screen.getByRole("combobox", { name: "Project" });
    await waitFor(() => expect(within(projectSelect).getByRole("option", { name: "Platform" })).toBeTruthy());
    fireEvent.change(projectSelect, { target: { value: "Platform" } });

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dashboard" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() => {
      const prCall = mockInvoke.mock.calls.find(
        ([cmd, args]) =>
          cmd === "search_all" &&
          args?.input?.kind === "pullRequests" &&
          args?.input?.organizationId === "contoso",
      );
      expect(prCall?.[1]?.input?.projectName).toBe("Platform");
    });

    fireEvent.change(screen.getByRole("combobox", { name: "Organization" }), {
      target: { value: "fabrikam" },
    });

    const listbox = await screen.findByRole("listbox", { name: "Search result rows" });
    expect(await within(listbox).findByText(/Fabrikam dashboard/)).toBeTruthy();

    const fabrikamPrCall = mockInvoke.mock.calls.find(
      ([cmd, args]) =>
        cmd === "search_all" &&
        args?.input?.kind === "pullRequests" &&
        args?.input?.organizationId === "fabrikam",
    );
    expect(fabrikamPrCall?.[1]?.input?.projectName).toBeUndefined();
    expect((projectSelect as HTMLSelectElement).value).toBe("");
  });

  it("disables PR/WI-only filter inputs on Wiki and Code tabs", async () => {
    mockInvoke.mockImplementation(async (command: string) => {
      if (command === "list_work_item_projects") return [{ projectId: "p1", projectName: "Platform" }];
      return null;
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <SearchView organizations={ORGANIZATIONS} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));

    for (const tabName of ["Wiki", "Code"]) {
      fireEvent.click(screen.getByRole("tab", { name: new RegExp(tabName) }));
      expect((screen.getByLabelText("Created by") as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByLabelText("WI state") as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByLabelText("Created from") as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByLabelText("Created to") as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByLabelText("Active") as HTMLInputElement).disabled).toBe(true);
      expect(screen.getByText(new RegExp(`Only Project applies to ${tabName} search`))).toBeTruthy();
    }

    fireEvent.click(screen.getByRole("tab", { name: "All" }));
    expect((screen.getByLabelText("Created by") as HTMLInputElement).disabled).toBe(false);
  });

  it("skips and hides Wiki and Code results when Created by is active", async () => {
    mockInvoke.mockImplementation(async (command: string) => {
      if (command === "list_work_item_projects") return [];
      if (command === "search_local_index") return { pullRequests: [], workItems: [], elapsedMs: 0 };
      if (command === "search_all") {
        return { workItems: [], pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [] };
      }
      if (command === "search_wiki") {
        return {
          count: 1,
          results: [
            {
              fileName: "Deploy-Guide.md",
              projectId: "p1",
              projectName: "Platform",
              wikiId: "w1",
              wikiName: "Main",
              pagePath: "/Deploy Guide",
              webUrl: "https://dev.azure.com/contoso/Platform/_wiki/wikis/Main?pagePath=%2FDeploy%20Guide",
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
              webUrl: "https://dev.azure.com/contoso/Platform/_git/api?path=%2Fsrc%2Fauth.ts",
            },
          ],
          notice: null,
        };
      }
      return null;
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <SearchView organizations={ORGANIZATIONS} />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "auth" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    const listbox = await screen.findByRole("listbox", { name: "Search result rows" });
    expect(await within(listbox).findByText("/Deploy Guide")).toBeTruthy();
    expect(await within(listbox).findByText("auth.ts")).toBeTruthy();
    mockInvoke.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    fireEvent.change(screen.getByLabelText("Created by"), { target: { value: "NameThatDoesNotExist9810" } });
    fireEvent.keyDown(screen.getByLabelText("Created by"), { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain(
        "Wiki and Code search do not support Created by or date filters.",
      );
    });
    expect(screen.queryByText("/Deploy Guide")).toBeNull();
    expect(screen.queryByText("auth.ts")).toBeNull();
    expect(mockInvoke.mock.calls.some(([cmd]) => cmd === "search_wiki" || cmd === "search_code")).toBe(false);

    fireEvent.click(screen.getByRole("tab", { name: "Wiki" }));
    expect(screen.getByRole("status").textContent).toContain(
      "Wiki search does not support Created by or date filters.",
    );
    expect(screen.queryByText("/Deploy Guide")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    expect(screen.getByRole("status").textContent).toContain(
      "Code search does not support Created by or date filters.",
    );
    expect(screen.queryByText("auth.ts")).toBeNull();
  });
});
