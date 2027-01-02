import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

it("places search results before matching commands and keeps Tab inside the palette", () => {
  const outsideKeyDown = vi.fn();
  render(
    <div onKeyDown={outsideKeyDown}>
      <CommandPalette
        actions={actions}
        onClose={vi.fn()}
        search={{ items: [{ id: "wi:42", group: "Work Items", label: "#42 Item", run: vi.fn() }], pending: false, onQueryChange: vi.fn() }}
      />
    </div>,
  );
  const input = screen.getByRole("combobox");
  expect(screen.getByRole("option", { name: "#42 Item" }).getAttribute("aria-current")).toBe("true");
  fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
  const last = document.activeElement;
  expect(last).not.toBe(input);
  fireEvent.keyDown(last!, { key: "Tab" });
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(outsideKeyDown).not.toHaveBeenCalled();
});

it("runs the browser action with Ctrl+Enter and contains navigation keys", async () => {
  const run = vi.fn();
  const runAlt = vi.fn();
  const outsideKeyDown = vi.fn();
  render(
    <div onKeyDown={outsideKeyDown}>
      <CommandPalette
        actions={[]}
        onClose={vi.fn()}
        search={{ items: [{ id: "wi:42", group: "Work Items", label: "#42 Item", run, runAlt }], pending: false, onQueryChange: vi.fn() }}
      />
    </div>,
  );
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(runAlt).toHaveBeenCalledTimes(1));
  expect(run).not.toHaveBeenCalled();
  expect(outsideKeyDown).not.toHaveBeenCalled();
});

it("shows search scope and API errors distinctly from empty results", () => {
  render(
    <CommandPalette
      actions={[]}
      onClose={vi.fn()}
      search={{ items: [], pending: false, onQueryChange: vi.fn(), status: "Demo data only", error: "Search permission denied" }}
    />,
  );
  expect(screen.getByRole("status").textContent).toContain("Demo data only");
  expect(screen.getByRole("alert").textContent).toBe("Search permission denied");
});

it("shows the screen scope chip only without search or behind >", () => {
  const search = { items: [], pending: false, onQueryChange: vi.fn() };
  const { rerender } = render(<CommandPalette scope="My Reviews" actions={actions} onClose={vi.fn()} search={search} />);
  expect(screen.queryByText("My Reviews")).toBeNull();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "> focus" } });
  expect(screen.getByText("My Reviews")).toBeTruthy();
  rerender(<CommandPalette scope="My Reviews" actions={actions} onClose={vi.fn()} />);
  expect(screen.getByText("My Reviews")).toBeTruthy();
});

describe("CommandPalette item list", () => {
  const search = { items: [], pending: false, onQueryChange: vi.fn() };
  const commands: CommandPaletteAction[] = [
    { id: "screen", group: "My Reviews", label: "Review files", run: vi.fn() },
    { id: "sync", group: "General", label: "Sync now", run: vi.fn() },
  ];
  const labels = () => screen.queryAllByRole("option").map((option) => option.textContent);

  it("lists commands below items and filters commands behind >", () => {
    const items = [{ id: "wi:1", group: "Items", label: "#1 Fix login", run: vi.fn() }];
    const { rerender } = render(<CommandPalette actions={commands} onClose={vi.fn()} search={{ ...search, items }} />);
    expect(labels()).toEqual(["#1 Fix login", "Review files", "Sync now"]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: ">" } });
    rerender(<CommandPalette actions={commands} onClose={vi.fn()} search={search} />);
    expect(labels()).toEqual(["Review files", "Sync now"]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "> sync" } });
    expect(labels()).toEqual(["Sync now"]);
  });

  it("keeps the newly arrived top search result selected unless the user picked another row", () => {
    const { rerender } = render(<CommandPalette actions={commands} onClose={vi.fn()} search={search} />);
    expect(screen.getByRole("option", { name: "Review files" }).getAttribute("aria-selected")).toBe("true");
    const items = [{ id: "wi:1", group: "Items", label: "#1 Fix login", run: vi.fn() }];
    rerender(<CommandPalette actions={commands} onClose={vi.fn()} search={{ ...search, items }} />);
    expect(screen.getByRole("option", { name: "#1 Fix login" }).getAttribute("aria-selected")).toBe("true");

    rerender(<CommandPalette actions={commands} onClose={vi.fn()} search={search} />);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: "Sync now" }).getAttribute("aria-selected")).toBe("true");
    rerender(<CommandPalette actions={commands} onClose={vi.fn()} search={{ ...search, items }} />);
    expect(screen.getByRole("option", { name: "Sync now" }).getAttribute("aria-selected")).toBe("true");
  });

  it.each(["pr: sync", "wi:sync", "pr:"])("offers no command for %s", (value) => {
    render(<CommandPalette actions={commands} onClose={vi.fn()} search={search} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value } });
    expect(labels()).toEqual([]);
  });

  it("marks the searched words and names the row in full", () => {
    render(
      <CommandPalette
        actions={[]}
        onClose={vi.fn()}
        search={{
          ...search,
          items: [{
            id: "wi:1",
            group: "Items",
            label: "#1 Fix login",
            detail: "Web · Sato",
            run: vi.fn(),
            item: { kind: "workItems", number: "#1", title: "Fix login", state: "Active", workItemType: "Bug" },
          }],
        }}
      />,
    );
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "wi: sato LOG" } });
    const row = screen.getByRole("option", { name: "#1 Fix login Bug Web · Sato Active" });
    expect([...row.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["log", "Sato"]);
  });

  it("keeps the Search row last and says when nothing else matched", () => {
    const fallback = { id: "s", group: "", label: "Search everywhere", run: vi.fn() };
    const { rerender } = render(<CommandPalette actions={commands} onClose={vi.fn()} search={{ ...search, fallback }} />);
    expect(labels()).toEqual(["Review files", "Sync now", "Search everywhere"]);
    rerender(<CommandPalette actions={[]} onClose={vi.fn()} search={{ ...search, fallback }} />);
    expect(screen.getByText("No matching items or commands.")).toBeTruthy();
  });

  it("opens the search tips with ? on an empty box and closes them with Escape first", () => {
    const onClose = vi.fn();
    render(<CommandPalette actions={commands} onClose={onClose} search={search} />);
    const input = screen.getByRole("combobox");
    fireEvent.keyDown(input, { key: "?" });
    expect(screen.getByText("Wiki pages")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByText("Wiki pages")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "why" } });
    fireEvent.keyDown(input, { key: "?" });
    expect(screen.queryByText("Wiki pages")).toBeNull();
  });
});
