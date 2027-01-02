import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { demoThreadsFor } from "@/lib/demo/prReview";
import type { PrThread, PullRequestReview } from "@/lib/azdoCommands";
import type { usePrReviewActions } from "../usePrReviewActions";
import { PrCommentsPanel } from "./PrCommentsPanel";

vi.mock("../PrLinkedWorkItems", () => ({
  PrLinkedWorkItems: () => <div data-testid="linked-wi">Linked WI #42</div>,
}));

const pr = demoReviewPullRequests()[0];
const sample = demoThreadsFor(pr.pullRequestId)[0];
const generalActive: PrThread = {
  ...sample,
  id: 1,
  filePath: null,
  isResolved: false,
  comments: [{ ...sample.comments[0], id: 1, isSystem: false, author: "Alice", content: "General active note" }],
};
const generalResolved: PrThread = {
  ...sample,
  id: 2,
  filePath: null,
  isResolved: true,
  comments: [{ ...sample.comments[0], id: 2, isSystem: false, author: "Bob", content: "Already done" }],
};
const fileThread: PrThread = {
  ...sample,
  id: 3,
  filePath: "/src/app.ts",
  isResolved: false,
  comments: [{ ...sample.comments[0], id: 3, isSystem: false, author: "Carol", content: "Line note" }],
};

it("shows description, linked work items, and filters PR-wide comments with keyboard shortcuts", () => {
  const onClose = vi.fn();
  const parentKey = vi.fn();
  const review = { description: "PR summary body", reviewers: [], threads: [] } as unknown as PullRequestReview;
  const actions = { commentMutation: { mutateAsync: vi.fn() } } as unknown as ReturnType<typeof usePrReviewActions>;

  render(
    <QueryClientProvider client={new QueryClient()}>
      <div onKeyDown={parentKey}>
        <PrCommentsPanel
          pr={pr}
          review={review}
          threads={[generalActive, generalResolved, fileThread]}
          actions={actions}
          renderThread={(thread) => <div>{thread.comments[0]?.content}</div>}
          onClose={onClose}
        />
      </div>
    </QueryClientProvider>,
  );

  const panel = screen.getByRole("complementary", { name: "PR comments" });
  expect(document.activeElement).toBe(panel);
  expect(screen.getByText("PR summary body")).toBeTruthy();
  expect(screen.getByTestId("linked-wi")).toBeTruthy();
  expect(screen.getByText("General active note")).toBeTruthy();
  expect(screen.getByText("Already done")).toBeTruthy();
  expect(screen.queryByText("Line note")).toBeNull();

  fireEvent.keyDown(panel, { key: "j" });
  expect(parentKey).not.toHaveBeenCalled();

  fireEvent.keyDown(panel, { key: "f" });
  const filter = screen.getByRole("searchbox", { name: "Filter PR comments" });
  expect(document.activeElement).toBe(filter);
  fireEvent.change(filter, { target: { value: "active" } });
  expect(screen.getByText("General active note")).toBeTruthy();
  expect(screen.queryByText("Already done")).toBeNull();

  fireEvent.keyDown(panel, { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
});

it("closes on Alt+M instead of focusing the comment composer, and ignores Shift+F", () => {
  const onClose = vi.fn();
  const review = { description: "PR summary body", reviewers: [], threads: [] } as unknown as PullRequestReview;
  const actions = { commentMutation: { mutateAsync: vi.fn() } } as unknown as ReturnType<typeof usePrReviewActions>;

  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrCommentsPanel
        pr={pr}
        review={review}
        threads={[generalActive]}
        actions={actions}
        renderThread={(thread) => <div>{thread.comments[0]?.content}</div>}
        onClose={onClose}
      />
    </QueryClientProvider>,
  );

  const panel = screen.getByRole("complementary", { name: "PR comments" });
  expect(document.activeElement).toBe(panel);

  fireEvent.keyDown(panel, { key: "F", shiftKey: true });
  expect(document.activeElement).toBe(panel);

  fireEvent.keyDown(panel, { key: "m", altKey: true });
  expect(onClose).toHaveBeenCalledOnce();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("passes a return-focus callback to renderThread that focuses the panel again", async () => {
  const review = { description: "PR summary body", reviewers: [], threads: [] } as unknown as PullRequestReview;
  const actions = { commentMutation: { mutateAsync: vi.fn() } } as unknown as ReturnType<typeof usePrReviewActions>;
  let returnFocus: (() => void) | undefined;

  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrCommentsPanel
        pr={pr}
        review={review}
        threads={[generalActive]}
        actions={actions}
        renderThread={(thread, onReturn) => {
          returnFocus = onReturn;
          return <button type="button">{thread.comments[0]?.content}</button>;
        }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );

  const panel = screen.getByRole("complementary", { name: "PR comments" });
  const btn = screen.getByRole("button", { name: "General active note" });
  btn.focus();
  returnFocus?.();
  await new Promise((resolve) => window.setTimeout(resolve, 10));
  expect(document.activeElement).toBe(panel);
});
