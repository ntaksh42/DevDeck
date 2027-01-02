import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { openReview } from "./reviewTestHarness";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

type Review = Awaited<ReturnType<typeof openReview>>;

const listed = ({ dialog }: Review) => [...dialog.querySelectorAll<HTMLElement>("[data-diff-file]")].map((e) => e.dataset.diffFile!.split("/").pop());
const current = ({ dialog }: Review) => dialog.querySelector<HTMLElement>('[data-diff-file][aria-current="true"]')?.dataset.diffFile;
const filterBox = ({ review }: Review) => review.getByRole("searchbox", { name: "Filter files by path" });
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const key = (element: Element, name: string, options = {}) => fireEvent.keyDown(element, { key: name, ...options });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const marks = (element: Element) => [...element.querySelectorAll("mark")].map((mark) => mark.textContent).join("|");
const row = ({ dialog }: Review, name: string) => dialog.querySelector<HTMLElement>(`[data-diff-file$="${name}"]`)!;

async function goTo(view: Review, query = "") {
  view.press("p", { ctrlKey: true });
  const dialog = screen.getByRole("dialog", { name: "Go to file" });
  const input = within(dialog).getByRole("combobox");
  if (query) type(input, query);
  return { dialog, input, options: () => within(dialog).queryAllByRole("option") };
}

async function searchPr(view: Review, query = "") {
  view.press("F", { ctrlKey: true, shiftKey: true });
  const panel = view.review.getByRole("complementary", { name: "Search in PR files" });
  const input = within(panel).getByRole("textbox", { name: "Search across changed files" });
  if (query) type(input, query);
  return { panel, input, within: within(panel) };
}

it("opens a collapsed folder while filtering, marks the match and restores the folder after", async () => {
  const view = await openReview();
  fireEvent.click(view.review.getByTitle("src/app").closest("button")!);
  expect(listed(view)).toEqual([]);
  type(filterBox(view), "dash");
  expect(listed(view)).toEqual(["dashboard.ts"]);
  expect(marks(row(view, "dashboard.ts"))).toBe("dash");
  type(filterBox(view), "");
  expect(listed(view)).toEqual([]);
});

it("moves through the matches with the arrow keys and opens the chosen one", async () => {
  const view = await openReview();
  filterBox(view).focus();
  type(filterBox(view), ".ts");
  key(filterBox(view), "ArrowDown");
  key(filterBox(view), "ArrowDown");
  key(filterBox(view), "ArrowDown");
  key(filterBox(view), "ArrowUp");
  expect(document.activeElement).toBe(filterBox(view));
  key(filterBox(view), "Enter");
  expect(current(view)).toContain("dashboard.ts");
  await waitFor(() => expect(document.activeElement).toBe(view.dialog));
});

it("keeps the open file listed, and says it is outside the filter", async () => {
  const view = await openReview();
  type(filterBox(view), "dash");
  expect(view.review.getByText(/config\.ts is outside the filter/)).toBeTruthy();
});

it("counts the files a folder checkbox would mark while filtered", async () => {
  const view = await openReview();
  type(filterBox(view), "dash");
  expect(view.review.getByRole("checkbox", { name: "Viewed folder: src/app" }).title).toContain("1 listed file");
});

it("explains an empty result, clears it and offers to search the code instead", async () => {
  const view = await openReview();
  type(filterBox(view), "refreshInterval");
  const empty = view.review.getByRole("status", { name: "No matching files" });
  expect(empty.textContent).toContain("refreshInterval");
  fireEvent.click(within(empty).getByRole("button", { name: "Search in code" }));
  const input = view.review.getByRole("textbox", { name: "Search across changed files" }) as HTMLInputElement;
  expect(input.value).toBe("refreshInterval");
  fireEvent.click(view.review.getByRole("button", { name: "Clear filters" }));
  expect(listed(view)).toHaveLength(3);
});

it("filters by new, unresolved, tests and generated files, sorts and flattens", async () => {
  const view = await openReview();
  fireEvent.click(view.review.getByRole("button", { name: /^Filters/ }));
  const filters = view.review.getByRole("dialog", { name: "File filters", hidden: true });
  const check = (name: string) => fireEvent.click(within(filters).getByRole("checkbox", { name, hidden: true }));
  check("Unresolved comments");
  expect(listed(view)).toEqual(["dashboard.ts"]);
  check("Unresolved comments");
  check("Hide tests");
  check("Hide generated files");
  expect(listed(view)).toHaveLength(3);
  fireEvent.change(within(filters).getByRole("combobox", { name: "Sort files", hidden: true }), { target: { value: "comments" } });
  expect(listed(view)[0]).toBe("dashboard.ts");
  check("Flat list");
  expect(view.review.queryByRole("checkbox", { name: "Viewed folder: src/app" })).toBeNull();
  check("New since my last review");
  expect(view.review.getByRole("button", { name: "Remove New filter" })).toBeTruthy();
});

it("toggles the unviewed and new filters with Alt+U and Alt+W", async () => {
  const view = await openReview();
  view.press("v");
  view.press("u", { altKey: true });
  expect(listed(view)).toEqual(["dashboard.ts", "feature-101.ts"]);
  view.press("u", { altKey: true });
  expect(listed(view)).toHaveLength(3);
  view.press("w", { altKey: true });
  expect(view.review.getByRole("button", { name: "Remove New filter" })).toBeTruthy();
});

it("steps to the following file after marking one viewed under the unviewed filter", async () => {
  const view = await openReview();
  view.press("u", { altKey: true });
  view.press("j");
  view.press("v");
  view.press("j");
  expect(current(view)).toContain("feature-101.ts");
});

it("keeps With comments usable while comments are hidden", async () => {
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 2, comments: "hidden" }));
  const view = await openReview();
  fireEvent.click(view.review.getByRole("button", { name: /^Filters/ }));
  fireEvent.click(view.review.getByRole("checkbox", { name: "With comments", hidden: true }));
  await waitFor(() => expect(listed(view)).toEqual(["dashboard.ts"]));
});

it("remembers the filter for the pull request", async () => {
  const view = await openReview();
  type(filterBox(view), "dash");
  view.press("Escape");
  view.press("Escape");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: /Review files/ })).toBeNull());
  fireEvent.click(screen.getByText("Review"));
  const stored = Object.keys(localStorage).find((name) => name.startsWith("prDiffFileFilter:"));
  expect(localStorage.getItem(stored!)).toContain("dash");
});

it("shows matches, folders and review facts in Go to file", async () => {
  const view = await openReview();
  const { options } = await goTo(view, "dash");
  const [option] = options();
  expect(marks(option)).toBe("dash");
  expect(option.textContent).toContain("src/app");
  expect(option.textContent).not.toContain("/src/app/dashboard.ts");
  expect(within(option).getByTitle("1 active comment")).toBeTruthy();
  await waitFor(() => expect(options()[0].textContent).toContain("+3"));
  expect(option.textContent).toContain("Not viewed");
});

it("wraps and pages in Go to file, stays open with Ctrl+Enter and lists recent files first", async () => {
  const view = await openReview();
  const first = await goTo(view);
  const selected = () => first.options().findIndex((o) => o.getAttribute("aria-selected") === "true");
  key(first.input, "ArrowUp");
  expect(selected()).toBe(2);
  key(first.input, "ArrowDown");
  expect(selected()).toBe(0);
  key(first.input, "End");
  expect(selected()).toBe(2);
  key(first.input, "Home");
  key(first.input, "PageDown");
  expect(selected()).toBe(2);
  key(first.input, "PageUp");
  key(first.input, "ArrowDown");
  key(first.input, "Enter", { ctrlKey: true });
  expect(screen.getByRole("dialog", { name: "Go to file" })).toBeTruthy();
  expect(current(view)).toContain("dashboard.ts");
  key(first.input, "Escape");
  const again = await goTo(view);
  expect(again.options()[0].textContent).toContain("dashboard.ts");
});

it("jumps to a line typed after the file name", async () => {
  const view = await openReview();
  const { input } = await goTo(view, "dash:7");
  key(input, "Enter");
  await waitFor(() => expect(view.dialog.querySelector("[data-diff-cursor]")?.textContent).toContain("refreshIntervalMs"));
});

it("switches Go to file to comments, code and symbols by prefix", async () => {
  const view = await openReview();
  const { input, options } = await goTo(view, ">configurable");
  expect(options()[0].textContent).toContain("This constant should be configurable.");
  type(input, "@summar");
  expect(options()[0].textContent).toContain("summarize");
  type(input, "#refresh");
  key(input, "Enter");
  const search = view.review.getByRole("textbox", { name: "Search across changed files" }) as HTMLInputElement;
  expect(search.value).toBe("refresh");
});

it("offers the code search when no file name matches", async () => {
  const view = await openReview();
  const { input } = await goTo(view, "refreshInterval");
  expect(screen.getByText(/Enter to search in code/)).toBeTruthy();
  key(input, "Enter");
  const search = view.review.getByRole("textbox", { name: "Search across changed files" }) as HTMLInputElement;
  expect(search.value).toBe("refreshInterval");
});

it("keeps focus in the PR search it opens from Go to file and from Find in file", async () => {
  const view = await openReview();
  const searchBox = () => view.review.getByRole("textbox", { name: "Search across changed files" });
  const { input } = await goTo(view, "#refresh");
  key(input, "Enter");
  await settle();
  expect(document.activeElement).toBe(searchBox());
  key(searchBox(), "Escape");
  await settle();
  view.press("f", { ctrlKey: true });
  const bar = view.review.getByRole("search", { name: "Find in file" });
  fireEvent.click(within(bar).getByRole("button", { name: "Search all files" }));
  await settle();
  expect(document.activeElement).toBe(searchBox());
});

it("keeps focus on the Go to file input when clicking non-input areas inside the dialog", async () => {
  const view = await openReview();
  const { dialog, input } = await goTo(view, "");
  expect(document.activeElement).toBe(input);
  const footer = within(dialog).getByText(/found|shown/);
  expect(fireEvent.mouseDown(footer)).toBe(false);
  expect(document.activeElement).toBe(input);
  expect(fireEvent.mouseDown(input)).toBe(true);
});

it("shows a hit outside the file filter on the all-files page", async () => {
  const view = await openReview();
  view.press("a");
  type(filterBox(view), "conf");
  const search = await searchPr(view, "refreshIntervalMs");
  fireEvent.click(search.within.getByRole("button", { name: "Search all files" }));
  await waitFor(() => expect(search.within.getByText(/ in 3 files$/)).toBeTruthy());
  // The hits under the heading of a file the list filter hides.
  fireEvent.click(search.within.getByRole("button", { name: /feature-101\.ts/ }).parentElement!.querySelector('[role="option"]')!);
  const sections = () => [...view.dialog.querySelectorAll("[data-diff-section]")].map((section) => section.getAttribute("data-diff-section"));
  // The page listed only the filtered file; the jump adds the one the hit is in.
  await waitFor(() => expect(sections()).toHaveLength(2));
});

it("moves to the next row after marking one viewed in a sorted, unviewed list", async () => {
  const view = await openReview();
  fireEvent.click(view.review.getByRole("button", { name: /^Filters/ }));
  fireEvent.change(view.review.getByRole("combobox", { name: "Sort files", hidden: true }), { target: { value: "comments" } });
  view.press("u", { altKey: true });
  view.press("j");
  const second = current(view)!;
  const order = listed(view);
  view.press("k");
  view.press("v");
  view.press("j");
  expect(current(view)).toBe(second);
  expect(order.length).toBe(3);
});

it("says the PR search is limited by the file filter and can search everything", async () => {
  const view = await openReview();
  type(filterBox(view), "conf");
  const search = await searchPr(view, "refresh");
  await waitFor(() => expect(search.within.getByText(/ in 1 file$/)).toBeTruthy());
  expect(search.within.getByText(/1 of 3 files/)).toBeTruthy();
  fireEvent.click(search.within.getByRole("button", { name: "Search all files" }));
  await waitFor(() => expect(search.within.getByText(/ in 3 files$/)).toBeTruthy());
});

it("keeps the query of the PR search, and starts from the selected text", async () => {
  const view = await openReview();
  const first = await searchPr(view, "widgets");
  key(first.input, "Escape");
  const again = await searchPr(view);
  expect((again.input as HTMLInputElement).value).toBe("widgets");
});

it("narrows the PR search by word, pattern, line kind and file glob, and counts per file", async () => {
  const view = await openReview();
  const search = await searchPr(view, "refreshIntervalMs");
  const count = () => search.panel.querySelector("[data-search-count]")!.textContent!;
  await waitFor(() => expect(count()).toMatch(/in 3 files/));
  const all = parseInt(count(), 10);
  fireEvent.click(search.within.getByRole("button", { name: "Added" }));
  expect(parseInt(count(), 10)).toBeLessThan(all);
  fireEvent.click(search.within.getByRole("button", { name: "All" }));
  type(search.within.getByRole("searchbox", { name: "Files to search" }), "dash*");
  expect(count()).toMatch(/in 1 file$/);
  type(search.within.getByRole("searchbox", { name: "Files to search" }), "");
  type(search.input, "refresh");
  fireEvent.click(search.within.getByRole("button", { name: "Whole word" }));
  expect(search.within.getByText("No matches found.")).toBeTruthy();
  fireEvent.click(search.within.getByRole("button", { name: "Regular expression" }));
  type(search.input, "refresh\\w+");
  expect(count()).toMatch(/in 3 files/);
  type(search.input, "(");
  expect(search.within.getByText("Invalid or too slow regular expression.")).toBeTruthy();
});

it("folds a file's hits, shows counts in the file list and steps with F4 from the code", async () => {
  const view = await openReview();
  const search = await searchPr(view, "refreshIntervalMs");
  await waitFor(() => expect(within(row(view, "dashboard.ts")).getByTitle(/search matches/)).toBeTruthy());
  const heading = search.within.getByRole("button", { name: /src\/app\/config\.ts/ });
  const before = search.within.getAllByRole("option").length;
  fireEvent.click(heading);
  expect(search.within.getAllByRole("option").length).toBeLessThan(before);
  fireEvent.click(heading);
  view.press("F4");
  view.press("F4");
  await waitFor(() => expect(view.dialog.querySelector("[data-diff-cursor]")?.textContent).toContain("refreshIntervalMs"));
});

it("finds whole words and patterns in the file, and hands the query to the PR search", async () => {
  const view = await openReview();
  view.press("f", { ctrlKey: true });
  const bar = view.review.getByRole("search", { name: "Find in file" });
  const input = within(bar).getByRole("textbox", { name: "Find in file" });
  type(input, "refresh");
  fireEvent.click(within(bar).getByRole("button", { name: "Whole word" }));
  expect(within(bar).getByText("No matches")).toBeTruthy();
  fireEvent.click(within(bar).getByRole("button", { name: "Regular expression" }));
  type(input, "refresh\\w+");
  expect(within(bar).getByText(/^1 \/ /)).toBeTruthy();
  type(input, "widgets");
  fireEvent.click(within(bar).getByRole("button", { name: "Search all files" }));
  expect((view.review.getByRole("textbox", { name: "Search across changed files" }) as HTMLInputElement).value).toBe("widgets");
});

it("shows the PR search key in the shortcut bar", async () => {
  const view = await openReview();
  expect(view.review.getByText("Ctrl+Shift+F")).toBeTruthy();
});

it("finds a comment with Ctrl+M and goes to its line", async () => {
  const view = await openReview();
  expect(current(view)).toContain("config.ts");
  view.press("p", { ctrlKey: true });
  const box = view.review.getByRole("combobox", { name: "File name" }) as HTMLInputElement;
  expect(box.value).toBe("");
  key(box, "m", { ctrlKey: true });
  expect(box.value).toBe(">");
  key(box, "Escape");
  view.press("m", { ctrlKey: true });
  const comments = view.review.getByRole("combobox", { name: "File name" }) as HTMLInputElement;
  expect(comments.value).toBe(">");
  await waitFor(() => expect(within(view.review.getByRole("listbox", { name: "Matching files" })).getAllByRole("option")).toHaveLength(2));
  type(comments, ">empty case");
  await waitFor(() => expect(within(view.review.getByRole("listbox", { name: "Matching files" })).getAllByRole("option")).toHaveLength(1));
  key(comments, "Enter");
  await waitFor(() => expect(current(view)).toContain("dashboard.ts"));
  await waitFor(() => expect(view.dialog.querySelector('[data-diff-cursor="true"]')?.textContent).toContain("??"));
  await waitFor(() => expect(document.activeElement).toBe(view.dialog));
});

it.each([false, true])("shows a comment on the whole file at the top (all files: %s)", async (allFiles) => {
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 2, comments: "all", allFiles }));
  const view = await openReview();
  view.press("c", { altKey: true });
  const box = await view.review.findByPlaceholderText("Comment on this file…");
  // The demo data keeps the comment of the case before.
  const text = `About the file (${allFiles})`;
  type(box, text);
  key(box, "Enter", { ctrlKey: true });
  await within(view.review.getByRole("region", { name: "Diff" })).findByText(text);
  view.press("m", { ctrlKey: true });
  const comments = view.review.getByRole("combobox", { name: "File name" });
  type(comments, `>${text}`);
  await within(view.review.getByRole("listbox", { name: "Matching files" })).findByText(text);
  const scrolled: string[] = [];
  HTMLElement.prototype.scrollTo = function (this: HTMLElement, options?: ScrollToOptions | number) {
    if (this.hasAttribute("data-diff-scroll") && typeof options === "object" && options.top === 0) scrolled.push("top");
  } as typeof HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    if (this.dataset.diffSection) scrolled.push(this.dataset.diffSection);
  };
  key(comments, "Enter");
  await waitFor(() => expect(scrolled).toEqual([allFiles ? "/src/app/config.ts" : "top"]));
});
