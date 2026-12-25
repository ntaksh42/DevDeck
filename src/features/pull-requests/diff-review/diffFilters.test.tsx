import { useRef, useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CommentFilterSelect, PrDiffFilterBar } from "./PrDiffFilterBar";
import { diffRangeKey, PrDiffRangeSelect, sinceToggle, type DiffRange } from "./PrDiffRangeSelect";
import { EMPTY_FILE_FILTER, isFileFilterActive, quickOpenMatches } from "./fileFilter";

function setup() {
  const onSubmit = vi.fn();
  const onLeave = vi.fn();
  const onMove = vi.fn();
  function Bar() {
    const [filter, setFilter] = useState(EMPTY_FILE_FILTER);
    const active = isFileFilterActive(filter);
    return <PrDiffFilterBar {...{ filter, onSubmit, onLeave, onMove }} onChange={setFilter}
      inputRef={useRef(null)} total={active ? 2 : 1} shown={1} />;
  }
  render(<Bar />);
  const trigger = screen.getByRole("button", { name: /^Filters/ });
  const dialog = screen.getByLabelText("File filters") as HTMLDialogElement;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event("close")); };
  return { trigger, dialog, onSubmit, onLeave, onMove, input: screen.getByRole("searchbox") as HTMLInputElement };
}

it("clears the path before leaving, submits by keyboard and ignores IME confirmation", () => {
  const { input, onSubmit, onLeave, onMove } = setup();
  expect(screen.getByText("1 file")).toBeTruthy();
  const key = (key: string) => fireEvent.keyDown(input, { key });
  fireEvent.change(input, { target: { value: "foo" } });
  expect(screen.getByText("1 / 2 files")).toBeTruthy();
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(onSubmit).not.toHaveBeenCalled();
  expect(key("Tab")).toBe(true);
  key("Enter");
  key("ArrowDown");
  key("ArrowUp");
  expect(onMove.mock.calls).toEqual([[1], [-1]]);
  expect(onSubmit).toHaveBeenCalledOnce();
  key("Escape");
  expect(input.value).toBe("");
  expect(onLeave).not.toHaveBeenCalled();
  key("Escape");
  expect(onLeave).toHaveBeenCalledOnce();
  fireEvent.change(input, { target: { value: "foo" } });
  fireEvent.click(screen.getByLabelText("Clear file filter"));
  expect(input.value).toBe("");
});

it("cycles status and type controls, resets filters and restores focus", () => {
  const { trigger, dialog } = setup();
  const controls = within(dialog);
  const key = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  fireEvent.click(trigger);
  expect(document.activeElement).toBe(controls.getByText("All"));
  key("ArrowUp");
  expect(document.activeElement).toBe(controls.getByText("Done"));
  key("ArrowRight");
  key("ArrowDown");
  expect(document.activeElement).toBe(controls.getByText("Unviewed"));
  expect(key("Enter")).toBe(true);
  fireEvent.click(document.activeElement!);
  const added = controls.getByLabelText("Added");
  added.focus();
  key("Enter");
  expect(trigger.textContent).toContain("(1)");
  fireEvent.click(controls.getByLabelText("With comments"));
  expect(trigger.textContent).toContain("(2)");
  fireEvent.click(added);
  expect(trigger.textContent).toContain("(1)");
  key("Escape");
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Unviewed" }));
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(trigger);
  fireEvent.click(controls.getByText("Reset"));
  expect(trigger.textContent).not.toContain("(");
  fireEvent.click(controls.getByText("Done"));
  expect(dialog.open).toBe(false);
  fireEvent.click(trigger);
  fireEvent.click(dialog);
  expect(dialog.open).toBe(false);
});

it("changes the comment filter independently of the file type", () => {
  const onChange = vi.fn();
  render(<CommentFilterSelect value="all" onChange={onChange} />);
  fireEvent.change(screen.getByLabelText("Comment filter"), { target: { value: "hidden" } });
  expect(onChange).toHaveBeenCalledWith("hidden");
});

const commits = ["new", "old"].map(commitId => ({
  commitId, shortCommitId: commitId, comment: commitId, authorName: null, authorDate: null, webUrl: null,
}));
const iterations = [1, 2].map(id => ({
  id, description: id === 1 ? "first" : null, author: null, createdDate: null, baseCommitId: null, targetCommitId: null,
}));

it("compares older updates, walks commits in chronological order and returns to all changes", () => {
  function Compare() {
    const [range, setRange] = useState<DiffRange>({ kind: "all" });
    return <><PrDiffRangeSelect {...{ range, commits, iterations }} previousCommit="base" onChange={setRange} />
      <output>{diffRangeKey(range)}</output></>;
  }
  render(<Compare />);
  const choose = (value: string) => fireEvent.change(screen.getByLabelText("Compare changes"), { target: { value } });
  choose("iter:2");
  fireEvent.change(screen.getByLabelText("Compare against"), { target: { value: "1" } });
  expect(screen.getByText("iter:2:1")).toBeTruthy();
  choose("commit:old");
  expect(screen.getByText("commit:old")).toBeTruthy();
  const prev = screen.getByLabelText("Previous commit") as HTMLButtonElement;
  expect(prev.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText("Next commit"));
  expect(screen.getByText("2 / 2")).toBeTruthy();
  fireEvent.click(prev);
  expect(screen.getByText("1 / 2")).toBeTruthy();
  choose("since");
  expect(screen.getByText("since:base")).toBeTruthy();
  choose("all");
  expect(screen.getByText("all")).toBeTruthy();
  choose("");
  expect(screen.getByText("all")).toBeTruthy();
});

it("offers only meaningful range choices", () => {
  const onChange = vi.fn();
  const range = { kind: "all" as const };
  const props = { range, onChange, iterations: [], commits: [] };
  const { container, rerender } = render(<PrDiffRangeSelect {...props} />);
  expect(container.firstChild).toBeNull();
  rerender(<PrDiffRangeSelect {...props} previousCommit="base" />);
  expect(screen.getAllByRole("option")).toHaveLength(2);
  rerender(<PrDiffRangeSelect {...props} commits={commits} />);
  expect(screen.getAllByRole("option")).toHaveLength(3);
  sinceToggle(range, null, 0, onChange).toggle();
  sinceToggle(range, "base", 2, onChange).toggle();
  sinceToggle({ kind: "since", commitId: "base" }, "base", 2, onChange).toggle();
  expect(onChange.mock.calls.flat()).toEqual([range, { kind: "since", commitId: "base" }, range]);
  expect(sinceToggle({ kind: "commit", commitId: "old" }, "base", 2, onChange).available).toBe(false);
});

it("ranks direct name matches above consecutive path fragments and preserves order without a query", () => {
  const files = ["/src/a.ts", "/app/sra.ts", "/src/z.ts"].map(path => ({ path, originalPath: null, changeType: "edit" }));
  expect(quickOpenMatches(files, "  ", 2)).toEqual(files.slice(0, 2));
  expect(quickOpenMatches(files, "SRA")).toEqual([files[1], files[0]]);
});
