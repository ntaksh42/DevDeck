import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handlePrActionKey, PrActionBar } from "./PrActionBar";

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
