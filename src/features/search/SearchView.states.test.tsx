import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

describe("SearchView loading and error states", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockInvoke.mockReset();
  });

  it("shows Searching while local index query is pending before submit", async () => {
    let resolveLocal!: (value: unknown) => void;
    mockInvoke.mockImplementation((command: string) => {
      if (command === "list_work_item_projects") return Promise.resolve([]);
      if (command === "search_local_index") {
        return new Promise((resolve) => {
          resolveLocal = resolve;
        });
      }
      return Promise.resolve(null);
    });

    renderSearch();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dashboard" } });

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith(
        "search_local_index",
        expect.anything(),
      );
    });
    expect(screen.getByText("Searching…")).toBeTruthy();
    expect(screen.queryByText("No matching items found.")).toBeNull();

    resolveLocal({ pullRequests: [], workItems: [], elapsedMs: 1 });
    expect(await screen.findByText("No matching items found.")).toBeTruthy();
  });

  it("shows an error alert instead of empty state when every active search fails on All", async () => {
    mockInvoke.mockImplementation(async (command: string) => {
      if (command === "list_work_item_projects") return [];
      throw new Error("Search unavailable");
    });

    renderSearch();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dashboard" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("All searches failed.");
    expect(screen.queryByText("No matching items found.")).toBeNull();
  });

  it("shows empty state with warning when only some searches fail on All and others return empty", async () => {
    mockInvoke.mockImplementation(async (command: string) => {
      if (command === "list_work_item_projects") return [];
      if (command === "search_code") throw new Error("Code Search is not enabled");
      if (command === "search_local_index") return { pullRequests: [], workItems: [], elapsedMs: 0 };
      if (command === "search_all") {
        return { workItems: [], pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [] };
      }
      if (command === "search_wiki") return { count: 0, results: [], notice: null };
      return null;
    });

    renderSearch();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("Code Search is not enabled");
    });
    expect(screen.getByText("No matching items found.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
