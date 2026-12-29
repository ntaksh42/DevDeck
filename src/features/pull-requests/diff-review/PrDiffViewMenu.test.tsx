import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { activeViewOptionCount, PrDiffViewMenu } from "./PrDiffViewMenu";
import type { ReviewPrefs } from "./reviewPrefs";

const DEFAULT_PREFS: ReviewPrefs = {
  fileListWidth: 288,
  fileListHidden: false,
  fullFile: true,
  ignoreWhitespace: false,
  wrapLines: false,
  split: true,
  splitRatio: 0.5,
  comments: "all",
  allFiles: false,
  foldComments: false,
  renderedMarkdown: false,
  zoom: 1,
  codeFontSize: 12,
  keyHints: true,
  codeLineHeight: 1.33,
};

describe("PrDiffViewMenu", () => {
  it("counts only settings that differ from defaults", () => {
    expect(activeViewOptionCount(DEFAULT_PREFS)).toBe(0);
    expect(activeViewOptionCount({ ...DEFAULT_PREFS, fullFile: false, ignoreWhitespace: "all" })).toBe(2);
    expect(activeViewOptionCount({ ...DEFAULT_PREFS, allFiles: true, fullFile: false })).toBe(1);
    expect(activeViewOptionCount({ ...DEFAULT_PREFS, wrapLines: true })).toBe(1);
    expect(activeViewOptionCount({ ...DEFAULT_PREFS, foldComments: true })).toBe(1);
    expect(activeViewOptionCount({ ...DEFAULT_PREFS, zoom: 1.2 })).toBe(1);
    expect(activeViewOptionCount({ ...DEFAULT_PREFS, codeFontSize: 15, codeLineHeight: 1.6 })).toBe(2);
  });

  it("opens focused on the first item, contains arrow keys, and restores focus on Escape", () => {
    const setPref = vi.fn();
    const parentKeyDown = vi.fn();
    render(
      <div onKeyDown={parentKeyDown}>
        <PrDiffViewMenu prefs={{ ...DEFAULT_PREFS, split: false }} setPref={setPref} />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: /^View/ });
    fireEvent.click(trigger);

    const menu = screen.getByRole("menu", { name: "View options" });
    const allFiles = screen.getByRole("menuitemcheckbox", { name: /All files/ });
    const fullFile = screen.getByRole("menuitemcheckbox", { name: /Full file/ });
    const ignoreAll = screen.getByRole("menuitemradio", { name: "Ignore everywhere" });
    const zoomIn = screen.getByRole("menuitem", { name: "Zoom in diff" });
    const incLineHeight = screen.getByRole("menuitem", { name: "Increase line height" });

    expect(document.activeElement).toBe(allFiles);

    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(fullFile);
    expect(parentKeyDown).not.toHaveBeenCalled();

    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(incLineHeight);

    fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(allFiles);

    fireEvent.click(fullFile);
    expect(setPref).toHaveBeenCalledWith("fullFile", false);

    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Fold comments/ }));
    expect(setPref).toHaveBeenCalledWith("foldComments", true);

    fireEvent.click(ignoreAll);
    expect(setPref).toHaveBeenCalledWith("ignoreWhitespace", "all");

    fireEvent.click(zoomIn);
    expect(setPref).toHaveBeenCalledWith("zoom", 1.1);

    fireEvent.click(screen.getByRole("menuitem", { name: "Zoom out diff" }));
    expect(setPref).toHaveBeenCalledWith("zoom", 0.9);

    fireEvent.click(screen.getByRole("menuitem", { name: "Reset diff zoom" }));
    expect(setPref).toHaveBeenCalledWith("zoom", 1);

    fireEvent.click(screen.getByRole("menuitem", { name: "Increase code size" }));
    expect(setPref).toHaveBeenCalledWith("codeFontSize", 13);

    fireEvent.click(screen.getByRole("menuitem", { name: "Decrease code size" }));
    expect(setPref).toHaveBeenCalledWith("codeFontSize", 11);

    fireEvent.click(screen.getByRole("menuitem", { name: "Reset code size" }));
    expect(setPref).toHaveBeenCalledWith("codeFontSize", 12);

    fireEvent.click(incLineHeight);
    expect(setPref).toHaveBeenCalledWith("codeLineHeight", 1.45);

    fireEvent.click(screen.getByRole("menuitem", { name: "Decrease line height" }));
    expect(setPref).toHaveBeenCalledWith("codeLineHeight", 1.2);

    fireEvent.click(screen.getByRole("menuitem", { name: "Reset line height" }));
    expect(setPref).toHaveBeenCalledWith("codeLineHeight", 1.33);

    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "View options" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it("disables Full file in All files mode and keeps Wrap lines in Split mode", () => {
    render(<PrDiffViewMenu prefs={{ ...DEFAULT_PREFS, allFiles: true, split: true }} setPref={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    expect(screen.getByRole("menuitemcheckbox", { name: /Full file/ })).toHaveProperty("disabled", true);
    expect(screen.getByRole("menuitemcheckbox", { name: /Wrap lines/ })).toHaveProperty("disabled", false);
  });
});
