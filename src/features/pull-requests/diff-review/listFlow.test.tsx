import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { commentLine, threadsByFile } from "./commentRows";
import type { CommentFilter } from "./fileFilter";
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
const thread = (id: number, rightLine: number | null, content: string, isResolved = false): PrThread => ({
  id, status: null, isResolved, filePath: b.path, rightLine, rightLineEnd: null, leftLine: null, leftLineEnd: null,
  comments: [{ id: 1, parentCommentId: null, content, author: "Riley Reviewer", publishedDate: null, isSystem: false, isMine: false, likesCount: 0, isLikedByMe: false }],
});
const props = {
  rows: buildFileTree([b, c, lock, root, a]), selectedPath: a.path,
  isViewed: (file: PrChangedFile) => file === a, isNew: (file: PrChangedFile) => file === b,
  commentCount: (file: PrChangedFile) => file === b ? 2 : 0,
  onToggleFolder: vi.fn(), onSelect: vi.fn(), onOpenThread: vi.fn(), onToggleViewed: vi.fn(), onSetViewed: vi.fn(),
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

it("lists the comments under their file, opens one and closes them", () => {
  const threads = threadsByFile([thread(3, 9, "Second"), thread(2, null, "Whole **file** @<ID-1>"), thread(4, 12, "Done", true)], "all");
  const view = render(<PrDiffFileList {...props} threads={threads} mentionNames={new Map([["id-1", "Sam"]])} />);
  const rows = () => [...document.querySelectorAll<HTMLElement>("[data-diff-thread]")];
  expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual(
    ["Riley Reviewer: Whole file @Sam", "Riley Reviewer: Second", "Riley Reviewer: Done (resolved)"]);
  expect(screen.queryByTitle("2 active comments")).toBeNull();
  fireEvent.click(rows()[1]);
  expect(props.onOpenThread).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));
  fireEvent.click(screen.getByRole("button", { name: "Comments on /src/b" }));
  const key = props.onToggleFolder.mock.lastCall![0];
  view.rerender(<PrDiffFileList {...props} threads={threads} collapsedFolders={new Set([key])} />);
  expect(rows()).toEqual([]);
  expect(screen.getByTitle("2 active comments")).toBeTruthy();
});

it("still counts the unresolved comments while only resolved ones are listed", () => {
  render(<PrDiffFileList {...props} threads={threadsByFile([thread(1, 1, "Open"), thread(2, 2, "Done", true)], "resolved")} />);
  expect(document.querySelectorAll("[data-diff-thread]")).toHaveLength(1);
  expect(screen.getByTitle("2 active comments")).toBeTruthy();
});

it("scrolls to the open file when it comes into the list, not when something else closes", () => {
  const scroll = vi.fn();
  HTMLElement.prototype.scrollIntoView = scroll;
  const at = (...closed: string[]) => <PrDiffFileList {...props} collapsedFolders={new Set(closed)} />;
  const view = render(at());
  scroll.mockClear();
  view.rerender(at("src/sub"));
  view.rerender(at("comments:/src/b"));
  view.rerender(at("src"));
  expect(scroll).not.toHaveBeenCalled();
  view.rerender(at());
  expect(scroll).toHaveBeenCalledTimes(1);
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

it("lists only the threads the comment filter shows, and none of the system", () => {
  const system = { ...thread(5, 1, "Policy"), comments: [{ ...thread(5, 1, "Policy").comments[0], isSystem: true }] };
  const all = [thread(1, 1, "Open"), thread(2, 2, "Done", true), system, { ...thread(6, 1, "Overview"), filePath: null }];
  const ids = (filter: CommentFilter) => [...threadsByFile(all, filter).values()].flat().map(({ id }) => id);
  expect([ids("all"), ids("active"), ids("resolved"), ids("hidden")]).toEqual([[1, 2], [1], [2], []]);
});

it("puts a comment on one line without its markup", () => {
  expect(commentLine("Two decimals\n\n```suggestion\n  x\n```")).toBe("Two decimals [suggestion]");
  expect(commentLine("> quoted\n- see [the docs](https://x.test) ![](a.png)")).toBe("quoted see the docs [image]");
  expect(commentLine("<div>Use <b>List<string></b></div> @<abc>")).toBe("Use List<string> @mention");
  expect(commentLine("rename __init__.py under src/**/*.ts, **not** `**kwargs`")).toBe("rename __init__.py under src/**/*.ts, not **kwargs");
  expect(commentLine(null)).toBe("(empty comment)");
});

it("opens every folder around a newly selected file and leaves the others closed", () => {
  const { result, rerender } = renderHook((path: string | null) => useCollapsedFolders(path), { initialProps: null as string | null });
  for (const key of ["src", "src/sub", "docs", "comments:/src/sub/c"]) act(() => result.current.toggleFolder(key));
  act(() => result.current.toggleFolder("other"));
  act(() => result.current.toggleFolder("other"));
  rerender("/root");
  expect(result.current.collapsedFolders.size).toBe(4);
  rerender(a.path);
  expect([...result.current.collapsedFolders]).toEqual(["src/sub", "docs", "comments:/src/sub/c"]);
  rerender(c.path);
  expect([...result.current.collapsedFolders]).toEqual(["docs", "comments:/src/sub/c"]);
});

it("prefers the nearest test when multiple modules use the same file name", () => {
  const nearby = make("/src/app/tests/cart.test.ts");
  const distant = make("/tests/cart.spec.ts");
  expect(testCounterpart([distant, nearby], "/src/app/cart.ts")).toBe(nearby);
  expect(languageForPath("/src/README")).toBeNull();
});
