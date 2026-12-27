import { fireEvent, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { openReview } from "./reviewTestHarness";

it.each([["line", {}], ["file", { shiftKey: true }]])("closes the %s comment box when its file is folded in All files", async (_kind, modifiers) => {
  const path = "/src/app/dashboard.ts";
  const { dialog, press, review } = await openReview(path);
  press("a");
  const section = within(review.getByRole("region", { name: path }));
  fireEvent.mouseDown(dialog.querySelector(`[data-diff-section="${path}"] [data-diff-line]`)!);
  press("c", modifiers);
  fireEvent.change(section.getByPlaceholderText(/comment/i), { target: { value: "Not sent yet" } });

  fireEvent.click(section.getByLabelText("Fold " + path));
  fireEvent.click(section.getByLabelText("Show " + path));
  expect(section.queryByPlaceholderText(/comment/i)).toBeNull();
  press("c", modifiers);
  expect((section.getByPlaceholderText(/comment/i) as HTMLTextAreaElement).value).toBe("Not sent yet");
});

it("keeps the comment box when another file is folded", async () => {
  const path = "/src/app/dashboard.ts";
  const { dialog, press, review } = await openReview(path);
  press("a");
  press("c", { shiftKey: true });
  const other = [...dialog.querySelectorAll<HTMLElement>("[data-diff-section]")].find((item) => item.dataset.diffSection !== path)!;
  fireEvent.click(within(other).getByLabelText(/^(Fold|Show) /));
  expect(review.getByPlaceholderText(/comment on this file/i)).toBeTruthy();
});

it("keeps the selected lines when the file is folded without a comment box", async () => {
  const path = "/src/app/dashboard.ts";
  const { dialog, press, review } = await openReview(path);
  press("a");
  fireEvent.mouseDown(dialog.querySelector(`[data-diff-section="${path}"] [data-diff-line]`)!);
  press("ArrowDown", { shiftKey: true });
  const section = within(review.getByRole("region", { name: path }));
  const title = () => { press("c"); return section.getByText(/lines? \d+/i).textContent; };
  const before = title();
  press("Escape");
  fireEvent.mouseDown(dialog.querySelector(`[data-diff-section="${path}"] [data-diff-line]`)!);
  press("ArrowDown", { shiftKey: true });
  fireEvent.click(section.getByLabelText("Fold " + path));
  fireEvent.click(section.getByLabelText("Show " + path));
  expect(title()).toBe(before);
});

it("opens the folded file before a key acts on a comment in it", async () => {
  const path = "/src/app/dashboard.ts";
  const { press, review } = await openReview(path);
  press("a");
  press("N", { shiftKey: true });
  const section = within(review.getByRole("region", { name: path }));
  fireEvent.click(section.getByLabelText("Fold " + path));
  expect(section.getByLabelText("Show " + path)).toBeTruthy();
  press("R", { shiftKey: true });
  expect(section.getByLabelText("Fold " + path)).toBeTruthy();
});
