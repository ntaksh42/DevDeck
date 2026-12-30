import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pushToast } from "@/lib/toast";
import { handlePrActionKey, PrActionBar, requestFailedRunInPreview } from "./PrActionBar";

vi.mock("@/lib/toast", () => ({ NOTICE_TOAST_MS: 5000, pushToast: vi.fn() }));

function renderBar(overrides: Partial<Parameters<typeof PrActionBar>[0]> = {}) {
  const onVote = vi.fn();
  const onComplete = vi.fn();
  const onSelectMergeStrategy = vi.fn();
  render(
    <div data-testid="pane" onKeyDown={(event) => handlePrActionKey(event)}>
      <PrActionBar
        myVote={0}
        voting={false}
        readOnly={false}
        updating={false}
        onVote={onVote}
        onComplete={onComplete}
        menu={{
          isDraft: false,
          autoComplete: false,
          targetBranch: "main",
          mergeStrategy: "squash",
          onSelectMergeStrategy,
          deleteSourceBranch: false,
          transitionWorkItems: false,
          onToggleDeleteSourceBranch: vi.fn(),
          onToggleTransitionWorkItems: vi.fn(),
          onAction: vi.fn(),
        }}
        {...overrides}
      />
    </div>,
  );
  return { onVote, onComplete, onSelectMergeStrategy, pane: screen.getByTestId("pane") };
}

afterEach(cleanup);

describe("PrActionBar", () => {
  it("marks the current vote and resets it by button or 0", () => {
    const { onVote, pane } = renderBar({ myVote: 10 });
    expect(screen.getByRole("button", { name: "Approve" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Reset vote" }));
    fireEvent.keyDown(pane, { key: "0" });
    expect(onVote.mock.calls).toEqual([[0], [0]]);
  });

  it("offers no reset without a vote", () => {
    const { onVote, pane } = renderBar();
    expect(screen.queryByRole("button", { name: "Reset vote" })).toBeNull();
    fireEvent.keyDown(pane, { key: "0" });
    expect(onVote).not.toHaveBeenCalled();
    expect(vi.mocked(pushToast)).toHaveBeenLastCalledWith("There is no vote to reset.", undefined, 5000);
  });

  it("tells why Shift+C waits while a change is saved", () => {
    const { onComplete, pane } = renderBar({ updating: true });
    fireEvent.keyDown(pane, { key: "C", shiftKey: true });
    expect(onComplete).not.toHaveBeenCalled();
    expect(vi.mocked(pushToast)).toHaveBeenLastCalledWith("The last change is still being saved.", undefined, 5000);
  });

  it("says so when Shift+Enter finds no failed run, and leaves a focused button alone", () => {
    const { pane } = renderBar();
    fireEvent.keyDown(pane, { key: "Enter", shiftKey: true });
    expect(vi.mocked(pushToast)).toHaveBeenLastCalledWith("No failed build is listed under Merge requirements.", undefined, 5000);
    expect(fireEvent.keyDown(screen.getByRole("button", { name: "Approve" }), { key: "Enter", shiftKey: true })).toBe(true);
  });

  it("looks for the failed run in every open preview", async () => {
    vi.mocked(pushToast).mockClear();
    render(<><div data-review-preview /><div data-review-preview><button type="button" data-pr-action="complete" /></div></>);
    requestFailedRunInPreview();
    await waitFor(() => expect(vi.mocked(pushToast)).toHaveBeenLastCalledWith("No failed build is listed under Merge requirements.", undefined, 5000));
  });

  it("votes and completes by key", () => {
    const { onVote, onComplete, pane } = renderBar();
    for (const key of ["a", "s", "w", "x"]) fireEvent.keyDown(pane, { key });
    expect(onVote.mock.calls).toEqual([[10], [5], [-5], [-10]]);
    fireEvent.keyDown(pane, { key: "c" });
    expect(onComplete).not.toHaveBeenCalled();
    fireEvent.keyDown(pane, { key: "C", shiftKey: true });
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it("does nothing on a closed pull request or while a vote is saved", () => {
    const closed = renderBar({ closedAs: "completed" });
    fireEvent.keyDown(closed.pane, { key: "a" });
    fireEvent.keyDown(closed.pane, { key: "C", shiftKey: true });
    expect(closed.onVote).not.toHaveBeenCalled();
    expect(closed.onComplete).not.toHaveBeenCalled();
    cleanup();
    const saving = renderBar({ voting: true });
    fireEvent.keyDown(saving.pane, { key: "a" });
    expect(saving.onVote).not.toHaveBeenCalled();
    expect(vi.mocked(pushToast)).toHaveBeenLastCalledWith(expect.stringContaining("still being saved"), undefined, 5000);
  });

  it("leaves the keys of an open status list alone", () => {
    const { onVote, pane } = renderBar();
    const list = document.createElement("div");
    list.setAttribute("role", "listbox");
    pane.append(list);
    fireEvent.keyDown(list, { key: "w" });
    expect(onVote).not.toHaveBeenCalled();
  });

  it("says so when the buttons are not there yet", () => {
    render(<div data-testid="empty" onKeyDown={(event) => handlePrActionKey(event)} />);
    fireEvent.keyDown(screen.getByTestId("empty"), { key: "a" });
    expect(vi.mocked(pushToast)).toHaveBeenLastCalledWith(expect.stringContaining("Conversation"), undefined, 5000);
  });

  it("picks the merge strategy in the menu, where the vote keys do not act", () => {
    const { onVote, onSelectMergeStrategy } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const rebase = screen.getByRole("menuitemradio", { name: "Rebase" });
    fireEvent.click(rebase);
    expect(onSelectMergeStrategy).toHaveBeenCalledWith("rebase");
    fireEvent.keyDown(rebase, { key: "a" });
    expect(onVote).not.toHaveBeenCalled();
  });
});
