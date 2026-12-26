import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BulkActionBar } from "./BulkActionBar";

afterEach(cleanup);

const noop = () => undefined;

function Harness({ onGridKeyDown }: { onGridKeyDown: (key: string) => void }) {
  const [stateOpen, setStateOpen] = useState(false);
  const [count, setCount] = useState(2);
  return (
    <div onKeyDown={(event) => onGridKeyDown(event.key)}>
      {count > 0 ? (
        <BulkActionBar
          count={count}
          typeBreakdown={[]}
          stateBreakdown={[]}
          onClear={noop}
          stateOpen={stateOpen}
          onStateOpenChange={setStateOpen}
          stateOptions={["New", "Active"]}
          stateLoading={false}
          statePending={false}
          onStateSelect={() => setCount(0)}
          assignOpen={false}
          onAssignOpenChange={noop}
          assignQuery=""
          onAssignQueryChange={noop}
          assignOptions={[]}
          assignLoading={false}
          assignPending={false}
          onAssignSelect={noop}
          priorityOpen={false}
          onPriorityOpenChange={noop}
          priorityPending={false}
          onPrioritySelect={noop}
          tagsPending={false}
          onTagsApply={noop}
          snoozePending={false}
          onSnoozeOpen={noop}
        />
      ) : null}
      <div data-primary-grid="true">
        <div role="row" aria-selected="true" tabIndex={0}>
          Row
        </div>
      </div>
    </div>
  );
}

function openStatePicker() {
  fireEvent.click(screen.getByRole("button", { name: "Edit selection" }));
  fireEvent.click(screen.getByRole("button", { name: "State" }));
  expect(document.activeElement?.textContent).toBe("New");
}

describe("BulkActionBar keyboard", () => {
  it("closes one level per Escape without reaching the grid's own Escape", () => {
    const onGridKeyDown = vi.fn();
    render(<Harness onGridKeyDown={onGridKeyDown} />);
    openStatePicker();

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "New" })).toBeNull();
    expect(document.activeElement?.textContent).toBe("State");

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "State" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit selection" }));
    expect(onGridKeyDown).not.toHaveBeenCalled();
  });

  it("returns focus to the grid when the applied action removes the bar", async () => {
    render(<Harness onGridKeyDown={noop} />);
    openStatePicker();
    fireEvent.click(screen.getByRole("button", { name: "Active" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("row")));
  });
});
