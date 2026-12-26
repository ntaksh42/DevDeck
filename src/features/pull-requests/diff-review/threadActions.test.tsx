import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
import { expect, it, vi } from "vitest";
import type { PrThread } from "@/lib/azdoCommands";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { pickLineThread, usePrDiffThreadRenderer } from "./PrDiffThread";
import { threadLineIndex } from "./threadPlacement";
import { buildDiffLines } from "./diffModel";

const image = vi.hoisted(() => vi.fn());
vi.mock("@/lib/workItemImageCache", () => ({ fetchWorkItemImageCached: image }));
const active = { id: 5, status: "active", isResolved: false, filePath: "/a", leftLine: null,
  leftLineEnd: null, rightLine: 1, rightLineEnd: null, comments: [] } as PrThread;
const resolved = { ...active, id: 6, isResolved: true };
const note = { ...active, id: -1 };

it("chooses an active discussion before a closed one, never a private note", () => {
  for (const list of [undefined, [], [note]]) expect(pickLineThread(list)).toBeNull();
  expect(pickLineThread([note, resolved, active])).toBe(active);
  expect(pickLineThread([note, resolved])).toBe(resolved);
  const lines = buildDiffLines("old", "new");
  expect(threadLineIndex(lines, { ...active, rightLine: 3, leftLine: 1 })).toBe(0);
  expect(threadLineIndex(lines, { ...active, rightLine: null, leftLine: 3 })).toBeNull();
});

it("routes every action by PR, thread and comment and restores review focus", async () => {
  const pr = demoReviewPullRequests()[0];
  const mutation = () => ({ isPending: false, mutate: vi.fn(), mutateAsync: vi.fn().mockResolvedValue(undefined) });
  const actions = { statusMutation: mutation(), commentMutation: mutation(), likeMutation: mutation(),
    editMutation: mutation(), deleteMutation: mutation() };
  const { result, rerender } = renderHook((url: string | null) => usePrDiffThreadRenderer({ ...pr, webUrl: url },
    actions as unknown as Parameters<typeof usePrDiffThreadRenderer>[1]), { initialProps: "https://example.org/_git/repo" as string | null, wrapper });
  const card = () => result.current.renderThread(active).props;
  expect(result.current.imageTarget?.pr).toMatchObject({ pullRequestId: pr.pullRequestId });
  for (const seq of [1, 2]) {
    act(() => result.current.requestReply(active));
    expect(card().replyRequest).toBe(seq);
    expect(result.current.renderThread(resolved).props.replyRequest).toBe(0);
  }
  const target = { threadId: 5, pullRequestId: pr.pullRequestId, repositoryId: pr.repositoryId };
  await card().onReply("reply");
  expect(actions.commentMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ ...target, content: "reply" }));
  card().onToggleLike(10, true);
  expect(actions.likeMutation.mutate).toHaveBeenCalledWith(expect.objectContaining({ ...target, commentId: 10, liked: true }));
  await card().onEditComment(11, "edited");
  expect(actions.editMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ ...target, commentId: 11, content: "edited" }));
  await card().onDeleteComment(12);
  expect(actions.deleteMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ ...target, commentId: 12 }));
  card().onToggleStatus();
  result.current.toggleThreadStatus(resolved);
  card().onSetStatus("pending");
  expect(actions.statusMutation.mutate.mock.calls.map(([arg]) => [arg.threadId, arg.status]))
    .toEqual([[5, "fixed"], [6, "active"], [5, "pending"]]);
  card().resolveImageSource("https://example.org/img");
  expect(image).toHaveBeenCalledWith({ organizationId: pr.organizationId, url: "https://example.org/img" });
  render(<button data-diff-review>Diff</button>);
  card().onReturnFocus();
  expect(document.activeElement).toBe(screen.getByText("Diff"));
  rerender(null);
  expect(result.current.imageTarget).toBeUndefined();
});

it("does not reopen a cancelled reply when the card is drawn again", () => {
  const pr = demoReviewPullRequests()[0];
  const mutation = () => ({ isPending: false, mutate: vi.fn(), mutateAsync: vi.fn() });
  const actions = { statusMutation: mutation(), commentMutation: mutation(), likeMutation: mutation(), editMutation: mutation(), deleteMutation: mutation() };
  const { result } = renderHook(() => usePrDiffThreadRenderer(pr, actions as unknown as Parameters<typeof usePrDiffThreadRenderer>[1]), { wrapper });
  act(() => result.current.requestReply(active));
  const view = render(<>{result.current.renderThread(active)}</>);
  expect(screen.getByRole("textbox")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  view.rerender(<></>);
  view.rerender(<>{result.current.renderThread(active)}</>);
  expect(screen.queryByRole("textbox")).toBeNull();
  act(() => result.current.requestReply(active));
  view.rerender(<>{result.current.renderThread(active)}</>);
  expect(screen.getByRole("textbox")).toBeTruthy();
});
