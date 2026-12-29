import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { getSnapshot } from "@/lib/toast";
import { UnsentCommentsBadge } from "../UnsentCommentsBadge";
import { reviewTriageKey } from "../myReviewsHelpers";
import { neighbourPr, openLinkedDiff, openPrDiffReview } from "./openPrDiffReview";
import { PrDiffReviewHost } from "./PrDiffReviewHost";
import "./reviewTestHarness";

const [first, second, voted] = demoReviewPullRequests();
const queue = [first, voted, second];

async function shown(id: number) {
  const dialog = await screen.findByRole("dialog", { name: `Review files of pull request ${id}` });
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  return dialog;
}

function open(list: typeof queue | undefined = queue, pr = first) {
  const onSelectPr = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><PrDiffReviewHost /></QueryClientProvider>);
  act(() => openPrDiffReview(pr, undefined, { queue: list, onSelectPr }));
  return onSelectPr;
}

it("finds the pull request on either side and stops at the ends", () => {
  expect(neighbourPr(first, queue, 1)).toBe(voted);
  expect(neighbourPr(second, queue, -1)).toBe(voted);
  expect(neighbourPr(second, queue, 1)).toBeNull();
  expect(neighbourPr(first, [second], 1)).toBeNull();
});

it("steps through the list with Alt+J / Alt+K, voted ones included, and tells the list", async () => {
  const onSelectPr = open();
  fireEvent.keyDown(await shown(first.pullRequestId), { key: "j", altKey: true });
  const dialog = await shown(voted.pullRequestId);
  expect(onSelectPr).toHaveBeenLastCalledWith(voted);
  // Held down, it does not run through the list.
  fireEvent.keyDown(dialog, { key: "j", altKey: true, repeat: true });
  fireEvent.keyDown(dialog, { key: "k", altKey: true });
  fireEvent.keyDown(await shown(first.pullRequestId), { key: "k", altKey: true });
  expect(getSnapshot().slice(-1)[0]?.message).toMatch(/first pull request/);
});

it("does not leave the pull request from a text box or an open dialog", async () => {
  open();
  const dialog = await shown(first.pullRequestId);
  fireEvent.keyDown(screen.getByRole("searchbox", { name: /Filter/ }), { key: "j", altKey: true });
  fireEvent.keyDown(dialog, { key: "s", altKey: true });
  fireEvent.keyDown(await screen.findByRole("dialog", { name: "Submit review" }), { key: "j", altKey: true });
  await shown(first.pullRequestId);
});

it("comes back to the file that was open", async () => {
  open();
  const current = () => document.querySelector('[aria-label="Changed files"] [aria-current="true"]')?.textContent;
  let dialog = await shown(first.pullRequestId);
  const before = current();
  fireEvent.keyDown(dialog, { key: "j" });
  await waitFor(() => expect(current()).not.toBe(before));
  const left = current();
  fireEvent.keyDown(dialog, { key: "j", altKey: true });
  dialog = await shown(voted.pullRequestId);
  fireEvent.keyDown(dialog, { key: "k", altKey: true });
  await shown(first.pullRequestId);
  await waitFor(() => expect(current()).toBe(left));
});

it("says when the last pull request of the list has a vote, and only then", async () => {
  open([first, voted]);
  const dialog = await shown(first.pullRequestId);
  fireEvent.keyDown(dialog, { key: "s", altKey: true });
  const submit = await screen.findByRole("dialog", { name: "Submit review" });
  fireEvent.keyDown(submit, { key: "a" });
  fireEvent.keyDown(submit, { key: "Enter" });
  await screen.findByRole("dialog", { name: "All reviewed" });
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Back to list"));
  fireEvent.click(screen.getByText("Back to list"));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("stays in the files on Shift+Enter", async () => {
  open([first, voted]);
  fireEvent.keyDown(await shown(first.pullRequestId), { key: "s", altKey: true });
  const submit = await screen.findByRole("dialog", { name: "Submit review" });
  fireEvent.keyDown(submit, { key: "a" });
  fireEvent.keyDown(submit, { key: "Enter", shiftKey: true });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Submit review" })).toBeNull());
  expect(screen.queryByRole("dialog", { name: "All reviewed" })).toBeNull();
});

it("counts the unsent comments of a pull request as they change", () => {
  render(<UnsentCommentsBadge pr={first} />);
  expect(screen.queryByText(/unsent/)).toBeNull();
  act(() => {
    localStorage.setItem(`prDiffNotes:${reviewTriageKey(first)}`, JSON.stringify({ pending: [{ id: "1" }, { id: "2" }], later: [] }));
    window.dispatchEvent(new Event("storage"));
  });
  expect(screen.getByText("2 unsent")).toBeTruthy();
});

it("opens a link at the start, and keeps the place for the list", async () => {
  open();
  const current = () => document.querySelector('[aria-label="Changed files"] [aria-current="true"]')?.textContent;
  let dialog = await shown(first.pullRequestId);
  const before = current();
  fireEvent.keyDown(dialog, { key: "j" });
  await waitFor(() => expect(current()).not.toBe(before));
  const left = current();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  act(() => openLinkedDiff(first));
  await shown(first.pullRequestId);
  expect(current()).toBe(before);
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  act(() => openPrDiffReview(first, undefined, { queue }));
  dialog = await shown(first.pullRequestId);
  await waitFor(() => expect(current()).toBe(left));
});
