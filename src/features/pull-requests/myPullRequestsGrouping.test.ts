import { describe, expect, it } from "vitest";
import type { MyCreatedPullRequestSummary } from "@/lib/azdoCommands";
import { buildCreatedRows, compareCreatedGroups, createdGroupOf } from "./myPullRequestsGrouping";

const pr = (pullRequestId: number, extra: Partial<MyCreatedPullRequestSummary> = {}) =>
  ({ pullRequestId, isDraft: false, readyToMerge: false, mergeStatus: null, ciStatus: null, ...extra }) as MyCreatedPullRequestSummary;

describe("My Pull Requests groups", () => {
  it("puts a PR with several conditions in the group the author acts on first", () => {
    expect(createdGroupOf(pr(1, { mergeStatus: "conflicts", readyToMerge: true }))).toBe("fix");
    expect(createdGroupOf(pr(1, { ciStatus: "failed" }))).toBe("fix");
    expect(createdGroupOf(pr(1, { readyToMerge: true }))).toBe("merge");
    expect(createdGroupOf(pr(1, { ciStatus: "in_progress" }))).toBe("ci");
    expect(createdGroupOf(pr(1, { isDraft: true, mergeStatus: "conflicts" }))).toBe("draft");
  });

  it("does not call a PR with unknown state mergeable or broken", () => {
    expect(createdGroupOf(pr(1))).toBe("review");
  });

  it("adds one counted heading per group and maps each PR to its row", () => {
    const prs = [pr(1), pr(2, { ciStatus: "failed" }), pr(3)].sort(compareCreatedGroups);
    const { gridRows, rowOfPr } = buildCreatedRows(prs);
    expect(gridRows.map((row) => (row.kind === "header" ? `${row.group.id}:${row.count}` : row.pr.pullRequestId)))
      .toEqual(["fix:1", 2, "review:2", 1, 3]);
    expect(rowOfPr).toEqual([1, 3, 4]);
  });
});
