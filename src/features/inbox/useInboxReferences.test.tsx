import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrThread } from "@/lib/azdoCommands";
import type { InboxEntry } from "./inboxPresentation";
import { useInboxReferences } from "./useInboxReferences";

const api = vi.hoisted(() => ({ summaries: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  getWorkItemSummaries: api.summaries,
}));

const row = (id: number) => ({
  item: {
    id: String(id), kind: "pr_mention", organizationId: "contoso", subjectId: 42, commentId: 1, hitCount: 1,
    webUrl: "https://dev.azure.com/contoso/Platform/_git/web/pullrequest/42",
  } as unknown as InboxEntry,
  thread: { comments: [{ id: 1, content: `see #${id}`, isMine: false, isSystem: false }] } as unknown as PrThread,
});

function render(first: number) {
  const client = new QueryClient();
  return renderHook(({ item, thread }) => useInboxReferences(item, thread, null), {
    initialProps: row(first),
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

describe("useInboxReferences", () => {
  beforeEach(() => api.summaries.mockReset());

  it("takes the text from Repro Steps when the description is only markup", async () => {
    api.summaries.mockResolvedValue([{
      id: 5,
      title: "Five",
      extraFields: [
        { referenceName: "System.Description", value: "<div><br></div>" },
        { referenceName: "Microsoft.VSTS.TCM.ReproSteps", value: "<p>Open it</p><p>Wait</p>" },
      ],
    }]);
    const { result } = render(5);
    await waitFor(() => expect(result.current.byId.get(5)?.text).toBe("Open it\nWait"));
    expect(result.current.byComment.get(1)).toEqual([5]);
  });

  it("does not read the work items of rows that are only passed", async () => {
    api.summaries.mockResolvedValue([]);
    const { rerender } = render(11);
    for (const id of [12, 13, 14]) rerender(row(id));
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    const asked = api.summaries.mock.calls.map(([input]) => input.ids[0]);
    expect(asked).toContain(14);
    expect(asked).not.toContain(12);
    expect(asked).not.toContain(13);
  });
});
