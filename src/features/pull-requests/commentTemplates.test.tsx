import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CommentTemplatesSettings } from "@/features/settings/CommentTemplatesSettings";
import { loadCommentTemplates } from "@/lib/commentTemplates";
import { CommentComposer } from "./CommentComposer";

beforeEach(() => {
  window.localStorage.clear();
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

function typeIn(value: string) {
  const box = screen.getByRole<HTMLTextAreaElement>("textbox");
  fireEvent.change(box, { target: { value } });
  return box;
}

it("replaces /name with the text picked with the arrows, and keeps what is around it", async () => {
  render(<CommentComposer placeholder="Reply…" onSubmit={async () => {}} />);
  const box = typeIn("Thanks.\n/");
  expect(screen.getAllByRole("button", { name: /^\// })).toHaveLength(3);
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(box.value).toBe(`Thanks.\n${loadCommentTemplates()[1].text}`);
  expect(screen.queryByRole("button", { name: /^\// })).toBeNull();
  await waitFor(() => expect(box.selectionStart).toBe(box.value.length));
});

it("closes only the list with Esc, and Ctrl+Enter still posts", async () => {
  const onCancel = vi.fn();
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<CommentComposer placeholder="Reply…" onSubmit={onSubmit} onCancel={onCancel} />);
  const box = typeIn("/te");
  fireEvent.keyDown(box, { key: "Escape" });
  expect(screen.queryByRole("button", { name: /^\/test/ })).toBeNull();
  expect(onCancel).not.toHaveBeenCalled();
  fireEvent.keyDown(typeIn("see /te"), { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith("see /te"));
});

it("follows the caret, so Enter elsewhere is a new line", () => {
  render(<CommentComposer placeholder="Reply…" onSubmit={async () => {}} />);
  const box = typeIn("hello /");
  fireEvent.change(box, { target: { value: "/\nworld", selectionStart: 1, selectionEnd: 1 } });
  const listed = () => screen.queryAllByRole("button", { name: /^\// }).length;
  box.setSelectionRange(1, 1);
  fireEvent.select(box);
  expect(listed()).toBe(3);
  expect(fireEvent.keyDown(box, { key: "Enter", shiftKey: true })).toBe(true);
  box.setSelectionRange(7, 7);
  fireEvent.select(box);
  expect(listed()).toBe(0);
  expect(fireEvent.keyDown(box, { key: "Enter" })).toBe(true);
  expect(box.value).toBe("/\nworld");
});

it("stays closed after Esc, and closes when the focus leaves", () => {
  render(<><CommentComposer placeholder="Reply…" onSubmit={async () => {}} /><button>Other</button></>);
  const listed = () => screen.queryAllByRole("button", { name: /^\// }).length;
  const box = typeIn("cd /");
  fireEvent.keyDown(box, { key: "Escape" });
  fireEvent.keyUp(box, { key: "Control" });
  fireEvent.select(box);
  expect(listed()).toBe(0);
  typeIn("cd ");
  typeIn("cd /");
  expect(listed()).toBe(3);
  act(() => box.focus());
  act(() => screen.getByText("Other").focus());
  expect(listed()).toBe(0);
});

it("leaves / alone where templates are off", () => {
  render(<CommentComposer placeholder="Ask…" templates={false} onSubmit={async () => {}} />);
  typeIn("/te");
  expect(screen.queryByRole("button", { name: /^\// })).toBeNull();
});

it("adds, edits and deletes templates in Settings", () => {
  render(<CommentTemplatesSettings />);
  fireEvent.click(screen.getByText("Add template"));
  const names = screen.getAllByLabelText("Template name");
  expect(document.activeElement).toBe(names[3]);
  fireEvent.change(names[3], { target: { value: "/my docs" } });
  fireEvent.change(screen.getByLabelText("Text of /my-docs"), { target: { value: "Please update the docs." } });
  fireEvent.click(screen.getByLabelText("Delete /test"));
  expect(document.activeElement).toBe(screen.getByText("Add template"));
  expect(loadCommentTemplates().map(({ name, text }) => [name, text]).pop()).toEqual(["my-docs", "Please update the docs."]);
  expect(loadCommentTemplates().map(({ name }) => name)).not.toContain("test");
});
