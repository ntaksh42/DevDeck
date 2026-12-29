import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PrDiffFileHeader } from "./PrDiffFileHeader";
import { PrDiffToolbar, TailTruncate } from "./PrDiffToolbar";
import { loadReviewPrefs } from "./reviewPrefs";

const external = vi.hoisted(() => vi.fn());
vi.mock("@/lib/openExternal", () => ({ openExternalUrl: external }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("preserves file actions at narrow widths and keeps the line position visible", () => {
  let resize = () => {};
  let width = 1500;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  const file = { path: "/new.md", originalPath: "/old.md", changeType: "rename", contentId: null, changeTrackingId: null };
  const props = {
    file, stats: { added: 2, removed: 3 }, viewed: false, nextAction: null, onToggleViewed: vi.fn(),
    fileUrl: "https://example.org", link: { message: "Copied", copy: vi.fn() }, listHidden: false,
    onToggleList: vi.fn(), changePosition: { current: 1, total: 2, lineNumber: 8 },
    onCommentFile: vi.fn(), onCommentSelection: vi.fn(), onOpenSearch: vi.fn(), onOpenGlobalSearch: vi.fn(),
    counterpart: file, onOpenCounterpart: vi.fn(), rendered: false, onToggleRendered: vi.fn(), onMenuClosed: vi.fn(),
  };
  const view = render(<PrDiffFileHeader {...props} />);
  expect(screen.getByTitle("/old.md")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Copy link"), { shiftKey: true });
  expect(props.link.copy).toHaveBeenCalledWith(true);
  fireEvent.click(screen.getByLabelText("Open in Azure DevOps"));
  expect(external).toHaveBeenCalledWith(props.fileUrl);
  fireEvent.click(screen.getByLabelText(/Rendered/));
  expect(props.onToggleRendered).toHaveBeenCalledOnce();
  view.rerender(<PrDiffFileHeader {...props} changePosition={{ current: 2, total: 2 }} />);
  expect(view.container.querySelector("[data-change-label]")?.getAttribute("data-change-label")).toBe("2 / 2");
  width = 650;
  act(() => resize());
  for (const name of ["Copy link", "Open in Azure DevOps", "Find in file", "Search in PR", "Comment file", "Switch between code and test"]) {
    fireEvent.click(screen.getByLabelText("More file actions"));
    fireEvent.click(screen.getByText(name));
  }
  expect(props.link.copy).toHaveBeenLastCalledWith(false);
  expect(external).toHaveBeenCalledTimes(2);
  expect(props.onOpenCounterpart).toHaveBeenCalledOnce();
  view.rerender(<PrDiffFileHeader {...props} titleBelow listHidden fileUrl={null} changePosition={null}
    stats={null} counterpart={null} onOpenSearch={undefined} onOpenGlobalSearch={undefined}
    onCommentFile={undefined} onCommentSelection={undefined} rendered={null} />);
  expect(screen.queryByLabelText("More file actions")).toBeNull();
  expect(screen.getByLabelText("Show file list")).toBeTruthy();
  view.rerender(<PrDiffFileHeader {...props} file={{ ...file, originalPath: null }} nextAction={{ files: [file], isViewed: () => false, canFinish: false, onNext: vi.fn() }} />);
  expect(view.container.querySelector("[data-change-label]")?.getAttribute("data-change-label")).toBe("1 / 2 · L8");
});

it("toggles layout and closed threads even with zero files", () => {
  const setPref = vi.fn();
  const prefs = loadReviewPrefs();
  const toolbar = (count: number) => <PrDiffToolbar prefs={{ ...prefs, comments: count === 1 ? "active" : "all" }}
    since={{ available: count > 0, count, pressed: false, toggle: vi.fn() }} setPref={setPref}
    closedCount={count} viewedCount={0} fileCount={count} actionError={count ? null : "Unavailable"} />;
  const view = render(toolbar(0));
  expect(screen.getByText("Unavailable")).toBeTruthy();
  fireEvent.click(screen.getByText("Split"));
  fireEvent.click(screen.getByText("Unified"));
  expect(setPref.mock.calls).toEqual([["split", true], ["split", false]]);
  // The closed comments are counted in the View menu, where they are shown and hidden.
  view.rerender(toolbar(2));
  fireEvent.click(screen.getByText("View"));
  expect(screen.getByText("Comments · 2 closed")).toBeTruthy();
  view.rerender(<TailTruncate text="/file" />);
  expect(screen.getByTitle("/file")).toBeTruthy();
});
