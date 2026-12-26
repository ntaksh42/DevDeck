import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PrDiffGlobalSearch } from "./PrDiffGlobalSearch";
import type { DiffLine } from "./diffModel";
import type { DiffCorpusState } from "./useDiffCorpus";

const files = ["/a", "/b", "/empty", "/missing"].map(path => ({ path, originalPath: null, changeType: "edit" }));
const line = (text: string, index: number): DiffLine => ({
  text, kind: "add", targetLine: index + 1, baseLine: null,
});

function setup(done = true) {
  const onJump = vi.fn();
  const onClose = vi.fn();
  const loadMore = vi.fn();
  const corpus: DiffCorpusState = {
    lines: new Map<string, DiffLine[]>([
      ["/a", [
        { kind: "del", text: "İ.猫", baseLine: 7, targetLine: null },
        { kind: "context", text: "HELLO", targetLine: null, baseLine: null },
        ...Array.from({ length: 39 }, (_, i) => line("hello", i)),
      ]],
      ["/b", [line("hello", 0), line("hello", 1)]],
      ["/empty", []],
    ]),
    stats: new Map(), done, failed: !done, partial: true, remaining: 2, loadMore,
  };
  const props = { files, corpus, onJump, onClose, focusSeq: 0 };
  const view = render(<PrDiffGlobalSearch {...props} />);
  const input = screen.getByRole("textbox");
  const query = (value: string) => fireEvent.change(input, { target: { value } });
  const key = (key: string, options = {}) => fireEvent.keyDown(input, { key, ...options });
  return { ...view, input, query, key, onJump, onClose, loadMore, props };
}

it("marks the original substring even after case folding expands a character", () => {
  const { query, container } = setup();
  query(".猫");
  expect(container.querySelector("mark")?.textContent).toBe(".猫");
  expect(screen.getByText("1 in 1 file")).toBeTruthy();
  expect(screen.getByText("L7")).toBeTruthy();
});

it("distinguishes indexing from an empty result and lets users fetch more", () => {
  const { query, key, onJump, input, rerender, props, loadMore } = setup(false);
  expect(screen.getByText(/Some files could not be read/)).toBeTruthy();
  query("missing");
  expect(screen.getByText("Indexing changed files…")).toBeTruthy();
  rerender(<PrDiffGlobalSearch {...props} corpus={{ ...props.corpus, done: true }} />);
  expect(screen.getByText("No matches found.")).toBeTruthy();
  for (const k of ["ArrowDown", "ArrowUp", "Enter"]) key(k);
  expect(onJump).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Load more files/));
  expect(loadMore).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(input);
});

it("pages, wraps and jumps by keyboard and pointer across file boundaries", () => {
  const { query, key, input, onJump, onClose } = setup();
  query("hello");
  expect(screen.getByText("42 in 2 files")).toBeTruthy();
  expect(screen.getAllByRole("option")).toHaveLength(40);
  key("Enter", { isComposing: true });
  expect(onJump).not.toHaveBeenCalled();
  key("Enter", { shiftKey: true });
  expect(onJump).toHaveBeenLastCalledWith("/b", 1);
  key("Enter");
  expect(onJump).toHaveBeenLastCalledWith("/a", 1);
  key("ArrowUp");
  key("ArrowDown");
  key("Enter");
  expect(onJump).toHaveBeenLastCalledWith("/a", 1);
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getAllByRole("option")).toHaveLength(2);
  fireEvent.click(screen.getAllByRole("option")[0]);
  expect(onJump).toHaveBeenLastCalledWith("/b", 0);
  fireEvent.click(screen.getByText("Previous"));
  const changed = screen.getByText("Changed lines only");
  expect(fireEvent.keyDown(changed, { key: "Enter" })).toBe(true);
  fireEvent.click(changed);
  expect(screen.getByText("41 in 2 files")).toBeTruthy();
  fireEvent.click(changed);
  fireEvent.click(screen.getByTitle("Match case"));
  expect(screen.getByText("41 in 2 files")).toBeTruthy();
  changed.focus();
  fireEvent.keyDown(changed, { key: "F", shiftKey: true, metaKey: true });
  expect(document.activeElement).toBe(input);
  expect(key("f", { shiftKey: true, ctrlKey: true })).toBe(false);
  expect(key("f", { ctrlKey: true })).toBe(true);
  expect(key("x", { shiftKey: true, ctrlKey: true })).toBe(true);
  key("Escape");
  fireEvent.click(screen.getByLabelText("Close PR search"));
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("passes over the hits of a folded file on the first Enter", () => {
  const { query, key, onJump } = setup();
  query("hello");
  fireEvent.click(screen.getByTitle("/a"));
  key("Enter");
  expect(onJump).toHaveBeenLastCalledWith("/b", 0);
  key("Enter");
  expect(onJump).toHaveBeenLastCalledWith("/b", 1);
});
