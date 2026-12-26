import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SearchView } from "./SearchView";
import { SEARCH_HISTORY_STORAGE_KEY } from "./searchHistory";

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

describe("SearchView history organization handling", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockInvoke.mockReset();
    mockInvoke.mockImplementation(async (command: string) => {
      if (command === "list_work_item_projects") return [];
      if (command === "search_local_index") return { pullRequests: [], workItems: [], elapsedMs: 0 };
      if (command === "search_all") {
        return { workItems: [], pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [] };
      }
      if (command === "search_wiki" || command === "search_code") {
        return { count: 0, results: [], notice: null };
      }
      return null;
    });
  });

  it("keeps the history entry organization when re-running history from another org", async () => {
    window.localStorage.setItem(
      SEARCH_HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          id: "contoso|pullRequests|dashboard||active||||",
          query: "dashboard",
          scope: "pullRequests",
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

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <SearchView organizations={ORGANIZATIONS} />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByRole("combobox", { name: "Organization" }), {
      target: { value: "fabrikam" },
    });

    const input = screen.getByRole("searchbox");
    fireEvent.focus(input);
    const menu = await screen.findByRole("menu", { name: "Recent searches" });
    fireEvent.click(within(menu).getByRole("menuitem"));

    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY) ?? "[]");
      expect(stored).toHaveLength(1);
      expect(stored[0].organizationId).toBe("contoso");
    });
  });
});
