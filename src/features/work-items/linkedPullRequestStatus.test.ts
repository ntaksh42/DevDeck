import { describe, expect, it } from "vitest";
import type { LinkedPullRequestStatus } from "@/lib/azdoCommands";
import { ownVoteBadge, prDetailParts, prStatusLabel, rowOpenComments, rowPrBadge } from "./linkedPullRequestStatus";

function pr(overrides: Partial<LinkedPullRequestStatus> = {}): LinkedPullRequestStatus {
  return {
    pullRequestId: 1,
    title: "Fix",
    status: "active",
    isDraft: false,
    closedDate: null,
    targetBranch: "main",
    approvals: 0,
    reviewerCount: 2,
    approved: false,
    changesRequested: false,
    hasConflicts: false,
    ciStatus: "none",
    openCommentCount: 0,
    myVoteLabel: null,
    ...overrides,
  };
}

const approved = { approvals: 2, approved: true };
const merged = { status: "completed", ...approved };

describe("rowPrBadge", () => {
  it.each([
    ["CI failed", { ciStatus: "failed", ...approved }],
    ["Conflicts", { hasConflicts: true, ...approved }],
    ["Changes requested", { changesRequested: true }],
    ["In review", { approvals: 1 }],
    ["Draft", { isDraft: true }],
    ["Approved", approved],
    ["Merged", merged],
  ])("shows %s", (label, overrides) => {
    expect(rowPrBadge([pr(overrides)])?.label).toBe(label);
  });

  it("shows the pull request that still blocks the item, not the merged one", () => {
    const badge = rowPrBadge([
      pr({ pullRequestId: 3, ...merged }),
      pr({ pullRequestId: 2, ...approved }),
      pr({ pullRequestId: 1 }),
    ]);
    expect(badge).toMatchObject({ label: "In review", pr: { pullRequestId: 1 } });
  });

  it("shows nothing when every pull request was abandoned", () => {
    expect(rowPrBadge([pr({ status: "abandoned" })])).toBeNull();
  });
});

describe("rowOpenComments", () => {
  it("adds up the open pull requests only", () => {
    const prs = [pr({ openCommentCount: 2 }), pr({ openCommentCount: 3 }), pr({ ...merged, openCommentCount: 7 })];
    expect(rowOpenComments(prs)).toBe(5);
  });

  it("gives no partial count", () => {
    expect(rowOpenComments([pr({ openCommentCount: 2 }), pr({ openCommentCount: null })])).toBe(0);
  });
});

describe("prDetailParts", () => {
  const text = (overrides: Partial<LinkedPullRequestStatus>) =>
    prDetailParts(pr(overrides)).map((part) => part.text);

  it("lists what an open pull request waits for, blockers first", () => {
    expect(text({ ciStatus: "failed", hasConflicts: true, approvals: 1, openCommentCount: 3 })).toEqual([
      "✕ CI failed",
      "✕ Conflicts",
      "1/2 approved",
      "3 open comments",
      "→ main",
    ]);
  });

  it("leaves out what is unknown", () => {
    expect(text({ ciStatus: null, openCommentCount: null, reviewerCount: 0 })).toEqual([
      "No reviewers",
      "→ main",
    ]);
  });

  it("says when a closed pull request was merged", () => {
    const closedDate = new Date(Date.now() - 2 * 86_400_000).toISOString();
    expect(text({ ...merged, closedDate })).toEqual(["Merged 2d ago", "→ main"]);
    expect(prStatusLabel(pr(merged))).toBe("Completed");
  });
});

describe("ownVoteBadge", () => {
  it("names the vote, and stays silent when the user is not a reviewer", () => {
    expect(ownVoteBadge(null, true)).toBeNull();
    expect(ownVoteBadge("Approved", true)?.label).toBe("✓ You approved");
    expect(ownVoteBadge("Waiting", true)?.label).toBe("You: Waiting");
  });

  it("only stresses a missing vote while the pull request is open", () => {
    expect(ownVoteBadge("No Vote", true)?.className).toBe("text-warning");
    expect(ownVoteBadge("No Vote", false)?.className).toBe("text-muted-foreground");
  });
});
