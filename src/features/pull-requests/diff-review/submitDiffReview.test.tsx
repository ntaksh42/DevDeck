import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { usePrReviewActions } from "../usePrReviewActions";
import { SubmitReviewDialog } from "./SubmitReviewDialog";
import { nextUnvotedPr } from "./openPrDiffReview";
import { buildLineCommentAnchor, PrDiffLineComposer, type ComposerTarget } from "./PrDiffLineComposer";
import { buildDiffLines } from "./diffModel";
import type { PendingComment } from "./reviewNotes";

const api = vi.hoisted(() => ({ postPullRequestComment: vi.fn(), submitPullRequestVote: vi.fn() }));
vi.mock("@/lib/azdoCommands", async original => ({
  ...await original<typeof import("@/lib/azdoCommands")>(), ...api,
}));

const pr = demoReviewPullRequests()[0];
const notes: PendingComment[] = ["one", "two"].map((id, i) => ({
  id, kind: "pending", filePath: "/a", comment: { content: id, filePath: "/a" },
  anchor: i ? { line: 2, lineEnd: null, side: "right", text: "two" } : null,
}));

afterEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
});

function setup(initial = notes) {
  const onClose = vi.fn();
  function Review() {
    const [pending, setPending] = useState(initial);
    const remove = (note: PendingComment) => setPending(current => current.filter(item => item.id !== note.id));
    return <SubmitReviewDialog pr={pr} pending={pending} currentVote="No vote" actions={usePrReviewActions(pr)}
      onPosted={remove} onRemove={remove} onClose={onClose} />;
  }
  render(<QueryClientProvider client={new QueryClient()}><Review /></QueryClientProvider>);
  const dialog = screen.getByRole("dialog");
  const key = (key: string, opts = {}) => fireEvent.keyDown(dialog, { key, ...opts });
  const vote = () => fireEvent.click(screen.getByRole("radio", { name: "Approve" }));
  return { onClose, key, vote };
}

it("retries only the failed comment before sending the vote", async () => {
  api.postPullRequestComment.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({});
  api.submitPullRequestVote.mockResolvedValue({});
  const { onClose, key, vote } = setup();
  vote();
  key("Enter", { ctrlKey: true });
  expect((await screen.findByRole("alert")).textContent).toContain("offline");
  expect(screen.queryByText("one")).toBeNull();
  expect(screen.getByText("two")).toBeTruthy();
  expect(api.submitPullRequestVote).not.toHaveBeenCalled();
  key("Enter", { metaKey: true });
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.postPullRequestComment.mock.calls.map(([input]) => input.content)).toEqual(["one", "two", "two"]);
  expect(api.submitPullRequestVote).toHaveBeenCalledOnce();
  expect(api.submitPullRequestVote.mock.calls[0][0].vote).toBe(10);
});

it("does not report comments as sent after a vote-only failure", async () => {
  api.submitPullRequestVote.mockRejectedValue(new Error("offline"));
  const { key, vote } = setup([]);
  key("Enter", { ctrlKey: true });
  expect(api.submitPullRequestVote).not.toHaveBeenCalled();
  vote();
  fireEvent.click(screen.getByText("Submit"));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("offline");
  expect(alert.textContent).toContain("The vote was not sent.");
  expect(alert.textContent).not.toMatch(/comments were sent/i);
});

it("keeps posted comments out of the queue when a subsequent vote fails", async () => {
  api.postPullRequestComment.mockResolvedValue({});
  api.submitPullRequestVote.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({});
  const { vote, onClose } = setup();
  vote();
  fireEvent.click(screen.getByText("Submit"));
  expect((await screen.findByRole("alert")).textContent).toContain("comments were sent");
  fireEvent.click(screen.getByText("Submit"));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.postPullRequestComment).toHaveBeenCalledTimes(2);
});

it("ignores repeat submission and cancellation while sending", async () => {
  let finish!: () => void;
  api.postPullRequestComment.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
  const { key, onClose } = setup();
  fireEvent.click(screen.getAllByText("Remove")[0]);
  expect(document.activeElement).toBe(screen.getByText("Remove"));
  key("Escape", { isComposing: true });
  key("Enter", { isComposing: true });
  key("Enter", { repeat: true });
  key("q");
  expect(api.postPullRequestComment).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Submit"));
  expect(screen.getByText("Sending…")).toBeTruthy();
  key("Enter", { ctrlKey: true });
  key("Escape");
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => finish());
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.postPullRequestComment).toHaveBeenCalledOnce();
  expect(api.submitPullRequestVote).not.toHaveBeenCalled();
});

it.each([["a", 10], ["S", 5], ["w", -5], ["x", -10], ["0", 0]])("chooses the vote on %s and sends it with the comments on Enter", async (letter, value) => {
  api.postPullRequestComment.mockResolvedValue({});
  api.submitPullRequestVote.mockResolvedValue({});
  const { key, onClose } = setup();
  key(letter);
  const chosen = screen.getByRole("radio", { checked: true });
  expect(document.activeElement).toBe(chosen);
  expect(api.postPullRequestComment).not.toHaveBeenCalled();
  expect(api.submitPullRequestVote).not.toHaveBeenCalled();
  fireEvent.keyDown(chosen, { key: "Enter" });
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.postPullRequestComment).toHaveBeenCalledTimes(2);
  expect(api.submitPullRequestVote).toHaveBeenCalledOnce();
  expect(api.submitPullRequestVote.mock.calls[0][0].vote).toBe(value);
});

it("shows Next PR and advances only when Submit & next succeeds", async () => {
  const base = { ...demoReviewPullRequests()[0], myVote: 0 };
  const voted = { ...base, pullRequestId: 201, myVote: 10 };
  const next = { ...base, pullRequestId: 202, myVote: 0, title: "Next unvoted" };
  expect(nextUnvotedPr(base, [base, voted, next])).toEqual(next);
  expect(nextUnvotedPr(next, [base, voted, next])).toEqual(base);
  expect(nextUnvotedPr(base, [base, voted])).toBeNull();

  const onClose = vi.fn();
  const onSubmitAndNext = vi.fn();
  function Wrapper({ target }: { target: typeof next | null }) {
    return (
      <SubmitReviewDialog pr={pr} pending={[]} currentVote="No vote" actions={usePrReviewActions(pr)}
        nextPr={target} onPosted={vi.fn()} onRemove={vi.fn()} onSubmitAndNext={onSubmitAndNext} onClose={onClose} />
    );
  }
  const { rerender } = render(
    <QueryClientProvider client={new QueryClient()}><Wrapper target={null} /></QueryClientProvider>,
  );
  expect(screen.queryByRole("button", { name: "Submit & next" })).toBeNull();

  rerender(
    <QueryClientProvider client={new QueryClient()}><Wrapper target={next} /></QueryClientProvider>,
  );
  expect(screen.getByText(/Next unvoted/)).toBeTruthy();
  api.submitPullRequestVote.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({});
  fireEvent.click(screen.getByRole("radio", { name: "Approve" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit & next" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(onSubmitAndNext).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Submit & next" }));
  await waitFor(() => expect(onSubmitAndNext).toHaveBeenCalledOnce());
  expect(onClose).not.toHaveBeenCalled();
});

it.each([
  ["radio", "Approve", {}, true],
  ["radio", "Approve", { shiftKey: true }, false],
  ["button", "Submit & next", { shiftKey: true }, false],
])("sends from the %s %s with %o, moving on: %s", async (role, name, modifiers, movesOn) => {
  api.submitPullRequestVote.mockResolvedValue({});
  const onClose = vi.fn();
  const onSubmitAndNext = vi.fn();
  function Review() {
    return <SubmitReviewDialog pr={pr} pending={[]} currentVote="No vote" actions={usePrReviewActions(pr)}
      nextPr={{ ...pr, pullRequestId: 202 }} onPosted={vi.fn()} onRemove={vi.fn()} onSubmitAndNext={onSubmitAndNext} onClose={onClose} />;
  }
  render(<QueryClientProvider client={new QueryClient()}><Review /></QueryClientProvider>);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "a" });
  fireEvent.keyDown(screen.getByRole(role, { name }), { key: "Enter", ...modifiers });
  await waitFor(() => expect(movesOn ? onSubmitAndNext : onClose).toHaveBeenCalledOnce());
  expect(movesOn ? onClose : onSubmitAndNext).not.toHaveBeenCalled();
  expect(api.submitPullRequestVote.mock.calls[0][0].vote).toBe(10);
});

it("chooses with the arrows and while Shift is still down, and leaves Enter to Cancel", () => {
  const { key } = setup();
  const checked = () => screen.getByRole("radio", { checked: true }).textContent;
  expect(document.activeElement).toBe(screen.getByRole("radio", { name: /^Keep as is/ }));
  key("ArrowDown");
  expect(checked()).toContain("Approve");
  key("ArrowUp");
  key("ArrowUp");
  expect(checked()).toContain("No vote");
  key("X", { shiftKey: true });
  expect(checked()).toContain("Reject");
  key(")", { shiftKey: true, code: "Digit0" });
  expect(checked()).toContain("No vote");
  fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Enter" });
  expect(api.postPullRequestComment).not.toHaveBeenCalled();
});

it("keeps the vote on arrows from Remove, and sends on Shift+Enter there without removing", async () => {
  api.postPullRequestComment.mockResolvedValue({});
  const { onClose } = setup();
  const remove = screen.getAllByText("Remove")[0];
  remove.focus();
  fireEvent.keyDown(remove, { key: "ArrowDown" });
  expect(document.activeElement).toBe(remove);
  expect(screen.getByRole("radio", { checked: true }).textContent).toContain("Keep as is");
  // Not prevented, so the browser presses Remove itself.
  expect(fireEvent.keyDown(remove, { key: "Enter" })).toBe(true);
  expect(fireEvent.keyDown(remove, { key: "Enter", shiftKey: true })).toBe(false);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.postPullRequestComment).toHaveBeenCalledTimes(2);
});

it("moves to the vote after the last Remove, and wraps Shift+Tab from the chosen vote", () => {
  const { key } = setup([notes[0]]);
  fireEvent.click(screen.getByText("Remove"));
  expect(document.activeElement).toBe(screen.getByRole("radio", { checked: true }));
  key("a");
  fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Submit" }));
});

it("ignores a held key, a modifier and keys while sending, and keeps the vote for a retry", async () => {
  api.submitPullRequestVote.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({});
  const { key, onClose } = setup([]);
  key("S", { shiftKey: true, repeat: true });
  key("s", { repeat: true });
  key("a", { ctrlKey: true });
  expect(screen.getByRole("radio", { checked: true }).textContent).toContain("Keep as is");
  key("a");
  key("Enter");
  key("x");
  await screen.findByRole("alert");
  expect(document.activeElement).toBe(screen.getByRole("dialog"));
  fireEvent.click(screen.getByText("Submit"));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.submitPullRequestVote.mock.calls.map(([input]) => input.vote)).toEqual([10, 10]);
});

it("closes without sending on Escape", () => {
  const { key, onClose } = setup();
  key("Escape");
  expect(onClose).toHaveBeenCalledOnce();
  expect(api.postPullRequestComment).not.toHaveBeenCalled();
});

const lines = buildDiffLines("old\ncommon\n", "new\ncommon\n");
function composer(target: ComposerTarget) {
  const props = {
    pr, target, lines, filePath: "/src/a.ts", busy: false, mentionSearch: async () => [],
    onPost: vi.fn().mockResolvedValue(undefined), onAddToReview: vi.fn().mockResolvedValue(undefined),
    onClose: vi.fn(), onSubmitted: vi.fn(),
  };
  render(<PrDiffLineComposer {...props} />);
  return props;
}

it("keeps a file-level comment without line metadata", async () => {
  const props = composer({ kind: "file" });
  const box = screen.getByPlaceholderText("Comment on this file…");
  fireEvent.change(box, { target: { value: "check" } });
  fireEvent.click(screen.getByText("Add to review"));
  await waitFor(() => expect(props.onAddToReview).toHaveBeenCalledWith({
    content: "check", label: "file /src/a.ts", code: "", anchor: null,
  }));
});

it("appends a suggestion to the existing comment and submits its target range", async () => {
  const props = composer({ kind: "lines", startIndex: 1, endIndex: 2 });
  const box = screen.getByPlaceholderText("Write a comment…");
  fireEvent.change(box, { target: { value: "try" } });
  fireEvent.click(screen.getByText("Insert suggestion"));
  fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(props.onPost).toHaveBeenCalledWith(expect.objectContaining({
    content: expect.stringContaining("suggestion\nnew\ncommon"), anchor: { rightLine: 1, rightLineEnd: 2, rightOffset: 1, rightOffsetEnd: 7 },
  })));
});

it("does not offer a suggestion on removed text", () => {
  composer({ kind: "lines", startIndex: 0, endIndex: 0 });
  expect(screen.queryByText("Insert suggestion")).toBeNull();
  expect(screen.getByText(/removed line/)).toBeTruthy();
});

it("keeps reversed columns and handles lines without a valid anchor", () => {
  expect(buildLineCommentAnchor(lines, 2, 0, 5, 2, "left")).toMatchObject({
    leftLine: 1, leftLineEnd: 2, leftOffset: 2, leftOffsetEnd: 5, suggestionCode: "old\ncommon",
  });
  expect(buildLineCommentAnchor(lines, 2, 2, 1, 4, "left").label).toContain("before");
  expect(buildLineCommentAnchor(lines, 2, 1, 4, 1).rightOffset).toBe(1);
  expect(buildLineCommentAnchor(lines, 1, 1, 1, 1, "left").rightLine).toBe(1);
  expect(buildLineCommentAnchor(lines, 5, 5).leftLine).toBeUndefined();
});

it("uses a right-side single-line draft and a fallback label for unnumbered rows", () => {
  composer({ kind: "lines", startIndex: 1, endIndex: 1 });
  expect(screen.getByText("New comment on line 1")).toBeTruthy();
  const row = { kind: "context" as const, text: "", baseLine: null, targetLine: null };
  expect(buildLineCommentAnchor([row], 0, 0).label).toBe("line ");
  expect(buildLineCommentAnchor([{ ...row, baseLine: 7 }], 0, 0).label).toBe("line 7");
});

it("names the files not viewed without stopping the vote", async () => {
  api.submitPullRequestVote.mockResolvedValue({});
  function Review({ unviewed }: { unviewed: string[] }) {
    return <SubmitReviewDialog pr={pr} pending={[]} currentVote="No vote" actions={usePrReviewActions(pr)}
      unviewed={unviewed} fileCount={5} onPosted={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()} />;
  }
  const client = new QueryClient();
  const at = (unviewed: string[]) => <QueryClientProvider client={client}><Review unviewed={unviewed} /></QueryClientProvider>;
  const { rerender } = render(at(["/src/a.ts", "/src/b.ts", "/c.ts", "/d.ts"]));
  expect(screen.getByText("4 of 5 files are not viewed: a.ts, b.ts, c.ts and 1 more")).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "A" });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", shiftKey: true });
  await waitFor(() => expect(api.submitPullRequestVote).toHaveBeenCalledOnce());
  rerender(at([]));
  expect(screen.queryByText(/not viewed/)).toBeNull();
});

it("tells about a newer push and shows it with U, but not from a held key", () => {
  const onShow = vi.fn();
  function Review() {
    return <SubmitReviewDialog pr={pr} pending={[]} currentVote="No vote" actions={usePrReviewActions(pr, true)}
      newPush={{ files: 2, onShow }} onPosted={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()} />;
  }
  render(<QueryClientProvider client={new QueryClient()}><Review /></QueryClientProvider>);
  expect(screen.getByRole("status").textContent).toContain("2 files changed since the version you read.");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "u", repeat: true });
  expect(onShow).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "u" });
  expect(onShow).toHaveBeenCalledOnce();
});
