import { expect, it } from "vitest";
import {
  addPullRequestLabel,
  addPullRequestReviewer,
  getPullRequestReview,
  removePullRequestLabel,
  removePullRequestReviewer,
  setPullRequestReviewerRequired,
} from "@/lib/azdoCommands";

it("persists added and removed PR labels in the browser preview", async () => {
  const pr = { projectId: "platform", repositoryId: "azdo-dashboard", pullRequestId: 87_001 };
  const { labels } = await getPullRequestReview(pr);
  const removed = labels[0];
  await removePullRequestLabel({ ...pr, labelId: removed.id });
  const added = await addPullRequestLabel({ ...pr, name: "QA" });
  const updated = await getPullRequestReview(pr);

  expect(updated.labels).not.toContainEqual(removed);
  expect(updated.labels).toContainEqual(added);
  const other = await getPullRequestReview({ ...pr, pullRequestId: 87_002 });
  expect(other.labels).toEqual(labels);
});

it("persists reviewer changes only on the selected PR in the browser preview", async () => {
  const pr = { projectId: "platform", repositoryId: "azdo-dashboard", pullRequestId: 87_003 };
  const reviewerId = "demo-alice";
  await addPullRequestReviewer({ ...pr, reviewerId });
  const added = (await getPullRequestReview(pr)).reviewers.find((reviewer) => reviewer.id === reviewerId);
  expect(added).toMatchObject({ displayName: "Alice Johnson", isRequired: false });

  await setPullRequestReviewerRequired({ ...pr, reviewerId, isRequired: true });
  expect((await getPullRequestReview(pr)).reviewers.find((reviewer) => reviewer.id === reviewerId))
    .toMatchObject({ isRequired: true });
  const other = await getPullRequestReview({ ...pr, pullRequestId: 87_004 });
  expect(other.reviewers.some((reviewer) => reviewer.id === reviewerId)).toBe(false);

  await removePullRequestReviewer({ ...pr, reviewerId });
  expect((await getPullRequestReview(pr)).reviewers.some((reviewer) => reviewer.id === reviewerId)).toBe(false);
});
