import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TitleEditor } from "./PreviewEditorsBase";

afterEach(cleanup);

function openEditor() {
  const onSubmit = vi.fn(async () => true);
  render(<TitleEditor current="Original title" onSubmit={onSubmit} pending={false} />);
  const trigger = screen.getByRole("button", { name: "Edit title" });
  trigger.focus();
  fireEvent.click(trigger);
  const input = screen.getByRole("textbox", { name: "Edit title" });
  return { input, onSubmit };
}

it("focuses the title field when editing starts", () => {
  const { input } = openEditor();
  expect(document.activeElement).toBe(input);
});

it.each(["Enter", "Escape"])("returns to the title button after pressing %s", (key) => {
  const { input, onSubmit } = openEditor();
  input.focus();
  fireEvent.change(input, { target: { value: "Updated title" } });
  fireEvent.keyDown(input, { key });

  expect(onSubmit.mock.calls).toEqual(key === "Enter" ? [["Updated title"]] : []);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit title" }));
});
