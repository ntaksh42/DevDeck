import type { PrChangedFile } from "@/lib/azdoCommands";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { buildFileTree, GENERATED_FOLDER, useCollapsedFolders } from "./fileTree";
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
  fileStats: new Map([[a.path, { added: 1, removed: 1 }], [b.path, { added: 0, removed: 2 }],
    [c.path, { added: 3, removed: 0 }], [root.path, { added: 0, removed: 0 }]]),
  onToggleFolder: vi.fn(), onSelect: vi.fn(), onToggleViewed: vi.fn(), onSetViewed: vi.fn(),
};

it("includes nested files but excludes generated files in folder actions", () => {
  const view = render(<PrDiffFileList {...props} />);
  const folder = screen.getByLabelText("Viewed folder: src");
  expect(folder.getAttribute("aria-checked")).toBe("mixed");
  fireEvent.keyDown(folder, { key: "v" });
  for (const modifiers of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }])
    fireEvent.keyDown(folder, { key: "v", ...modifiers });
  fireEvent.keyDown(folder, { key: "x" });
  expect(props.onSetViewed.mock.calls).toEqual([[[a, b, c], true]]);
  fireEvent.click(screen.getByLabelText("Viewed folder: " + GENERATED_FOLDER));
  expect(props.onSetViewed).toHaveBeenLastCalledWith([lock], true);
  fireEvent.click(screen.getByTitle("/src/old → /src/a"));
  expect(props.onSelect).toHaveBeenCalledWith(a);
  fireEvent.click(screen.getByLabelText("Viewed: /src/b"));
  expect(props.onToggleViewed).toHaveBeenCalledWith(b);
  fireEvent.click(screen.getByTitle("src"));
  expect(props.onToggleFolder).toHaveBeenCalledWith("src");
  view.rerender(<PrDiffFileList {...props} selectedPath={null} isViewed={() => true}
    collapsedFolders={new Set(["src", GENERATED_FOLDER])} />);
  expect(screen.queryByTitle("/src/b")).toBeNull();
  expect(screen.getByText(/2💬/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Viewed folder: src"));
  expect(props.onSetViewed).toHaveBeenLastCalledWith([a, b, c], false);
  view.rerender(<PrDiffFileList {...props} rows={[]} emptyText="No matches" />);
  expect(screen.getByText("No matches")).toBeTruthy();
  view.rerender(<PrDiffFileList {...props} rows={[]} />);
  expect(screen.queryByText("No matches")).toBeNull();
});

it("expands a newly selected folder without opening its peers", () => {
  const { result, rerender } = renderHook((path: string | null) => useCollapsedFolders(path), { initialProps: null as string | null });
  const toggle = () => act(() => result.current.toggleFolder("src"));
  toggle();
  toggle();
  expect(result.current.collapsedFolders.has("src")).toBe(false);
  toggle();
  rerender("/root");
  expect(result.current.collapsedFolders.has("src")).toBe(true);
  rerender(a.path);
  expect([...result.current.collapsedFolders]).toEqual([GENERATED_FOLDER]);
  rerender(b.path);
  rerender(lock.path);
  expect(result.current.collapsedFolders.size).toBe(0);
});

it("prefers the nearest test when multiple modules use the same file name", () => {
  const nearby = make("/src/app/tests/cart.test.ts");
  const distant = make("/tests/cart.spec.ts");
  expect(testCounterpart([distant, nearby], "/src/app/cart.ts")).toBe(nearby);
  expect(languageForPath("/src/README")).toBeNull();
});
