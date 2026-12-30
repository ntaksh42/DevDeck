import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { openPrDiffReview } from "./openPrDiffReview";
import { PrDiffReviewHost } from "./PrDiffReviewHost";

import { layOutSections, openReview } from "./reviewTestHarness";
it("navigates files, marks a file viewed and returns focus after double Escape", async () => {
  const { dialog, press, trigger, review } = await openReview();
  const files = review.getByRole("list", { name: "Changed files" });
  const current = () => files.querySelector('[aria-current="true"]')?.textContent;
  expect(current()).toContain("config.ts");
  press("j");
  await waitFor(() => expect(current()).toContain("dashboard.ts"));
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  press("v");
  const viewed = review.getByRole("checkbox", { name: "Viewed: /src/app/dashboard.ts" });
  await waitFor(() => expect(viewed.getAttribute("aria-checked")).toBe("true"));
  press("k");
  expect(current()).toContain("config.ts");
  press("Escape");
  expect(review.getByText("Press Esc again to leave the review")).toBeTruthy();
  press("Escape");
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(dialog.isConnected).toBe(false);
});

it("filters paths and jumps to a different file from quick open", async () => {
  const { press, review, dialog } = await openReview("/src/app/dashboard.ts");
  const files = review.getByRole("list", { name: "Changed files" });
  const current = () => files.querySelector('[aria-current="true"]')?.textContent;
  expect(current()).toContain("dashboard.ts");
  press("/");
  const filter = review.getByRole("searchbox", { name: "Filter files by path" });
  fireEvent.change(filter, { target: { value: "conf" } });
  expect(files.textContent).not.toContain("dashboard.ts");
  fireEvent.keyDown(filter, { key: "Enter" });
  expect(current()).toContain("config.ts");
  press("/");
  fireEvent.keyDown(filter, { key: "Escape" });
  expect((filter as HTMLInputElement).value).toBe("");
  fireEvent.keyDown(filter, { key: "Escape" });
  press("p", { ctrlKey: true });
  const input = screen.getByRole("combobox", { name: "File name" });
  fireEvent.change(input, { target: { value: "dash" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(current()).toContain("dashboard.ts");
  await waitFor(() => expect(document.activeElement).toBe(dialog));
});

it("switches layouts, resizes the split view and steps between changes", async () => {
  const { press, review, dialog } = await openReview("/src/app/dashboard.ts");
  press("d");
  expect(review.getByRole("button", { name: "Unified", pressed: true })).toBeTruthy();
  press("d");
  const divider = review.getByRole("separator", { name: "Resize old and new sides" });
  fireEvent.keyDown(divider, { key: "ArrowLeft" });
  expect(divider.getAttribute("aria-valuenow")).toBe("48");
  fireEvent.keyDown(divider, { key: "ArrowRight" });
  expect(divider.getAttribute("aria-valuenow")).toBe("50");
  const change = () => dialog.querySelector("[data-change-label]")?.getAttribute("data-change-label");
  press("n");
  expect(change()).toMatch(/^2 \/ 2/);
  press("p");
  expect(change()).toMatch(/^1 \/ 2/);
  press("f");
  expect(review.getAllByRole("button", { name: /unchanged lines/ }).length).toBeGreaterThan(0);
  press("f");
  expect(review.queryByRole("button", { name: /unchanged lines/ })).toBeNull();
});

it("keeps quick open local during IME input, empty results and pointer selection", async () => {
  const { press, dialog } = await openReview();
  press("p", { ctrlKey: true });
  const input = screen.getByRole("combobox", { name: "File name" });
  const key = (key: string, options = {}) => fireEvent.keyDown(input, { key, ...options });
  key("ArrowDown");
  expect(input.getAttribute("aria-activedescendant")).toBe("pr-diff-quick-open-1");
  key("ArrowUp");
  expect(input.getAttribute("aria-activedescendant")).toBe("pr-diff-quick-open-0");
  expect(key("p", { ctrlKey: true })).toBe(false);
  expect(key("P", { metaKey: true })).toBe(false);
  key("Enter", { isComposing: true });
  expect(input.isConnected).toBe(true);
  fireEvent.change(input, { target: { value: "not-a-real-file.zzz" } });
  expect(screen.getByText("No matching files.")).toBeTruthy();
  key("ArrowDown");
  key("Escape");
  await waitFor(() => expect(document.activeElement).toBe(dialog));
  press("p", { ctrlKey: true });
  const option = screen.getByRole("option", { name: /dashboard.ts/ });
  fireEvent.mouseMove(option);
  expect(option.getAttribute("aria-selected")).toBe("true");
  fireEvent.mouseDown(option);
  fireEvent.click(option);
  expect(dialog.querySelector('[aria-current="true"]')?.textContent).toContain("dashboard.ts");
});

it("reveals a manually folded file when jumping there with the keyboard", async () => {
  const { dialog, press, review } = await openReview();
  press("a");
  const path = "/src/app/dashboard.ts";
  const section = within(review.getByRole("region", { name: path }));
  fireEvent.click(section.getByLabelText("Fold " + path));
  expect(section.getByLabelText("Show " + path)).toBeTruthy();
  press("j");
  expect(dialog.querySelector("[data-diff-file][aria-current=true]")?.getAttribute("data-diff-file")).toBe(path);
  expect(section.queryByLabelText("Show " + path)).toBeNull();
  await waitFor(() => expect(section.getByLabelText("Fold " + path)).toBeTruthy());
  const scroll = dialog.querySelector<HTMLElement>("[data-diff-scroll]")!;
  const first = scroll.querySelector<HTMLElement>("[data-diff-section]")!;
  layOutSections(dialog);
  fireEvent.scroll(scroll);
  expect(section.getByLabelText("Fold " + path)).toBeTruthy();
  fireEvent.click(section.getByRole("checkbox"));
  expect((section.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  fireEvent.click(section.getByLabelText("Fold " + path));
  fireEvent.click(section.getByTitle(path));
  expect(section.getByLabelText("Fold " + path)).toBeTruthy();

  const active = () => dialog.querySelector("[data-diff-file][aria-current=true]")?.getAttribute("data-diff-file");
  fireEvent.pointerDown(scroll);
  fireEvent.pointerMove(window, { buttons: 1 });
  fireEvent.scroll(scroll);
  expect(active()).toBe(first.dataset.diffSection);
  fireEvent.pointerUp(window);
  fireEvent.pointerMove(window, { buttons: 0 });
  fireEvent.keyDown(window, { key: "PageUp" });
  fireEvent.scroll(scroll);
  fireEvent.click(section.getByTitle(path));
  fireEvent.wheel(scroll);
  fireEvent.scroll(scroll);
  expect(active()).toBe(first.dataset.diffSection);
});

it("returns to the review from line and file comments and keeps search separate", async () => {
  const { dialog, press, review } = await openReview("/src/app/dashboard.ts");
  const row = dialog.querySelector<HTMLElement>("[data-diff-line]")!;
  fireEvent.mouseDown(row);
  press("ArrowDown", { shiftKey: true });
  press("c");
  const editor = review.getByPlaceholderText("Write a comment…");
  fireEvent.keyDown(editor, { key: "Escape" });
  await waitFor(() => expect(editor.isConnected).toBe(false));
  press("c", { altKey: true });
  const fileBox = review.getByPlaceholderText("Comment on this file…");
  fireEvent.keyDown(fileBox, { key: "Escape" });
  await waitFor(() => expect(fileBox.isConnected).toBe(false));
  fireEvent.mouseDown(row.querySelector("button")!, { shiftKey: true });
  expect(review.getByPlaceholderText("Write a comment…")).toBeTruthy();
  press("Escape");
  press("f", { ctrlKey: true });
  const find = review.getByRole("textbox", { name: "Find in file" });
  fireEvent.change(find, { target: { value: "const" } });
  expect(dialog.querySelector("mark")).toBeTruthy();
  fireEvent.keyDown(find, { key: "Escape" });
  expect(dialog.isConnected).toBe(true);
});

it("opens line history from both sides and returns from the review panels", async () => {
  const { review, press, dialog } = await openReview("/src/app/dashboard.ts");
  for (const side of ["left", "right"]) {
    fireEvent.mouseDown(dialog.querySelector('[data-diff-side="' + side + '"]')!);
    press("h");
    expect(review.getByText("Line history")).toBeTruthy();
    press("Escape");
    expect(review.queryByText("Line history")).toBeNull();
  }
  press("b");
  for (const [key, name] of [["x", "Repeated changes"], ["b", "Check later"]]) {
    press(key, { altKey: key === "b" });
    expect(review.getByRole("listbox", { name })).toBeTruthy();
    press("Escape");
    expect(review.queryByRole("listbox", { name })).toBeNull();
  }
  press("s", { altKey: true });
  expect(review.getByRole("dialog")).toBeTruthy();
  fireEvent.keyDown(review.getByRole("dialog"), { key: "Escape" });
  expect(review.queryByRole("dialog")).toBeNull();
});

it("reveals the hidden filter and toggles layout without losing the active file", async () => {
  const { press, dialog, review } = await openReview();
  fireEvent.click(review.getByLabelText("Hide file list"));
  expect(review.getByLabelText("Show file list")).toBeTruthy();
  press("/");
  const filter = review.getByRole("searchbox", { name: "Filter files by path" });
  await waitFor(() => expect(document.activeElement).toBe(filter));
  fireEvent.keyDown(filter, { key: "Escape" });
  for (const key of ["f", "f", "q", "q", "z", "z", "w", "w", "w"]) press(key);
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  expect(dialog.querySelector("[data-diff-file][aria-current=true]")?.textContent).toContain("config.ts");
  press("p", { ctrlKey: true });
  const input = review.getByRole("combobox", { name: "File name" });
  fireEvent.keyDown(input, { key: "p", metaKey: true });
  fireEvent.keyDown(input, { key: "a" });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(review.queryByRole("combobox", { name: "File name" })).toBeNull();
});

it("ignores malformed open events and closes after the originating row disappears", async () => {
  const { dialog, trigger, press } = await openReview();
  act(() => { window.dispatchEvent(new Event("devdeck:open-pr-diff-review")); });
  expect(dialog.isConnected).toBe(true);
  const parent = trigger.parentElement!;
  trigger.remove();
  press("Escape");
  press("Escape");
  await waitFor(() => expect(dialog.isConnected).toBe(false));
  await new Promise(resolve => setTimeout(resolve, 5));
  parent.append(trigger);
});

const showcase = () => demoReviewPullRequests().find(pr => pr.pullRequestId === 98)!;
const cart = "/mobile/checkout/cart.ts";

it("looks up definitions and callers and switches between the implementation and its test", async () => {
  const { review, dialog, press } = await openReview(cart, showcase());
  const row = (text: string) => [...dialog.querySelectorAll('[data-diff-side="right"]')].find(el => el.textContent?.includes(text))!;
  fireEvent.mouseDown(row("import { formatAmount }"));
  press("F12");
  const panel = review.getByLabelText("Possible definitions");
  await waitFor(() => expect(panel.querySelector("pre")?.textContent).toContain("export function formatAmount"));
  fireEvent.keyDown(panel, { key: "Escape" });
  fireEvent.mouseDown(row("log.info"));
  press("F12", { shiftKey: true });
  const callers = review.getByLabelText("Possible callers");
  fireEvent.keyDown(callers, { key: "Escape" });
  fireEvent.click(row("log.info").querySelector("[title^='Possible callers']")!, { ctrlKey: true });
  expect(review.getByLabelText("Possible callers")).toBeTruthy();
  press("Escape");
  press("t");
  const current = () => dialog.querySelector("[data-diff-file][aria-current=true]")?.getAttribute("data-diff-file");
  await waitFor(() => expect(current()).toContain("cart.test.ts"));
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  fireEvent.click(review.getByTitle("Switch to " + cart + " (T)"));
  await waitFor(() => expect(current()).toBe(cart));
});

it("keeps a pending review comment and opens personal comment history", async () => {
  const { dialog, press, review } = await openReview(cart, showcase());
  const row = [...dialog.querySelectorAll('[data-diff-side="right"]')].find(el => el.textContent?.includes("log.info"))!;
  fireEvent.mouseDown(row);
  press("c");
  const editor = review.getByPlaceholderText("Write a comment…");
  fireEvent.change(editor, { target: { value: "Check logging" } });
  fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true, shiftKey: true });
  await review.findByText(/Pending · only you see it/);
  expect(review.getByText(/Submit review \(1\)/)).toBeTruthy();
  fireEvent.click(review.getByRole("button", { name: "Tools" }));
  fireEvent.click(review.getByRole("menuitem", { name: "My comments: then and now" }));
  const mine = review.getByRole("complementary", { name: "My comments" });
  await waitFor(() => expect(mine.querySelector("[role=option]")).toBeTruthy());
  fireEvent.keyDown(mine, { key: "Enter" });
  await waitFor(() => expect(dialog.querySelector('[data-diff-cursor="true"]')?.textContent).toContain("i < 3"));
  fireEvent.keyDown(mine, { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(dialog));
});

it("returns to the Markdown comment trigger on cancellation", async () => {
  const { press, review } = await openReview("/mobile/docs/README.md", showcase());
  press("g");
  const button = review.getAllByLabelText(/Comment on after Markdown/)[0];
  fireEvent.click(button);
  const editor = review.getByPlaceholderText("Write a comment…");
  fireEvent.keyDown(editor, { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(button));
  fireEvent.click(review.getByRole("checkbox", { name: /Rendered/ }));
  expect(review.queryByLabelText("Rendered Markdown diff")).toBeNull();
});

it("searches across files and jumps to the matching line", async () => {
  const { dialog, press, review } = await openReview(cart, showcase());
  press("f", { ctrlKey: true, shiftKey: true });
  const query = review.getByLabelText("Search across changed files");
  fireEvent.change(query, { target: { value: "Money helpers" } });
  const list = review.getByLabelText("PR search results");
  await waitFor(() => expect(list.querySelector("[role=option]")).toBeTruthy());
  fireEvent.keyDown(query, { key: "Enter" });
  await waitFor(() => expect(dialog.querySelector('[data-diff-cursor="true"]')?.textContent).toContain("Money helpers"));
});

it("navigates a passive section and returns through search and viewed controls", async () => {
  const { press, dialog, review } = await openReview(cart, showcase());
  press("a");
  const path = "/mobile/checkout/money.ts";
  const section = review.getByRole("region", { name: path });
  await waitFor(() => expect(section.querySelector("[data-diff-line]")).toBeTruthy());
  fireEvent.mouseDown(section.querySelector("[data-diff-line]")!);
  await waitFor(() => expect(dialog.querySelector("[data-diff-file][aria-current=true]")?.getAttribute("data-diff-file")).toBe(path));
  press("a");
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  press("v", { altKey: true });
  await waitFor(() => expect(dialog.querySelector("[data-diff-file][aria-current=true]")?.getAttribute("data-diff-file")).not.toBe(path));
  expect(review.getByLabelText("Viewed: " + path).getAttribute("aria-checked")).toBe("true");
});

it("expands context, replies to a thread and resolves it on the demo PR", async () => {
  const { press, review, dialog } = await openReview("/src/app/dashboard.ts");
  press("f");
  expect(review.getAllByRole("button", { name: /Show .* unchanged/ }).length).toBeGreaterThan(0);
  press("e");
  expect(review.getAllByRole("button", { name: /Fold .* unchanged/ }).length).toBeGreaterThan(0);
  press("e", { altKey: true });
  fireEvent.click(review.getAllByRole("button", { name: /Show .* unchanged/ })[0]);
  press("n", { altKey: true });
  press("r");
  const reply = await review.findByPlaceholderText("Reply…");
  fireEvent.change(reply, { target: { value: "Demo reply" } });
  fireEvent.keyDown(reply, { key: "Enter", ctrlKey: true });
  await review.findByText("Demo reply");
  const footer = dialog.querySelector("footer")!;
  const before = footer.textContent;
  press("r", { altKey: true });
  await waitFor(() => expect(footer.textContent).not.toBe(before));
  fireEvent.click(within(footer).getByTitle(/Go to the next active/));
  press("Enter");
  expect(dialog.isConnected).toBe(true);
});

it("updates the file list width and opens the next unviewed file from the header", async () => {
  const { review, dialog } = await openReview();
  const resize = review.getByLabelText("Resize file list");
  const width = resize.getAttribute("aria-valuenow");
  fireEvent.keyDown(resize, { key: "ArrowRight" });
  expect(resize.getAttribute("aria-valuenow")).not.toBe(width);
  const bar = review.getByRole("region", { name: "Diff" });
  fireEvent.click(within(bar).getByLabelText(/Viewed/));
  fireEvent.click(within(bar).getByTitle(/open .*Alt\+V/));
  await waitFor(() => expect(dialog.querySelector("[data-diff-file][aria-current=true]")?.textContent).toContain("dashboard.ts"));
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  fireEvent.click(review.getByTitle(/Add a comment on this file/));
  expect(review.getByPlaceholderText("Comment on this file…")).toBeTruthy();
});

it("keeps changes in place until the new version is requested", async () => {
  const client = new QueryClient();
  const pr = showcase();
  const key = ["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId];
  render(<QueryClientProvider client={client}><PrDiffReviewHost /></QueryClientProvider>);
  act(() => { window.dispatchEvent(new CustomEvent("devdeck:open-pr-diff-review", { detail: { pr, returnFocus: null } })); });
  const dialog = await screen.findByRole("dialog", { name: /Review files/ });
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  const before = client.getQueryData<object>(key);
  act(() => { client.setQueryData(key, { ...before, targetCommitId: "new-push", iterationId: 22 }); });
  const update = await screen.findByText(/Show new changes/);
  // Submit review offers the same; taking it goes back to the files.
  fireEvent.keyDown(dialog, { key: "s", altKey: true });
  fireEvent.keyDown(await screen.findByRole("dialog", { name: "Submit review" }), { key: "u" });
  await waitFor(() => expect(update.isConnected).toBe(false));
  expect(screen.queryByRole("dialog", { name: "Submit review" })).toBeNull();
  fireEvent.click(screen.getByText("Back"));
  expect(dialog.isConnected).toBe(false);
});

it("selects columns, adds a pending comment and removes it before submission", async () => {
  const { dialog, review, press } = await openReview(cart, showcase());
  const scroll = dialog.querySelector("[data-diff-scroll]")!;
  const cell = [...scroll.querySelectorAll('[data-diff-side="right"] [data-diff-code-line]')].find(el => el.textContent?.includes("log.info"))!;
  const range = document.createRange();
  range.selectNodeContents(cell.querySelector("[title^='Possible callers']")!);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  fireEvent.mouseUp(scroll);
  selection.removeAllRanges();
  fireEvent.click(review.getByTitle(/Comment on the selected text/));
  const editor = review.getByPlaceholderText("Write a comment…");
  fireEvent.change(editor, { target: { value: "Review columns" } });
  fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true, shiftKey: true });
  await review.findByText(/Pending · only you see it/);
  fireEvent.click(review.getByText(/Submit review \(1\)/));
  const submit = review.getByRole("dialog", { name: "Submit review" });
  fireEvent.click(within(submit).getByText("Remove"));
  expect(review.queryByText(/Pending · only you see it/)).toBeNull();
  fireEvent.keyDown(submit, { key: "Escape" });
  press("c", { altKey: true });
  const fileBox = review.getByPlaceholderText("Comment on this file…");
  fireEvent.change(fileBox, { target: { value: "Pending demo file comment" } });
  fireEvent.keyDown(fileBox, { key: "Enter", ctrlKey: true, shiftKey: true });
  await review.findByText(/Submit review \(1\)/);
  press("s", { altKey: true });
  fireEvent.click(review.getByText("Submit"));
  await waitFor(() => expect(review.queryByRole("dialog")).toBeNull());
  expect(review.queryByText(/Submit review \(1\)/)).toBeNull();
});

it("visits and clears a private bookmark and opens the current file externally", async () => {
  const { press, review, dialog } = await openReview(cart, showcase());
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  try {
    press("o");
    expect(open).toHaveBeenCalledWith(expect.stringContaining(encodeURIComponent(cart)), "_blank", "noopener,noreferrer");
  } finally {
    open.mockRestore();
  }
  press("b");
  press("b", { altKey: true });
  const later = review.getByRole("complementary", { name: "Check later" });
  fireEvent.keyDown(later, { key: "Enter" });
  fireEvent.keyDown(later, { key: "Delete" });
  expect(later.textContent).toContain("Press B");
  fireEvent.keyDown(later, { key: "Escape" });
  const overview = dialog.querySelector("[data-diff-overview]")!;
  vi.spyOn(overview, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 20, 200));
  fireEvent.click(overview, { clientY: 140 });
  expect(dialog.querySelector("[data-diff-cursor]")).toBeTruthy();
  press(".");
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
});

it("posts a demo line comment and quotes a keyboard selection for the agent", async () => {
  const { press, review, dialog } = await openReview(cart, showcase());
  const row = [...dialog.querySelectorAll('[data-diff-side="right"]')].find(el => el.textContent?.includes("log.info"))!;
  fireEvent.mouseDown(row);
  press("ArrowDown", { shiftKey: true });
  const listener = vi.fn();
  window.addEventListener("devdeck:open-agent-panel", listener, { once: true });
  press("i");
  expect(listener.mock.calls[0][0].detail.quote.quote).toContain("log.info");
  fireEvent.mouseDown(row);
  press("c");
  const input = review.getByPlaceholderText("Write a comment…");
  fireEvent.change(input, { target: { value: "Demo line comment" } });
  fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(input.isConnected).toBe(false));
  expect(await within(review.getByRole("region", { name: "Diff" })).findByText("Demo line comment")).toBeTruthy();
});

it("leaves an empty review navigable while the file list has no entries", async () => {
  const client = new QueryClient();
  const pr = showcase();
  client.setQueryData(["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    { files: [], targetCommitId: "empty", baseCommitId: "base", iterationId: 1, compareTo: 0 });
  render(<QueryClientProvider client={client}><PrDiffReviewHost /></QueryClientProvider>);
  act(() => openPrDiffReview(pr));
  const dialog = await screen.findByRole("dialog", { name: /Review files/ });
  expect(within(dialog).getByText("No changed files.")).toBeTruthy();
  for (const key of ["ArrowDown", "c", "r", "e", "Enter", "F12", "o", "j", "v", "a", "a"])
    fireEvent.keyDown(dialog, { key });
  expect(within(dialog).getByText("No changed files.")).toBeTruthy();
  expect(within(dialog).queryByPlaceholderText("Write a comment…")).toBeNull();
});

it("opens symbol search from a different file on the all-files page", async () => {
  const { press, review, dialog } = await openReview(cart, showcase());
  press("a");
  const other = review.getByRole("region", { name: "/mobile/checkout/money.ts" });
  await waitFor(() => expect(other.querySelector("[title^='Possible callers']")).toBeTruthy());
  fireEvent.mouseUp(dialog.querySelector("[data-diff-scroll]")!);
  fireEvent.click(other.querySelector("[title^='Possible callers']")!, { ctrlKey: true });
  expect(await review.findByLabelText("Possible callers")).toBeTruthy();
});
