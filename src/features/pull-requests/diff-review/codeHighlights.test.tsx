import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DiffCodeText, indentScale, hangingIndent } from "./DiffCodeText";
import { buildDiffLines } from "./diffModel";
import { renderSearchHits } from "./renderSearchHits";

const line = buildDiffLines("", "  calculate(value)").find(row => row.kind === "add")!;
const props = { line, tokens: undefined, glueLead: true, commentRanges: [], selected: [], onCallers: vi.fn() };

it.each(["del", "add"] as const)("paints only the changed indent columns (%s)", (kind) => {
  const text = "    \t  static";
  const width = hangingIndent(text, indentScale(4)).first;
  const { container } = render(<DiffCodeText {...props} line={{ ...line, kind, text }}
    indentWidth={width} intraline={[[4, 7]]} />);
  const changed = container.querySelector<HTMLElement>(`[data-indent-paint] .bg-diff-${kind}-word`)!;
  expect(changed.style.flexGrow).toBe("6");
  expect((changed.previousElementSibling as HTMLElement).style.flexGrow).toBe("4");
  expect(container.textContent).toBe(text);
});

it.each([[4, 7], [4, 13], [2, 11], [0, 3]])("marks the full range %i-%i in wrapped code", (start, end) => {
  const hit = { start, end, line: 0 };
  const { container } = render(<DiffCodeText {...props} hits={[hit]} activeHit={hit} />);
  expect(container.textContent).toBe(line.text);
  expect(container.querySelector("mark")?.textContent).toBe(line.text.slice(start, end));
});

it("keeps the whole symbol clickable across colored, selected and commented fragments", () => {
  const tokens = [{ text: "  cal", cls: "keyword" }, { text: "culate(value)", cls: "" }];
  const { container, rerender } = render(<DiffCodeText {...props} tokens={tokens}
    selected={[[3, 6]]} commentRanges={[[6, 10]]} intraline={[[4, 11]]} />);
  expect(container.querySelector(".diff-selected")).toBeTruthy();
  expect(container.querySelector(".underline")).toBeTruthy();
  expect(container.querySelector(".diff-changed")).toBeTruthy();
  const target = screen.getAllByTitle(/Possible callers/)[0];
  fireEvent.click(target);
  expect(props.onCallers).not.toHaveBeenCalled();
  fireEvent.click(target, { ctrlKey: true });
  fireEvent.click(target, { metaKey: true });
  expect(props.onCallers.mock.calls).toEqual([["calculate"], ["calculate"]]);
  rerender(<DiffCodeText {...props} glueLead={false} tokens={[tokens[0]]} />);
  expect(container.textContent).toBe(line.text);
  expect(container.querySelector(".keyword")).toBeNull();
});

it("skips empty tokens without splitting the active hit", () => {
  const hits = [{ line: 0, start: 1, end: 4 }, { line: 0, start: 4, end: 5 }];
  const { container } = render(<>{renderSearchHits(["ab", "", "cde"].map(text => ({ text, cls: "" })), hits, hits[0], text => text)}</>);
  expect(container.querySelector("[aria-current]")?.textContent).toBe("bcd");
  expect(container.textContent).toBe("abcde");
});

it("scales tab indentation and leaves unindented text intact", () => {
  expect(hangingIndent("\tf()", indentScale(4)).paddingLeft).toContain("5ch");
  expect(hangingIndent("  f()", indentScale(2))).toEqual(hangingIndent("  f()"));
  const { container } = render(<DiffCodeText {...props} line={{ ...line, text: "f()" }} />);
  expect(container.textContent).toBe("f()");
});
