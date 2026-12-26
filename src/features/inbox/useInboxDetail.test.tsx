import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  addWorkItemComment,
  getWorkItemPreview,
  postPullRequestComment,
  updateWorkItemFields,
  type PrThread,
} from "@/lib/azdoCommands";
import { pushToast } from "@/lib/toast";
import { demoListInboxItems } from "@/lib/demo/actionInbox";
import { workItemQueryKeys } from "@/features/work-items/queryKeys";
import { useInboxDetail } from "./useInboxDetail";

vi.mock("@/lib/azdoCommands", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/azdoCommands")>();
  return {
    ...original,
    addWorkItemComment: vi.fn(),
    getWorkItemPreview: vi.fn(original.getWorkItemPreview),
    postPullRequestComment: vi.fn(),
    updateWorkItemFields: vi.fn(original.updateWorkItemFields),
  };
});

vi.mock("@/lib/toast", () => ({ pushToast: vi.fn() }));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("useInboxDetail", () => {
  it("refreshes the PR a reply was posted on after opening another Inbox item", async () => {
    const [first, second] = demoListInboxItems().filter((item) => item.kind.startsWith("pr_"));
    let finishReply!: (thread: PrThread) => void;
    const post = vi.mocked(postPullRequestComment).mockReset().mockReturnValueOnce(
      new Promise((resolve) => { finishReply = resolve; }),
    );
    const client = new QueryClient();
    const { result, rerender } = renderHook(({ item }) => useInboxDetail(item), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
      initialProps: { item: first },
    });
    await waitFor(() => expect(result.current.thread).not.toBeNull());
    const thread = result.current.thread!;
    let reply!: Promise<void>;
    act(() => { reply = result.current.reply("hello"); });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));

    rerender({ item: second });
    await act(async () => {
      finishReply(thread);
      await reply;
    });
    expect(client.getQueryState(["prReview", first.organizationId, first.repositoryId, first.subjectId])?.isInvalidated)
      .toBe(true);
  });

  it("does not carry a failed reply over to the next item", async () => {
    const [first, second] = demoListInboxItems().filter((item) => item.kind.startsWith("pr_"));
    vi.mocked(postPullRequestComment).mockRejectedValueOnce(new Error("reply failed"));
    const { result, rerender } = renderHook(({ item }) => useInboxDetail(item), {
      wrapper,
      initialProps: { item: first },
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => {
      await result.current.reply("hello").catch(() => undefined);
    });
    await waitFor(() => expect(result.current.error).toContain("reply failed"));

    rerender({ item: second });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toBeNull();
  });

  it("marks the work item's preview elsewhere stale after commenting on it", async () => {
    vi.mocked(addWorkItemComment).mockResolvedValueOnce(undefined as never);
    const item = demoListInboxItems().find((entry) => entry.kind === "wi_mention")!;
    const client = new QueryClient();
    const previewKey = workItemQueryKeys.preview(item.organizationId, item.projectId, item.subjectId, "");
    client.setQueryData(previewKey, { id: item.subjectId, comments: [] });
    const { result } = renderHook(() => useInboxDetail(item), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    await act(() => result.current.commentOnWorkItem("hello"));
    expect(client.getQueryState(previewKey)?.isInvalidated).toBe(true);
  });
});

describe("useInboxDetail assign", () => {
  const bob = { id: "bob", displayName: "Bob Lee", uniqueName: "bob@example.com", assignValue: "Bob Lee <bob@example.com>" };
  const update = vi.mocked(updateWorkItemFields);

  async function openWorkItem() {
    const [first, second] = demoListInboxItems().filter((item) => item.kind.startsWith("wi_"));
    const view = renderHook(({ item }) => useInboxDetail(item), { wrapper, initialProps: { item: first } });
    await waitFor(() => expect(view.result.current.workItem).not.toBeNull());
    return { ...view, first, second };
  }

  it("shows the new name and reads the work item again", async () => {
    const { result } = await openWorkItem();
    const reads = vi.mocked(getWorkItemPreview).mock.calls.length;
    await act(() => result.current.assign(bob));
    await waitFor(() => expect(result.current.workItem?.assignedTo).toBe("Bob Lee"));
    await waitFor(() => expect(vi.mocked(getWorkItemPreview).mock.calls.length).toBe(reads + 1));
    await waitFor(() => expect(result.current.workItem?.assignedTo).toBe("Bob Lee"));
  });

  it("reports a failure after leaving the item and coming back", async () => {
    let fail!: (error: Error) => void;
    update.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    const { result, rerender, first, second } = await openWorkItem();
    let assigned!: Promise<void>;
    act(() => { assigned = result.current.assign(bob).catch(() => undefined); });
    await waitFor(() => expect(result.current.assigning).toBe(true));
    rerender({ item: second });
    rerender({ item: first });
    vi.mocked(pushToast).mockClear();
    await act(async () => {
      fail(new Error("no permission"));
      await assigned;
    });
    expect(vi.mocked(pushToast)).toHaveBeenCalledWith(expect.stringContaining("no permission"), expect.any(Function));
  });

  it("shows the latest failure instead of an older one", async () => {
    const { result } = await openWorkItem();
    vi.mocked(addWorkItemComment).mockRejectedValueOnce(new Error("comment failed"));
    await act(() => result.current.commentOnWorkItem("hello").catch(() => undefined));
    await waitFor(() => expect(result.current.error).toContain("comment failed"));
    update.mockRejectedValueOnce(new Error("no permission"));
    await act(() => result.current.assign(bob).catch(() => undefined));
    await waitFor(() => expect(result.current.error).toContain("no permission"));
  });
});
