import type { PrChangedFile } from "@/lib/azdoCommands";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { buildFileTree, useCollapsedFolders } from "./fileTree";
import { testCounterpart } from "./testCounterpart";
import { languageForPath } from "./syntax";
import { PrDiffFileList } from "./PrDiffFileList";

const make = (path: string, changeType = "edit", originalPath: string | null = null) =>
  ({ path, changeType, originalPath, contentId: null, changeTrackingId: null });
const a = make("/src/a", "rename", "/src/old");
const b = make("/src/b", "delete");
const c = make("/src/sub/c", "add");
const lock = make("/src/yarn.lock");
const root = make("/root");
const props = {
  rows: buildFileTree([b, c, lock, root, a]), selectedPath: a.path,
  isViewed: (file: PrChangedFile) => file === a, isNew: (file: PrChangedFile) => file === b,
  commentCount: (file: PrChangedFile) => file === b ? 2 : 0,
  onToggleFolder: vi.fn(), onSelect: vi.fn(), onToggleViewed: vi.fn(), onSetViewed: vi.fn(),
};
const names = () => [...document.querySelectorAll<HTMLElement>("[data-diff-file]")].map((row) => row.textContent);

it("acts on every file in a folder and closes the folders inside it", () => {
  const view = render(<PrDiffFileList {...props} />);
  const folder = screen.getByLabelText("Viewed folder: src");
  expect(folder.getAttribute("aria-checked")).toBe("mixed");
  fireEvent.keyDown(folder, { key: "v" });
  for (const modifiers of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }])
    fireEvent.keyDown(folder, { key: "v", ...modifiers });
  fireEvent.keyDown(folder, { key: "x" });
  expect(props.onSetViewed.mock.calls).toEqual([[[c, a, b, lock], true]]);
  fireEvent.click(screen.getByLabelText("Viewed folder: src/sub"));
  expect(props.onSetViewed).toHaveBeenLastCalledWith([c], true);
  fireEvent.click(screen.getByTitle("/src/old → /src/a"));
  expect(props.onSelect).toHaveBeenCalledWith(a);
  fireEvent.click(screen.getByLabelText("Viewed: /src/b"));
  expect(props.onToggleViewed).toHaveBeenCalledWith(b);
  fireEvent.click(screen.getByTitle("src"));
  expect(props.onToggleFolder).toHaveBeenCalledWith("src");
  view.rerender(<PrDiffFileList {...props} selectedPath={null} isViewed={() => true} collapsedFolders={new Set(["src"])} />);
  expect(names()).toEqual(["root"]);
  expect(screen.queryByTitle("src/sub")).toBeNull();
  expect(screen.getByTitle("2 active comments")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Viewed folder: src"));
  expect(props.onSetViewed).toHaveBeenLastCalledWith([c, a, b, lock], false);
});

it("shows only the own name of a folder and marks what is not an edit", () => {
  render(<PrDiffFileList {...props} />);
  expect(screen.getByTitle("src/sub").textContent).toBe("sub");
  expect(names()).toEqual(["c+", "a→", "b−New2", "yarn.lock", "root"]);
});

it("scrolls to the open file when it comes into the list, not when something else closes", () => {
  const scroll = vi.fn();
  HTMLElement.prototype.scrollIntoView = scroll;
  const at = (...closed: string[]) => <PrDiffFileList {...props} collapsedFolders={new Set(closed)} />;
  const view = render(at());
  scroll.mockClear();
  view.rerender(at("src/sub"));
  view.rerender(at("src"));
  expect(scroll).not.toHaveBeenCalled();
  view.rerender(at());
  expect(scroll).toHaveBeenCalledTimes(1);
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

it("opens every folder around a newly selected file and leaves the others closed", () => {
  const { result, rerender } = renderHook((path: string | null) => useCollapsedFolders(path), { initialProps: null as string | null });
  for (const key of ["src", "src/sub", "docs"]) act(() => result.current.toggleFolder(key));
  act(() => result.current.toggleFolder("other"));
  act(() => result.current.toggleFolder("other"));
  rerender("/root");
  expect(result.current.collapsedFolders.size).toBe(3);
  rerender(a.path);
  expect([...result.current.collapsedFolders]).toEqual(["src/sub", "docs"]);
  rerender(c.path);
  expect([...result.current.collapsedFolders]).toEqual(["docs"]);
});

it("prefers the nearest test when multiple modules use the same file name", () => {
  const nearby = make("/src/app/tests/cart.test.ts");
  const distant = make("/tests/cart.spec.ts");
  expect(testCounterpart([distant, nearby], "/src/app/cart.ts")).toBe(nearby);
  expect(languageForPath("/src/README")).toBeNull();
});
