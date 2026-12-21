import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { demoThreadsFor } from "@/lib/demo/prReview";
import { usePrReviewActions } from "../usePrReviewActions";
import { buildDiffLines } from "./diffModel";
import { useReviewComments } from "./useReviewComments";

const api = vi.hoisted(() => ({
  postPullRequestComment: vi.fn(),
  applyPullRequestSuggestion: vi.fn(),
  setPullRequestThreadStatus: vi.fn(),
}));
vi.mock("@/lib/azdoCommands", async original => ({
  ...await original<typeof import("@/lib/azdoCommands")>(), ...api,
}));

const pr = demoReviewPullRequests()[0];
const file = { path: "/test.ts", changeType: "edit", originalPath: null };
const thread = { ...demoThreadsFor(pr.pullRequestId)[0], filePath: file.path, rightLine: 1, rightLineEnd: 1 };
const latest = { baseCommitId: "base", targetCommitId: "head", files: [file], iterationId: 2, compareTo: null };
const diff = { filePath: file.path, baseContent: "", targetContent: "first", baseUnavailableReason: null, targetUnavailableReason: null };
const lines = buildDiffLines("", "first");
const written = { content: "review", anchor: null, label: "file", code: "" };

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

function setup(loaded = true) {
  const client = new QueryClient();
  const focus = vi.fn();
  const hook = renderHook((ready: boolean) => useReviewComments({
    pr, shown: ready ? latest : undefined, latest, range: { kind: "all" },
    actions: usePrReviewActions(pr), mentionSearch: async () => [], backToReview: focus, folded: false,
    drawThread: (_, suggestion) => suggestion!("replacement"),
  }), { initialProps: loaded, wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  const show = (isResolved = false) => {
    const notes = hook.result.current.visible;
    return render(<QueryClientProvider client={client}>
      {hook.result.current.renderThread({ ...thread, isResolved }, lines, new Map(notes.map(note => [thread.id, note])))}
    </QueryClientProvider>);
  };
  return { ...hook, show, focus };
}

it("retains an error until the changes load and retries a direct post", async () => {
  const { result, rerender } = setup(false);
  await act(async () => {
    await expect(result.current.post(written, file, diff)).rejects.toThrow("not loaded");
  });
  expect(result.current.writeError).toContain("not sent");
  expect(api.postPullRequestComment).not.toHaveBeenCalled();
  rerender(true);
  api.postPullRequestComment.mockResolvedValue(thread);
  await act(async () => result.current.post(written, file, diff));
  expect(result.current.writeError).toBeNull();
  expect(api.postPullRequestComment).toHaveBeenCalledOnce();
});

it("edits and discards the local draft without a remote mutation", async () => {
  const { result, show } = setup();
  await act(async () => result.current.addToReview(written, file, diff, null));
  show();
  fireEvent.click(screen.getByText("Edit"));
  fireEvent.change(screen.getByPlaceholderText("Edit pending comment…"), { target: { value: "revised" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(result.current.notes.pending[0].comment.content).toBe("revised"));
  fireEvent.click(await screen.findByText("Delete"));
  expect(result.current.visible).toEqual([]);
  expect(api.postPullRequestComment).not.toHaveBeenCalled();
});

it("ignores missing lines and removes a completed bookmark", () => {
  const { result, show } = setup();
  act(() => result.current.toggleLater(file.path, lines, 4, "right"));
  expect(result.current.visible).toEqual([]);
  act(() => result.current.toggleLater(file.path, lines, 0, "right"));
  show();
  const input = screen.getByLabelText("Note to self");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "question" } });
  fireEvent.blur(input);
  expect(result.current.notes.later[0].note).toBe("question");
  fireEvent.click(screen.getByText("Done"));
  expect(result.current.visible).toEqual([]);
});

it.each([false, true])("resolves only active suggestions after applying, resolved=%s", async resolved => {
  const { show } = setup();
  api.applyPullRequestSuggestion.mockResolvedValue("123456789");
  api.setPullRequestThreadStatus.mockResolvedValue(thread);
  show(resolved);
  fireEvent.click(screen.getByText("Apply"));
  fireEvent.click(screen.getByText("Commit"));
  await waitFor(() => expect(api.applyPullRequestSuggestion).toHaveBeenCalledOnce());
  await waitFor(() => expect(api.setPullRequestThreadStatus).toHaveBeenCalledTimes(resolved ? 0 : 1));
});
