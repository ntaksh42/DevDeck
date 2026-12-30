import { fireEvent, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { openReview } from "./reviewTestHarness";

/** Set by a test: the lines of dashboard.ts do not arrive before this is settled. */
const loading = vi.hoisted(() => ({ dashboard: null as Promise<void> | null }));
vi.mock("@/lib/azdoCommands", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/azdoCommands")>();
  return { ...original, getPullRequestFileDiff: async (input: Parameters<typeof original.getPullRequestFileDiff>[0]) => {
    if (input.filePath.endsWith("dashboard.ts")) await loading.dashboard;
    return original.getPullRequestFileDiff(input);
  } };
});

const cart = "/mobile/checkout/cart.ts";
const showcase = () => demoReviewPullRequests().find(pr => pr.pullRequestId === 98)!;

it("opens a composer from a passive section on the requested line", async () => {
  const { press, review } = await openReview(cart, showcase());
  press("a");
  const other = review.getByRole("region", { name: "/mobile/checkout/money.ts" });
  const button = await waitFor(() => {
    const found = other.querySelector('[aria-label="Comment on line 2"]');
    expect(found).toBeTruthy();
    return found!;
  });
  fireEvent.mouseDown(button);
  expect(await review.findByPlaceholderText("Write a comment…")).toBeTruthy();
  expect(other.querySelector("[data-diff-cursor]")?.textContent).toContain("formatAmount");
});

it("expands a folded match and jumps to the widget declaration from its sticky heading", async () => {
  const { press, dialog, review } = await openReview("/src/app/dashboard.ts");
  const scroll = dialog.querySelector<HTMLElement>("[data-diff-scroll]")!;
  const rows = [...scroll.querySelectorAll("[data-diff-line]")];
  const first = rows.findIndex(el => el.textContent?.includes("Memory"));
  rows.forEach((row, index) => { row.getBoundingClientRect = () => new DOMRect(0, (index - first) * 20, 200, 20); });
  scroll.scrollTop = 50;
  fireEvent.scroll(scroll);
  fireEvent.click(review.getByTitle("Jump to enclosing declaration"));
  expect(dialog.querySelector("[data-diff-cursor]")?.textContent).toContain("export const widgets");
  press("f");
  press("f", { ctrlKey: true });
  fireEvent.change(review.getByRole("textbox", { name: "Find in file" }), { target: { value: "Memory" } });
  await waitFor(() => expect(dialog.querySelector("mark[aria-current]")?.textContent).toBe("memory"));
});

it("steps to a comment in another file and restores the hidden filter", async () => {
  const { press, dialog } = await openReview();
  press("n", { altKey: true });
  await waitFor(() => expect(dialog.querySelector("[data-diff-file][aria-current=true]")?.textContent).toContain("dashboard.ts"));
  press("b", { ctrlKey: true });
  press("/");
  await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Filter files by path"));
});

it("does not pass over a file that is still loading when N is pressed again", async () => {
  let arrive = () => {};
  loading.dashboard = new Promise((resolve) => { arrive = resolve; });
  const { press, dialog } = await openReview();
  const open = () => dialog.querySelector("[data-diff-file][aria-current=true]")?.getAttribute("data-diff-file");
  for (let step = 0; step < 20 && !open()?.endsWith("dashboard.ts"); step += 1) press("n");
  press("n");
  expect(open()).toBe("/src/app/dashboard.ts");
  arrive();
  loading.dashboard = null;
  await waitFor(() => expect(dialog.querySelector("[data-diff-cursor]")).toBeTruthy());
  expect(open()).toBe("/src/app/dashboard.ts");
});

it("restores hidden comments when jumping from the active comment count", async () => {
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ comments: "hidden", version: 2 }));
  const { review } = await openReview();
  fireEvent.click(review.getByTitle(/Go to the next active/));
  await waitFor(() => expect(JSON.parse(localStorage.getItem("prDiffReviewPrefs")!).comments).toBe("all"));
});

it("cycles symbols from the tools menu", async () => {
  const { review, dialog, press } = await openReview(cart, showcase());
  const row = [...dialog.querySelectorAll('[data-diff-side="right"]')].find(el => el.textContent?.includes("log.info"))!;
  fireEvent.mouseDown(row);
  for (const label of ["Definition", "Callers"]) {
    fireEvent.click(review.getByText("Tools"));
    fireEvent.click(review.getByText(label));
    const panel = review.getByRole("complementary", { name: /Possible/ });
    fireEvent.keyDown(panel, { key: "F12", shiftKey: label === "Callers" });
    press("Escape");
    expect(review.queryByRole("complementary", { name: /Possible/ })).toBeNull();
  }
});

it("ignores a held Escape and handles empty selection shortcuts without a current line", async () => {
  const { press, dialog, review } = await openReview();
  press("Escape", { repeat: true });
  expect(review.queryByText(/Press Esc again/)).toBeNull();
  press("ArrowUp", { shiftKey: true });
  press("ArrowDown", { shiftKey: true });
  press("r");
  press("r", { altKey: true });
  press("e", { altKey: true });
  press("f", { ctrlKey: true, shiftKey: true });
  press("f", { ctrlKey: true, shiftKey: true });
  expect(review.getByLabelText("Search across changed files")).toBeTruthy();
  press("Escape");
  expect(dialog.isConnected).toBe(true);
});

it("starts a comment with context folded, and quotes selected text for search and the agent", async () => {
  const { dialog, press, review } = await openReview(cart, showcase());
  press("f");
  const scroll = dialog.querySelector("[data-diff-scroll]")!;
  const symbol = [...scroll.querySelectorAll("[title^='Possible callers']")].find(el => el.textContent === "info")!;
  const selection = window.getSelection()!;
  const range = document.createRange();
  range.selectNodeContents(symbol);
  selection.removeAllRanges();
  selection.addRange(range);
  fireEvent.mouseUp(scroll);
  const listener = vi.fn();
  window.addEventListener("devdeck:open-agent-panel", listener, { once: true });
  press("i");
  expect(listener.mock.calls[0][0].detail.quote.quote).toContain("log.info");
  press("f", { ctrlKey: true });
  selection.removeAllRanges();
  const input = review.getByRole("textbox", { name: "Find in file" }) as HTMLInputElement;
  expect(input.value).toBe("info");
  fireEvent.keyDown(input, { key: "Escape" });
  press("d");
  press("c");
  expect(review.getByPlaceholderText("Write a comment…")).toBeTruthy();
});

it("reveals a hidden personal discussion from the side panel", async () => {
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ comments: "hidden", version: 2 }));
  const { review } = await openReview(cart, showcase());
  fireEvent.click(review.getByRole("button", { name: "Tools" }));
  fireEvent.click(review.getByRole("menuitem", { name: "My comments: then and now" }));
  const mine = review.getByRole("complementary", { name: "My comments" });
  await waitFor(() => expect(mine.querySelector("[role=option]")).toBeTruthy());
  fireEvent.keyDown(mine, { key: "Enter" });
  await waitFor(() => expect(JSON.parse(localStorage.getItem("prDiffReviewPrefs")!).comments).toBe("all"));
});
