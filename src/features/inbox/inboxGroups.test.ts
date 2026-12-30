import { describe, expect, it } from "vitest";
import type { InboxItem } from "@/lib/azdoCommands";
import { demoListInboxItems } from "@/lib/demo/actionInbox";
import { buildInboxRows, entryItems, foldInboxItems, inboxSectionOf, matchesInboxGroup, orderInboxEntries } from "./inboxGroups";
import { startStateFor } from "./useInboxStart";

const base = demoListInboxItems()[0];
let nextId = 1;
const item = (kind: string, subjectId: number, overrides: Partial<InboxItem> = {}): InboxItem =>
  ({ ...base, id: nextId++, kind, subjectId, repositoryId: kind.startsWith("pr_") ? "repo" : "", ...overrides });

describe("Inbox sections", () => {
  it("knows three groups, and lists failed pipelines under All only", () => {
    const sections = ["pr_mention", "pr_group_mention", "pr_reply", "pr_waiting", "wi_mention", "wi_reply", "wi_waiting"]
      .map((kind) => inboxSectionOf(item(kind, 1)));
    expect(new Set(sections)).toEqual(new Set(["mention"]));
    expect(inboxSectionOf(item("wi_assigned", 1))).toBe("assign");
    expect(inboxSectionOf(item("pr_review_request", 1))).toBe("review");
    const failed = item("pipeline_failed", 1);
    expect((["all", "mention", "assign", "review"] as const).filter((group) => matchesInboxGroup(failed, group))).toEqual(["all"]);
  });

  it("puts a heading before each section and maps rows back to entries", () => {
    const entries = orderInboxEntries([item("pr_review_request", 1), item("pr_reply", 2), item("wi_assigned", 3), item("wi_mention", 4)], "open");
    expect(entries.map((entry) => entry.subjectId)).toEqual([2, 4, 3, 1]);
    const { rows, rowOf } = buildInboxRows(entries, true);
    expect(rows.map((row) => (row.kind === "heading" ? `${row.section.label} ${row.count}` : row.entry.subjectId)))
      .toEqual(["Mention 2", 2, 4, "Assign 1", 3, "Review 1", 1]);
    expect(rowOf).toEqual([1, 2, 4, 6]);
    expect(buildInboxRows(entries, false).rows).toHaveLength(4);
  });
});

describe("folding", () => {
  it("makes one Review row of a review request and the comments on its pull request", () => {
    const older = item("pr_mention", 7);
    const reply = item("pr_reply", 7);
    const request = item("pr_review_request", 7);
    const [entry, ...others] = foldInboxItems([reply, older, request]);
    expect(others).toEqual([]);
    // The conversation that has waited longest is shown and answered first.
    expect(entry.id).toBe(older.id);
    expect(entryItems(entry)).toEqual([older, reply, request]);
    expect(inboxSectionOf(entry)).toBe("review");
  });

  it("keeps apart conversations without a request, other repositories, and a work item with the same number", () => {
    const items = [
      item("pr_mention", 7),
      item("pr_reply", 7),
      item("pr_review_request", 7, { repositoryId: "other" }),
      item("wi_assigned", 7),
    ];
    expect(foldInboxItems(items)).toEqual(items);
  });
});

it("starts work only from a state before it, to one the type has", () => {
  expect(startStateFor("New", ["New", "Active", "Closed"])).toBe("Active");
  expect(startStateFor("To Do", ["To Do", "Doing", "Done"])).toBe("Doing");
  expect(startStateFor("Active", ["New", "Active", "Closed"])).toBeNull();
  expect(startStateFor("New", ["New", "Investigating", "Closed"])).toBeNull();
});
