import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getSnapshot } from "@/lib/toast";
import type { PrReviewer, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { PrDiffVotes } from "./PrDiffVotes";
import { openReview } from "./reviewTestHarness";

const api = vi.hoisted(() => ({ add: vi.fn(), remove: vi.fn(), require: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  addPullRequestReviewer: api.add,
  removePullRequestReviewer: api.remove,
  setPullRequestReviewerRequired: api.require,
  searchPullRequestMentions: async () => [{ id: "ken", displayName: "Ken Sato", uniqueName: "ken@contoso.example" }],
}));
afterEach(() => vi.clearAllMocks());

async function openVotes() {
  const opened = await openReview();
  await opened.review.findByRole("button", { name: /^Votes:/ });
  opened.press("y");
  return { ...opened, list: await screen.findByRole("dialog", { name: "Reviewer votes" }) };
}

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

it("adds a reviewer from the list with +, and typing there stays in the box", async () => {
  api.add.mockResolvedValue({});
  const { list } = await openVotes();
  fireEvent.keyDown(list, { key: "+" });
  const box = await screen.findByLabelText("Search people to add as a reviewer");
  expect(document.activeElement).toBe(box);
  fireEvent.keyDown(box, { key: "y" });
  fireEvent.keyDown(box, { key: "Delete" });
  expect(api.remove).not.toHaveBeenCalled();
  fireEvent.change(box, { target: { value: "ken" } });
  await screen.findByText("Ken Sato");
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(api.add.mock.calls[0]?.[0]).toMatchObject({ reviewerId: "ken", isRequired: false }));
  await waitFor(() => expect(document.activeElement).toBe(list));
});

it("changes and removes the reviewer chosen with the arrows, asking before the removal", async () => {
  api.require.mockResolvedValue({});
  api.remove.mockRejectedValue(new Error("not allowed"));
  const { list, dialog } = await openVotes();
  fireEvent.keyDown(list, { key: "ArrowDown" });
  fireEvent.keyDown(list, { key: "q" });
  await waitFor(() => expect(api.require.mock.calls[0]?.[0]).toMatchObject({ reviewerId: "riley-reviewer", isRequired: true }));
  await waitFor(() => expect(within(list).getByLabelText("Remove reviewer Riley Reviewer")).toHaveProperty("disabled", false));
  fireEvent.keyDown(list, { key: "Delete" });
  const confirm = await screen.findByRole("alertdialog", { name: "Remove reviewer" });
  expect(api.remove).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByText("Remove"));
  await waitFor(() => expect(api.remove.mock.calls[0]?.[0]).toMatchObject({ reviewerId: "riley-reviewer" }));
  expect((await within(list).findByRole("alert")).textContent).toContain("not allowed");
  expect(getSnapshot().some((toast) => /not allowed/.test(toast.message))).toBe(false);
  expect(dialog.isConnected).toBe(true);
});

it("keeps the focus in the list after a button there, and reports a failure once the list is closed", async () => {
  let fail: (error: Error) => void = () => {};
  api.require.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
  const { list } = await openVotes();
  const button = within(list).getByRole("button", { name: /Riley Reviewer/, description: /\(Q\)/ });
  button.focus();
  fireEvent.click(button);
  expect(document.activeElement).toBe(list);
  await waitFor(() => expect(api.require).toHaveBeenCalled());
  fireEvent.keyDown(list, { key: "Escape" });
  fail(new Error("read-only"));
  await waitFor(() => expect(getSnapshot().some((toast) => /read-only/.test(toast.message))).toBe(true));
});

it("stays on the same person when a change reorders the list", async () => {
  api.require.mockResolvedValue({});
  const pr = { organizationId: "contoso", repositoryId: "r", pullRequestId: 1 } as ReviewPullRequestSummary;
  const person = (id: string, isRequired: boolean) => ({ id, displayName: id, isRequired, vote: 0, voteLabel: "No vote", isMe: false }) as PrReviewer;
  const client = new QueryClient();
  const votes = (reviewers: PrReviewer[]) => (
    <QueryClientProvider client={client}>
      <PrDiffVotes pr={pr} reviewers={reviewers} open onOpenChange={() => {}} onReturnFocus={() => {}} />
    </QueryClientProvider>
  );
  const { rerender } = render(votes([person("Ann", true), person("Bob", true)]));
  const list = screen.getByRole("dialog", { name: "Reviewer votes" });
  fireEvent.keyDown(list, { key: "q" });
  await waitFor(() => expect(api.require).toHaveBeenCalledTimes(1));
  rerender(votes([person("Ann", false), person("Bob", true)]));
  await waitFor(() => expect(within(list).getByLabelText("Remove reviewer Ann")).toHaveProperty("disabled", false));
  fireEvent.keyDown(list, { key: "q" });
  await waitFor(() => expect(api.require).toHaveBeenCalledTimes(2));
  expect(api.require.mock.calls.map(([input]) => input.reviewerId)).toEqual(["Ann", "Ann"]);
});
