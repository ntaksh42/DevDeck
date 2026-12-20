import { describe, expect, it } from "vitest";
import { demoRunWorkItemQuery } from "./workItems";
import { demoBulkBugs, demoBulkFieldValue } from "./workItemsBulk";

describe("demo bulk bugs", () => {
  it("is deterministic and uneven", () => {
    const first = demoBulkBugs().map((i) => [i.id, i.assignedTo]);
    expect(first).toHaveLength(200);
    expect(demoBulkBugs().map((i) => [i.id, i.assignedTo])).toEqual(first);
    const counts = new Map<string | null, number>();
    for (const bug of demoBulkBugs()) counts.set(bug.assignedTo, (counts.get(bug.assignedTo) ?? 0) + 1);
    expect(counts.get(null)).toBeGreaterThan(0);
    expect(Math.max(...counts.values())).toBeGreaterThan(40);
    expect(demoBulkFieldValue(2000, "custom.bugrank")).not.toBeUndefined();
    expect(demoBulkFieldValue(123, "Custom.BugRank")).toBeUndefined();
  });

  it("only answers queries that mention the bug rank field", () => {
    const wiql = "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = 'Bug' AND [Custom.BugRank] <> ''";
    const ranked = demoRunWorkItemQuery({ wiql, extraFields: ["Custom.BugRank"], limit: 500 } as never);
    expect(ranked.length).toBeGreaterThan(100);
    const plain = demoRunWorkItemQuery({ wiql: "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = 'Bug'" } as never);
    expect(plain.every((i) => i.id < 2000)).toBe(true);
  });
});
