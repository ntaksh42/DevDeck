import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { openReview } from "./reviewTestHarness";

it("counts the votes in the header and lists the voters with Y", async () => {
  const { dialog, press, review } = await openReview();
  const trigger = await review.findByRole("button", { name: /^Votes: 1 approved/ });
  press("y");
  const list = await screen.findByRole("dialog", { name: "Reviewer votes" });
  expect(document.activeElement).toBe(list);
  expect(within(list).getByText("Riley Reviewer").closest("li")!.textContent).toContain("Approved");
  expect(within(list).getByText(/\(you\)/)).toBeTruthy();

  fireEvent.keyDown(list, { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Reviewer votes" })).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(dialog));

  press("y");
  fireEvent.keyDown(screen.getByRole("dialog", { name: "Reviewer votes" }), { key: "p", ctrlKey: true });
  expect(await screen.findByRole("combobox", { name: "File name" })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Reviewer votes" })).toBeNull());
  fireEvent.keyDown(screen.getByRole("combobox", { name: "File name" }), { key: "Escape" });

  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "Reviewer votes" })).toBeTruthy();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("dialog", { name: "Reviewer votes" })).toBeNull();
});
