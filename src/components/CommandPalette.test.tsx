import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CommandPalette, type CommandPaletteAction } from "./CommandPalette";

afterEach(cleanup);

const USAGE_KEY = "azdodeck:commandPalette:usage";

const actions: CommandPaletteAction[] = [
  { id: "nav-a", group: "Navigation", label: "Go to A", run: vi.fn() },
  { id: "nav-b", group: "Navigation", label: "Go to B", run: vi.fn() },
  { id: "focus-a", group: "Focus", label: "Focus A", run: vi.fn() },
  { id: "focus-b", group: "Focus", label: "Focus B", run: vi.fn() },
];

it("follows real pointer movement only, not rows sliding under a resting pointer", () => {
  render(<CommandPalette actions={actions} onClose={vi.fn()} />);
  const [first, , third] = screen.getAllByRole("option");
  // What the browser sends when the list opens or scrolls under the pointer.
  fireEvent.mouseOver(third);
  fireEvent.mouseEnter(third);
  expect(first.getAttribute("aria-selected")).toBe("true");
  fireEvent.mouseMove(third);
  expect(third.getAttribute("aria-selected")).toBe("true");
});

it("leaves Enter on the close button to its native click action", () => {
  const run = vi.fn();
  const onClose = vi.fn();
  render(<CommandPalette actions={[{ id: "a", group: "Commands", label: "Run A", run }]} onClose={onClose} />);
  const close = screen.getByRole("button", { name: "Close command palette" });
  expect(fireEvent.keyDown(close, { key: "Enter" })).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(close);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(run).not.toHaveBeenCalled();
});

it("moves keyboard focus with the selection when navigating from a row", () => {
  render(<CommandPalette actions={actions} onClose={vi.fn()} />);
  const [a, b] = screen.getAllByRole("option");
  act(() => a.focus());
  fireEvent.keyDown(a, { key: "ArrowDown" });
  expect(document.activeElement).toBe(b);
  fireEvent.keyDown(b, { key: "ArrowUp" });
  expect(document.activeElement).toBe(a);
});

describe("CommandPalette grouping", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function renderedGroupHeaders(): string[] {
    return screen
      .getAllByText(/^(Navigation|Focus)$/)
      .map((node) => node.textContent ?? "");
  }

  it("emits each group header exactly once when usage sort is applied", () => {
    // Seed usage so a low-priority group member would otherwise float to the top
    // and split its group apart from the global usage-descending sort.
    window.localStorage.setItem(
      USAGE_KEY,
      JSON.stringify({ "focus-b": 1000, "nav-a": 10 }),
    );

    render(<CommandPalette actions={actions} onClose={vi.fn()} />);

    const headers = renderedGroupHeaders();
    expect(headers).toEqual(["Navigation", "Focus"]);
  });

  it("sorts by usage within a group without breaking the group", () => {
    window.localStorage.setItem(
      USAGE_KEY,
      JSON.stringify({ "nav-b": 5000 }),
    );

    render(<CommandPalette actions={actions} onClose={vi.fn()} />);

    const labels = screen
      .getAllByRole("option")
      .map((node) => node.textContent ?? "")
      .filter((text) => /Go to|Focus/.test(text));

    expect(labels).toEqual(["Go to B", "Go to A", "Focus A", "Focus B"]);
  });
});

describe("CommandPalette IME composition", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("does not run the active row or close when Enter/Escape confirm an IME composition", () => {
    const onClose = vi.fn();
    render(
      <CommandPalette
        actions={[{ id: "nav-a", group: "Navigation", label: "Go to A", run: vi.fn() }]}
        onClose={onClose}
      />,
    );
    const input = screen.getByPlaceholderText("Type a command…");

    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });

    // Running a row (and Escape) both call onClose, so it covers either misfire.
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

it("keeps Tab and its own keys inside the palette", () => {
  const outsideKeyDown = vi.fn();
  render(<div onKeyDown={outsideKeyDown}><CommandPalette actions={actions} onClose={vi.fn()} /></div>);
  const input = screen.getByRole("combobox");
  fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
  const last = document.activeElement;
  expect(last).not.toBe(input);
  fireEvent.keyDown(last!, { key: "Tab" });
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(outsideKeyDown).not.toHaveBeenCalled();
});

it("lists every command before anything is typed, then only those that match all words", () => {
  render(<CommandPalette scope="My Reviews" actions={[...actions, { id: "off", group: "Focus", label: "Off", disabled: true, run: vi.fn() }]} onClose={vi.fn()} />);
  const labels = () => screen.queryAllByRole("option").map((option) => option.textContent);
  expect(screen.getByText("My Reviews")).toBeTruthy();
  expect(labels()).toEqual(["Go to A", "Go to B", "Focus A", "Focus B"]);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "focus b" } });
  expect(labels()).toEqual(["Focus B"]);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "#123" } });
  expect(screen.getByText("No matching commands.")).toBeTruthy();
});
