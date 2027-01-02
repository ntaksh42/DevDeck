import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OPEN_HELP_EVENT } from "@/lib/helpEvents";
import { loadKeyHintsEnabled } from "@/lib/keyHints";
import { openReview } from "./reviewTestHarness";

afterEach(() => localStorage.clear());

const hints = () => document.querySelector("[data-key-hint-row]")!.textContent;

it("shows the keys of the box being typed in, and the usual ones again after it", async () => {
  const { press, review } = await openReview();
  expect(hints()).toContain("J K File");
  press("c");
  const box = await review.findByPlaceholderText("Write a comment…");
  await waitFor(() => expect(hints()).toContain("Ctrl+Enter Post now"));
  expect(hints()).toContain("Ctrl+Shift+Enter Add to review");
  expect(hints()).toContain("Esc Close, keep the draft");
  expect(hints()).not.toContain("J K File");
  fireEvent.keyDown(box, { key: "Escape" });
  await waitFor(() => expect(hints()).toContain("J K File"));

  act(() => review.getByLabelText("Filter files by path").focus());
  expect(hints()).toContain("↑ ↓ Pick a file");
  // The letters do nothing on a checkbox either, but it is not a place to stay in.
  act(() => review.getAllByRole("checkbox")[0].focus());
  expect(hints()).toContain("J K File");
});

it("hides only the hints from the View menu, and remembers it", async () => {
  const { review } = await openReview();
  fireEvent.click(review.getByRole("button", { name: /^View/ }));
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Key hints/ }));
  expect(hints()).toBe("");
  expect(review.getByText("All keys")).toBeTruthy();
  expect(review.getByText(/active comment/)).toBeTruthy();
  expect(loadKeyHintsEnabled()).toBe(false);
});

it("shows and hides the hints with ?, and opens the keys with F1", async () => {
  const { press } = await openReview();
  const requested = vi.fn();
  window.addEventListener(OPEN_HELP_EVENT, requested);
  press("?");
  expect(hints()).toBe("");
  press("?");
  expect(hints()).toContain("J K File");
  press("F1");
  expect((requested.mock.calls[0][0] as CustomEvent).detail).toEqual({ section: "file-review" });
  window.removeEventListener(OPEN_HELP_EVENT, requested);
});
