import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { listActionInboxItems } from "@/lib/azdoCommands";
import { demoListInboxItems } from "@/lib/demo/actionInbox";
import { DEFAULT_INBOX_SORT } from "./inboxSort";
import { useInboxEntries } from "./useInboxEntries";

vi.mock("@/lib/azdoCommands", () => ({ listActionInboxItems: vi.fn() }));

describe("Inbox lists", () => {
  const openAll: Parameters<typeof useInboxEntries>[0] = {
    tab: "open",
    organizationId: "",
    filterText: "",
    columnFilters: {},
    group: "all", sort: DEFAULT_INBOX_SORT,
  };

  it.each([
    ["tab", { ...openAll, tab: "done" }],
    ["organization", { ...openAll, organizationId: "other-org" }],
  ] as const)("clears rows for the previous %s while the next list loads", async (_, next) => {
    const rows = demoListInboxItems({ state: "open" });
    vi.mocked(listActionInboxItems)
      .mockReset()
      .mockResolvedValueOnce(rows)
      .mockReturnValue(new Promise(() => {}));
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(useInboxEntries, {
      wrapper,
      initialProps: openAll,
    });
    await waitFor(() => expect(result.current.entries).toEqual(rows));

    rerender(next);
    expect(result.current.entries).toEqual([]);
    expect(result.current.isLoading).toBe(true);
  });
});
