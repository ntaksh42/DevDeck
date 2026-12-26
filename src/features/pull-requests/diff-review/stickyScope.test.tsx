import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { buildDiffLines, enclosingDeclarationEntry } from "./diffModel";
import { PrDiffStickyScope } from "./PrDiffStickyScope";

it("tracks the first visible row and jumps back to its declaration", async () => {
  const pane = document.createElement("div");
  const row = document.createElement("div");
  row.dataset.diffLine = "1";
  pane.append(row.cloneNode(), row);
  row.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20);
  const lines = buildDiffLines("", "function read() {\n  return true;\n}");
  const onJump = vi.fn();
  const scope = (source = lines, language: string | null = "ts") =>
    <PrDiffStickyScope lines={source} language={language} scrollContainerRef={{ current: pane }} onJump={onJump} />;
  const view = render(scope());
  expect(screen.queryByRole("button")).toBeNull();
  pane.scrollTop = 40;
  fireEvent.scroll(pane);
  expect(screen.getByText("L1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "function read()" }));
  expect(onJump).toHaveBeenCalledWith(0);
  row.dataset.diffLine = "missing";
  fireEvent.scroll(pane);
  // It stays while the reader is still scrolling, or it would flicker between two functions.
  expect(screen.getByRole("button")).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  row.dataset.diffLine = "1";
  view.rerender(scope(lines.map(line => ({ ...line, targetLine: null, baseLine: null }))));
  expect(screen.getByRole("button")).toBeTruthy();
  expect(screen.queryByText("L1")).toBeNull();
  view.rerender(scope([]));
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(scope(lines, null));
  expect(screen.queryByRole("region")).toBeNull();
});

it("skips removed declarations, blank lines and nested statements", () => {
  const lines = buildDiffLines("function gone() {", "function show() {\n\n\tif (ok) {\n\t\tdisplay();");
  expect(enclosingDeclarationEntry(lines, 3, "ts")?.text).toBe("function show()");
  expect(enclosingDeclarationEntry(lines, 4, "ts")).toBeNull();
  expect(enclosingDeclarationEntry(lines, 0, "ts")).toBeNull();
  const heading = buildDiffLines("", "# Title").map(line => ({ ...line, baseLine: 2, targetLine: null }));
  expect(enclosingDeclarationEntry(heading, 0, "markdown")?.lineNumber).toBe(2);
});

it("handles unheaded Markdown, a removed final newline and an empty whitespace comparison", () => {
  expect(enclosingDeclarationEntry(buildDiffLines("", "plain"), 0, "markdown")).toBeNull();
  expect(buildDiffLines("a\n", "a").find(line => line.kind === "add")?.noNewline).toBe(true);
  expect(buildDiffLines("", "a", { ignoreWhitespace: "all" })).toHaveLength(1);
  expect(buildDiffLines("same\n", "same", { ignoreWhitespace: "all" })[0].kind).toBe("context");
});
