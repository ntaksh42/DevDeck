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
});
