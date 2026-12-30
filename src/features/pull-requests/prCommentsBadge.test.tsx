import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { PullRequestReview } from "@/lib/azdoCommands";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { PrReviewHeader } from "./PrReviewHeader";

it("opens the comments of a pull request that has none, so the first can be written", () => {
  const pr = demoReviewPullRequests()[0];
  const review = { ...pr, threads: [], reviewers: [], labels: [] } as unknown as PullRequestReview;
  const onToggle = vi.fn();
  render(<PrReviewHeader selectedPr={pr} review={review} onToggleComments={onToggle} />);
  const badge = screen.getByRole("button", { name: "No comments" });
  expect(badge.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(badge);
  expect(onToggle).toHaveBeenCalledOnce();
});
