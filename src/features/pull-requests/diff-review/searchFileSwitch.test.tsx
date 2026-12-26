import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PrDiffSearchBar, usePrDiffSearch } from "./PrDiffSearchBar";
import type { DiffLine } from "./diffModel";

const linesOf = (count: number): DiffLine[] =>
  Array.from({ length: count }, (_, at) => ({ kind: "context", baseLine: at + 1, targetLine: at + 1, text: "a" }));
const FIRST = linesOf(2);
const SECOND = linesOf(3);

function setup() {
  const jump = vi.fn();
  function Search({ file, lines }: { file: string; lines: DiffLine[] }) {
    const search = usePrDiffSearch(lines, file, jump, () => {});
    return search.open ? <PrDiffSearchBar {...search} onQueryChange={search.setQueryAndJump}
      onScopeChange={search.setScope} onToggleCase={search.toggleCase}
      onClose={search.closeBar} onStep={search.step} /> :
      <button onClick={search.openBar}>Open</button>;
  }
  const view = render(<Search file="one" lines={FIRST} />);
  fireEvent.click(screen.getByText("Open"));
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "a" } });
  view.rerender(<Search file="two" lines={SECOND} />);
  jump.mockClear();
  return { jump, input };
}

it("goes to the first match of the file switched to, then on", () => {
  const { jump, input } = setup();
  expect(screen.getByText("1 / 3")).toBeTruthy();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(jump).toHaveBeenLastCalledWith(0);
  expect(screen.getByText("1 / 3")).toBeTruthy();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(jump).toHaveBeenLastCalledWith(1);
});

it("goes to the last match of the file switched to with Shift+Enter", () => {
  const { jump, input } = setup();
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(jump).toHaveBeenLastCalledWith(2);
});
