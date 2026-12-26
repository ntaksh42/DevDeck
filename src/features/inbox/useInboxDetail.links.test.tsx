import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { demoListInboxItems } from "@/lib/demo/actionInbox";
import { useInboxDetail } from "./useInboxDetail";

const api = vi.hoisted(() => ({ links: vi.fn(), preview: vi.fn(), summaries: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  listPullRequestWorkItems: api.links,
  getWorkItemPreview: api.preview,
  getWorkItemSummaries: api.summaries,
}));

it("reads the titles of all linked work items together, however many there are", async () => {
  const ids = Array.from({ length: 12 }, (_, i) => 9001 + i);
  api.links.mockResolvedValue(ids);
  // 9002 cannot be read: it is listed by its number.
  api.summaries.mockImplementation(async ({ ids: asked }: { ids: number[] }) =>
    asked.filter((id) => id !== 9002).map((id) => ({ id, title: `Title ${id}`, state: "Active" })));
  const item = demoListInboxItems().find((entry) => entry.kind.startsWith("pr_"))!;
  const client = new QueryClient();
  const { result } = renderHook(() => useInboxDetail(item), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  const texts = () => JSON.stringify(result.current.links);
  await waitFor(() => expect(texts()).toContain("Title 9012"));
  expect(texts()).toContain("Title 9001");
  expect(texts()).toContain("9002");
  expect(texts()).not.toContain("Title 9002");
  expect(api.preview).not.toHaveBeenCalled();
});
