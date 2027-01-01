import type { MyCreatedPullRequestSummary } from "@/lib/azdoCommands";
import { createdNextAction } from "./nextAction";

export type CreatedGroup = "fix" | "merge" | "ci" | "review" | "draft";

/** Groups in display order: what the author has to do comes first. */
export const CREATED_GROUPS: {
  id: CreatedGroup;
  label: string;
  /** Why a pull request lands here, shown on hover. */
  reason: string;
  className: string;
}[] = [
  {
    id: "fix",
    label: "Needs your fix",
    reason: "Merge conflicts or a failed CI check",
    className: "border-l-destructive text-destructive",
  },
  {
    id: "merge",
    label: "Ready to merge",
    reason: "Every required reviewer and branch policy is satisfied",
    className: "border-l-success text-success",
  },
  {
    id: "ci",
    label: "CI running",
    reason: "No conflicts or failures so far; a check is still running",
    className: "border-l-info text-info",
  },
  {
    id: "review",
    label: "In review",
    reason: "No known conflict or CI failure, and not ready to merge yet",
    className: "border-l-warning text-warning",
  },
  {
    id: "draft",
    label: "Drafts",
    reason: "Not published for review",
    className: "border-l-muted-foreground/40 text-muted-foreground",
  },
];

type GroupInput = Parameters<typeof createdNextAction>[0];

export function createdGroupOf(pr: GroupInput): CreatedGroup {
  switch (createdNextAction(pr)) {
    case "draft":
      return "draft";
    case "conflict":
    case "ciFailed":
      return "fix";
    case "readyToMerge":
      return "merge";
    default:
      return pr.ciStatus === "in_progress" ? "ci" : "review";
  }
}

const RANK = new Map(CREATED_GROUPS.map((group, index) => [group.id, index]));

export function compareCreatedGroups(a: GroupInput, b: GroupInput): number {
  return (RANK.get(createdGroupOf(a)) ?? 0) - (RANK.get(createdGroupOf(b)) ?? 0);
}

export type CreatedGridRow =
  | { kind: "header"; group: (typeof CREATED_GROUPS)[number]; count: number }
  | { kind: "pr"; pr: MyCreatedPullRequestSummary; index: number };

/** Puts a heading before each group. `prs` must already be in group order. */
export function buildCreatedRows(prs: readonly MyCreatedPullRequestSummary[]): {
  gridRows: CreatedGridRow[];
  /** Position of `prs[i]` in `gridRows`. */
  rowOfPr: number[];
} {
  const gridRows: CreatedGridRow[] = [];
  const rowOfPr: number[] = [];
  let header: Extract<CreatedGridRow, { kind: "header" }> | null = null;
  prs.forEach((pr, index) => {
    const id = createdGroupOf(pr);
    if (header?.group.id !== id) {
      header = { kind: "header", group: CREATED_GROUPS[RANK.get(id) ?? 0], count: 0 };
      gridRows.push(header);
    }
    header.count += 1;
    rowOfPr[index] = gridRows.length;
    gridRows.push({ kind: "pr", pr, index });
  });
  return { gridRows, rowOfPr };
}
