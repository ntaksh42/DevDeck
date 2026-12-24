import type { PropsWithChildren } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import type { WorkItemPreview } from "@/lib/azdoCommands";
import { getSnapshot } from "@/lib/toast";
import { useWorkItemFollow } from "./useWorkItemFollow";
import { workItemQueryKeys } from "./queryKeys";

const { followWorkItem, listFollowedWorkItems, activeConnection } = vi.hoisted(() => ({
  followWorkItem: vi.fn(),
  listFollowedWorkItems: vi.fn(),
  activeConnection: { id: "contoso" },
}));

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  followWorkItem,
  listFollowedWorkItems,
}));
vi.mock("@/lib/useActiveConnection", () => ({
  useActiveOrganizationId: () => activeConnection.id,
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  activeConnection.id = "contoso";
});

function preview(organizationId: string): WorkItemPreview {
  return {
    organizationId, projectId: "platform", id: 7, title: "Track this",
  } as WorkItemPreview;
}

function renderFollow(item: WorkItemPreview) {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(({ item }) => useWorkItemFollow(item), { initialProps: { item }, wrapper });
  return { ...hook, client };
}

it("reads the follow state for the connection of the displayed work item", async () => {
  listFollowedWorkItems.mockImplementation(async ({ organizationId }: { organizationId: string }) =>
    organizationId === "contoso" ? [{ id: 7 }] : [],
  );
  const { result } = renderFollow(preview("fabrikam"));
  await waitFor(() => expect(listFollowedWorkItems).toHaveBeenCalled());

  expect(listFollowedWorkItems.mock.calls[0][0]).toEqual({ organizationId: "fabrikam" });
  expect(result.current.isFollowed).toBe(false);
});

it("refreshes the originating watchlist when a follow finishes after switching connections", async () => {
  listFollowedWorkItems.mockResolvedValue([]);
  let finishFollow!: () => void;
  followWorkItem.mockReturnValue(new Promise<void>((resolve) => {
    finishFollow = resolve;
  }));
  const { client, result, rerender } = renderFollow(preview("contoso"));
  await waitFor(() => expect(client.getQueryState(workItemQueryKeys.follows("contoso"))?.status).toBe("success"));
  act(() => result.current.toggleFollow());
  await waitFor(() => expect(followWorkItem.mock.calls[0]?.[0]).toMatchObject({
    organizationId: "contoso", workItemId: 7,
  }));

  activeConnection.id = "fabrikam";
  rerender({ item: preview("fabrikam") });
  await waitFor(() => expect(client.getQueryState(workItemQueryKeys.follows("fabrikam"))?.status).toBe("success"));
  await act(async () => finishFollow());

  expect(client.getQueryState(workItemQueryKeys.follows("contoso"))?.isInvalidated).toBe(true);
});

it("reports a follow that failed", async () => {
  listFollowedWorkItems.mockResolvedValue([]);
  followWorkItem.mockRejectedValue({ message: "database is locked" });
  const { result } = renderFollow(preview("contoso"));
  await waitFor(() => expect(listFollowedWorkItems).toHaveBeenCalled());
  act(() => result.current.toggleFollow());
  await waitFor(() => expect(getSnapshot().some((toast) => toast.message.includes("database is locked"))).toBe(true));
});
