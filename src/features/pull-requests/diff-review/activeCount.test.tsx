import { waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { PullRequestReview } from "@/lib/azdoCommands";
import { openReview } from "./reviewTestHarness";

const edit = vi.hoisted(() => ({ review: (review: PullRequestReview) => review }));
vi.mock("@/lib/azdoCommands", async (original) => {
  const commands = await original<typeof import("@/lib/azdoCommands")>();
  return { ...commands, getPullRequestReview: async (...args: Parameters<typeof commands.getPullRequestReview>) => edit.review(await commands.getPullRequestReview(...args)) };
});

it("leaves threads with only system comments out of the active comment count", async () => {
  edit.review = (review) => {
    const thread = review.threads.find((item) => item.filePath && !item.isResolved)!;
    const system = { ...thread, id: 900, comments: thread.comments.map((comment) => ({ ...comment, isSystem: true })) };
    return { ...review, threads: [thread, system] };
  };
  const { review } = await openReview();
  const button = review.getByTitle(/Go to the next active/);
  await waitFor(() => expect(button.textContent).toBe("1 active comment →"));
});
