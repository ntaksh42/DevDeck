import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PrDiffSearchBar, usePrDiffSearch } from "./PrDiffSearchBar";
import type { DiffLine } from "./diffModel";

const lines: DiffLine[] = [
  { kind: "del", baseLine: 1, targetLine: null, text: "A a" },
  { kind: "add", baseLine: null, targetLine: 1, text: "a" },
  { kind: "context", baseLine: 2, targetLine: 2, text: "A" },
];

function setup() {
  const jump = vi.fn();
  const close = vi.fn();
  function Search() {
    const search = usePrDiffSearch(lines, "one", jump, close);
    return search.open ? <PrDiffSearchBar {...search} onQueryChange={search.setQueryAndJump}
      onScopeChange={search.setScope} onToggleCase={search.toggleCase}
      onClose={search.closeBar} onStep={search.step} /> :
      <button onClick={search.openBar}>Open</button>;
  }
  render(<Search />);
  fireEvent.click(screen.getByText("Open"));
  const input = screen.getByRole("textbox");
  const query = (value: string) => fireEvent.change(input, { target: { value } });
  const button = (name: string) => screen.getByRole("button", { name });
  return { jump, close, input, query, button };
}

it("leaves IME confirmation and cancellation to the input method", () => {
  const { input, query, jump, close } = setup();
  query("a");
  jump.mockClear();
  for (const key of ["Enter", "Escape"]) {
    expect(fireEvent.keyDown(input, { key, isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(input, { key, keyCode: 229 })).toBe(true);
  }
  expect(jump).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it("wraps between occurrences, scopes by revision and resets when changing case", async () => {
  const { input, query, jump, close, button } = setup();
  await waitFor(() => expect(document.activeElement).toBe(input));
  query("a");
  expect(screen.getByText("1 / 4")).toBeTruthy();
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(jump).toHaveBeenLastCalledWith(2);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(jump).toHaveBeenLastCalledWith(0);
  fireEvent.click(button("Next match"));
  expect(screen.getByText("2 / 4")).toBeTruthy();
  fireEvent.click(button("Previous match"));
  fireEvent.click(button("Before"));
  fireEvent.click(button("Before"));
  expect(screen.getByText("1 / 3")).toBeTruthy();
  fireEvent.keyDown(button("After"), { key: " " });
  expect(screen.getByText("1 / 2")).toBeTruthy();
  fireEvent.click(button("Aa"));
  expect(screen.getByText("1 / 1")).toBeTruthy();
  fireEvent.keyDown(button("Both"), { key: "Enter" });
  expect(screen.getByText("1 / 2")).toBeTruthy();
  expect(fireEvent.keyDown(button("Both"), { key: "Tab" })).toBe(true);
  fireEvent.keyDown(button("Both"), { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
});

it("keeps an unmatched query open until dismissed", () => {
  const { input, query, jump, close, button } = setup();
  query(".*");
  expect(screen.getByText("No matches")).toBeTruthy();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(jump).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
  fireEvent.click(button("Open"));
  fireEvent.click(button("Close find bar"));
  expect(close).toHaveBeenCalledTimes(2);
});
