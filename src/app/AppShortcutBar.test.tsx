import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AppShortcutBar } from "./AppShortcutBar";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const hints = () => document.querySelector("[data-app-key-hints]")?.textContent;

it("follows the focus between the list, the preview and text boxes", async () => {
  render(
    <>
      <input aria-label="filter" />
      <div data-review-preview><button type="button">in preview</button></div>
      <AppShortcutBar activeView="myReviews" />
    </>,
  );
  expect(hints()).toContain("J K Move");
  act(() => screen.getByText("in preview").focus());
  await waitFor(() => expect(hints()).toContain("Back to list"));
  act(() => screen.getByLabelText("filter").focus());
  await waitFor(() => expect(hints()).toContain("To the list"));
  expect(hints()).not.toContain("J K Move");
});

it("keeps the view's hints while a dialog is over it", async () => {
  render(
    <>
      <div role="dialog" aria-modal="true"><input aria-label="palette" /></div>
      <AppShortcutBar activeView="inbox" />
    </>,
  );
  act(() => screen.getByLabelText("palette").focus());
  await waitFor(() => expect(hints()).toContain("J K Move"));
  expect(hints()).not.toContain("To the list");
});

it("folds away when hidden", () => {
  render(<AppShortcutBar activeView="inbox" />);
  fireEvent.click(screen.getByRole("button", { name: /Hide/ }));
  expect(screen.queryByRole("contentinfo")).toBeNull();
});
