import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReviewToolsMenu } from "./ReviewToolsMenu";
import { PrDiffViewMenu } from "./PrDiffViewMenu";
import { loadReviewPrefs } from "./reviewPrefs";

afterEach(() => { vi.useRealTimers(); });

const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
const tools = [
  { label: "History", group: "Line", keys: "H", run: vi.fn(), disabled: true },
  { label: "Bookmark", group: "Line", keys: "B", run: vi.fn(), count: 3 },
  { label: "Comments", group: "Review", keys: "M", run: vi.fn() },
];

it("skips disabled commands, wraps and returns control after dismissal", () => {
  const onClosed = vi.fn();
  render(<ReviewToolsMenu tools={tools} onClosed={onClosed} />);
  const trigger = screen.getByRole("button", { name: "Tools" });
  expect(fireEvent.keyDown(trigger, { key: "x" })).toBe(true);
  fireEvent.click(trigger);
  const [, bookmark, comments] = screen.getAllByRole("menuitem");
  expect(document.activeElement).toBe(bookmark);
  for (const key of ["ArrowUp", "Home", "End", "ArrowDown"]) {
    expect(press(key)).toBe(false);
    expect(document.activeElement).toBe(["ArrowUp", "End"].includes(key) ? comments : bookmark);
  }
  fireEvent.pointerDown(bookmark);
  expect(press("Enter")).toBe(true);
  press("Tab");
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(trigger);
  press("Escape");
  expect(onClosed).toHaveBeenCalledTimes(2);
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("menu")).toBeNull();
});

it("returns focus after running an action unless a new control has focus", () => {
  vi.useFakeTimers();
  const onClosed = vi.fn();
  const run = vi.fn();
  render(<><input /><ReviewToolsMenu more tools={[{ label: "Copy", keys: "L", run }]} onClosed={onClosed} /></>);
  for (const focus of [false, true]) {
    fireEvent.click(screen.getByLabelText("More file actions"));
    fireEvent.click(screen.getByRole("menuitem"));
    if (focus) screen.getByRole("textbox").focus();
    act(() => { vi.runAllTimers(); });
    expect(onClosed).toHaveBeenCalledOnce();
  }
  expect(run).toHaveBeenCalledTimes(2);
});

it("keeps keyboard focus on the trigger when there are no enabled tools", () => {
  const onClosed = vi.fn();
  render(<ReviewToolsMenu tools={[tools[0]]} onClosed={onClosed} />);
  const trigger = screen.getByRole("button");
  trigger.focus();
  fireEvent.click(trigger);
  press("ArrowDown");
  expect(document.activeElement).toBe(trigger);
  press("Escape");
  expect(onClosed).toHaveBeenCalledOnce();
});

it("navigates display choices and restores trigger focus on Escape and Tab", () => {
  const prefs = loadReviewPrefs();
  const setPref = vi.fn();
  const { rerender } = render(<PrDiffViewMenu prefs={prefs} setPref={setPref} />);
  const trigger = screen.getByRole("button");
  trigger.focus();
  expect(press("Tab")).toBe(true);
  press("ArrowDown");
  const all = screen.getByText("All files").closest("button");
  expect(document.activeElement).toBe(all);
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Increase line height");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Reset line height");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Decrease line height");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Increase code size");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Reset code size");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Decrease code size");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Zoom in diff");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Reset diff zoom");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Zoom out diff");
  press("ArrowUp");
  expect(document.activeElement?.textContent).toBe("Ignore everywhere");
  press("Home");
  press("ArrowDown");
  expect(document.activeElement?.textContent).toContain("Full file");
  press("ArrowDown");
  expect(document.activeElement?.textContent).toContain("Wrap lines");
  press("ArrowDown");
  expect(document.activeElement?.textContent).toContain("Fold comments");
  press("End");
  expect(press("Enter")).toBe(true);
  press("Escape");
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(trigger);
  fireEvent.pointerDown(screen.getByRole("menu"));
  for (const label of ["All files", "Full file", "Fold comments", "Active comments", "Ignore everywhere"]) {
    fireEvent.click(screen.getByText(label));
  }
  expect(setPref.mock.calls).toEqual([
    ["allFiles", true], ["fullFile", false], ["foldComments", true], ["comments", "active"], ["ignoreWhitespace", "all"],
  ]);
  rerender(<PrDiffViewMenu prefs={{ ...prefs, split: false, wrapLines: true, foldComments: true,
    fullFile: false, ignoreWhitespace: true }} setPref={setPref} />);
  expect(trigger.title).toContain("Changes only, Wrap lines, Comments folded, Trim EOL whitespace");
  fireEvent.click(screen.getByText("Wrap lines"));
  expect(setPref).toHaveBeenLastCalledWith("wrapLines", false);
  rerender(<PrDiffViewMenu prefs={{ ...prefs, fullFile: false, allFiles: true, ignoreWhitespace: "all" }} setPref={setPref} />);
  expect(trigger.title).toContain("All files, Ignore whitespace");
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("menu")).toBeNull();
});
