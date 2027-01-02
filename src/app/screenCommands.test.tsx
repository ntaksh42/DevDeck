import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { screenCommands } from "./screenCommands";

afterEach(cleanup);

type Keys = (key: string, shift: boolean) => void;

function Grid({ onKey, selected = true }: { onKey: Keys; selected?: boolean }) {
  return (
    <div data-primary-grid="true" onKeyDown={(event) => onKey(event.key, event.shiftKey)}>
      <div role="row" tabIndex={0} aria-selected={selected}>!1</div>
    </div>
  );
}

const labels = (...args: Parameters<typeof screenCommands>) => screenCommands(...args).actions.map((action) => action.label);

it("runs a command by typing its key on the selected row", () => {
  const onKey = vi.fn();
  render(<Grid onKey={onKey} />);
  const { title, actions } = screenCommands("myReviews", null, false);
  expect(title).toBe("My Reviews");
  actions.find((action) => action.label === "Vote: Approve")!.run();
  actions.find((action) => action.label === "Complete pull request…")!.run();
  expect(onKey.mock.calls).toEqual([["a", false], ["C", true]]);
  expect(document.activeElement).toBe(screen.getByRole("row"));
});

it("leaves out what cannot run: changes in read-only mode, and row commands with no row", () => {
  const view = render(<Grid onKey={vi.fn()} />);
  const readOnly = labels("myReviews", null, true);
  expect(readOnly).toContain("Review files");
  expect(readOnly).not.toContain("Vote: Approve");
  view.rerender(<Grid onKey={vi.fn()} selected={false} />);
  expect(labels("myReviews", null, false)).toEqual([]);
});

it("offers applying only while a change is pending", () => {
  const view = render(<Grid onKey={vi.fn()} />);
  expect(labels("myWorkItems", null, false)).not.toContain("Apply pending work item changes");
  view.rerender(<><Grid onKey={vi.fn()} /><span data-staged-changes /></>);
  expect(labels("myWorkItems", null, false)).toContain("Apply pending work item changes");
});

it("offers the diff review's commands while it covers the view", () => {
  const onKey = vi.fn();
  render(
    <>
      <Grid onKey={vi.fn()} />
      <div role="dialog" aria-modal="true" data-diff-review tabIndex={-1} onKeyDown={(event) => onKey(event.key, event.altKey)}>
        <textarea aria-label="comment" />
      </div>
    </>,
  );
  // Opened from a comment box: the key goes to the review, not into the text.
  const { title, actions } = screenCommands("myReviews", screen.getByLabelText("comment"), false);
  expect(title).toBe("PR file review");
  actions.find((action) => action.label === "Submit review…")!.run();
  expect(onKey).toHaveBeenCalledWith("s", true);
});

it("offers nothing behind a dialog, or on a screen without commands", () => {
  render(<><Grid onKey={vi.fn()} /><div role="dialog" aria-modal="true">Confirm</div></>);
  expect(labels("myReviews", null, false)).toEqual([]);
  cleanup();
  expect(labels("settings", null, false)).toEqual([]);
});
