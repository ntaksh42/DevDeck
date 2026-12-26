import { fireEvent, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { demoThreadsFor } from "@/lib/demo/prReview";
import { openReview } from "./reviewTestHarness";

it("shows resolved PR conversations and replies alongside file comments and votes", async () => {
  const pr = demoReviewPullRequests()[0];
  const threads = demoThreadsFor(pr.pullRequestId);
  const source = threads.find(thread => thread.filePath)!;
  const comment = source.comments[0];
  threads.push({ ...source, id: 907, filePath: null, rightLine: null, leftLine: null, isResolved: true, status: "fixed",
    comments: [
      { ...comment, id: 1, content: "Overall feedback" },
      { ...comment, id: 2, parentCommentId: 1, content: "Overall reply" },
    ] });
  try {
    const { review } = await openReview();
    fireEvent.click(await review.findByRole("button", { name: /Overview/ }));
    const pane = review.getByRole("region", { name: "Overview" });
    expect(pane.textContent).toContain("Overall feedback");
    fireEvent.click(within(review.getByText("Overall feedback").closest("section")!).getByRole("button", { name: "Expand thread" }));
    expect(pane.textContent).toContain("Overall reply");
    expect(pane.textContent).toContain(comment.content);
    expect(pane.textContent).toContain("Riley Reviewer · Approve");
  } finally {
    threads.pop();
  }
});

it("closes Overview on Escape before hidden overlays opened underneath it", async () => {
  const { review, press } = await openReview();
  press("f", { ctrlKey: true });
  expect(review.getByRole("textbox", { name: "Find in file" })).toBeTruthy();

  fireEvent.click(await review.findByRole("button", { name: /Overview/ }));
  const pane = review.getByRole("region", { name: "Overview" });
  expect(pane).toBeTruthy();

  fireEvent.keyDown(pane, { key: "Escape" });
  expect(review.queryByRole("region", { name: "Overview" })).toBeNull();
  expect(review.getByRole("textbox", { name: "Find in file" })).toBeTruthy();
});
