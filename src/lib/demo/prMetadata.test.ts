import { expect, it } from "vitest";
import { addPullRequestLabel, getPullRequestReview, removePullRequestLabel } from "@/lib/azdoCommands";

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
