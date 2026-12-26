import { fireEvent, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { SHOWCASE_PR } from "@/lib/demo/prDiffShowcase";
import { splitSuggestions } from "../suggestions";
import { openReview } from "./reviewTestHarness";

const open = (path: string) => openReview(path, demoReviewPullRequests().find((pr) => pr.pullRequestId === SHOWCASE_PR)!);

function select(dialog: HTMLElement, from: number, to: number) {
  const cell = (index: number) => dialog.querySelector(`[data-diff-side="right"] [data-diff-code-line="${index}"]`)!;
  const range = document.createRange();
  range.setStart(cell(from), 0);
  range.setEnd(cell(to), cell(to).childNodes.length);
  // jsdom puts no line break between rows, unlike a browser.
  const text = Array.from({ length: to - from + 1 }, (_, at) => cell(from + at).textContent).join("\n");
  range.toString = () => text;
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  selection.toString = () => text;
  return () => { selection.removeAllRanges(); Reflect.deleteProperty(selection, "toString"); };
}

it("searches a selection as it reads, and carries the options over to the search of all files", async () => {
  const { dialog, press, review } = await open("/mobile/checkout/cart.ts");
  press("f", { ctrlKey: true });
  const find = () => review.getByRole<HTMLInputElement>("textbox", { name: "Find in file" });
  fireEvent.click(review.getByRole("button", { name: "Regular expression" }));
  fireEvent.change(find(), { target: { value: "log\\.i.fo" } });
  expect(review.getByText("1 / 1")).toBeTruthy();

  // Several lines match nothing, so the search stays as it was.
  let done = select(dialog, 1, 2);
  press("f", { ctrlKey: true });
  done();
  expect(find().value).toBe("log\\.i.fo");

  fireEvent.click(review.getByText("Search all files"));
  await waitFor(() => expect(dialog.querySelector("[data-search-count]")?.textContent).toBe("1 in 1 file"));
  fireEvent.keyDown(review.getByLabelText("Search across changed files"), { key: "Escape" });

  done = select(dialog, 1, 1);
  press("f", { ctrlKey: true });
  done();
  expect(find().value).toBe('import { log } from "./log";');
  expect(review.getByRole("button", { name: "Regular expression" }).getAttribute("aria-pressed")).toBe("false");
});

it("reads back a suggestion for lines that hold a code block", () => {
  const code = "```ts\nrun();\n```";
  expect(splitSuggestions(`\`\`\`\`suggestion\n${code}\n\`\`\`\`\n`)).toEqual([{ kind: "suggestion", text: code }]);
});
