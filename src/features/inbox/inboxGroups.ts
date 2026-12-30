import { GROUP_ACCENTS, type GroupAccent } from "@/components/groupAccents";
import type { InboxItem } from "@/lib/azdoCommands";
import { isAssignmentItem, isWorkItemItem, type InboxEntry, type InboxGroup, type InboxTab } from "./inboxPresentation";

/** The headings of the open list, in order. Failed pipelines have no filter of their own. */
export type InboxSection = Exclude<InboxGroup, "all"> | "failed";

export const INBOX_SECTIONS: { id: InboxSection; label: string; reason: string; accent: GroupAccent }[] = [
  { id: "mention", label: "Mention", reason: "Someone wrote to you: a mention or a reply", accent: GROUP_ACCENTS.amber },
  { id: "assign", label: "Assign", reason: "Work items newly assigned to you", accent: GROUP_ACCENTS.green },
  { id: "review", label: "Review", reason: "Pull requests that ask for your review", accent: GROUP_ACCENTS.sky },
  { id: "failed", label: "Failed", reason: "Watched pipelines whose newest run failed", accent: GROUP_ACCENTS.red },
];

const SECTION_OF_KIND: Record<string, InboxSection> = {
  wi_assigned: "assign",
  pr_review_request: "review",
  // No longer created, but its finished rows stay in the Done list.
  pr_returned: "review",
  pipeline_failed: "failed",
};

/** The stored items a row stands for: the one it shows first, then those folded into it. */
export function entryItems({ also = [], ...item }: InboxEntry): InboxItem[] {
  return [item, ...also];
}

/** Names a row. A comment that arrives later joins the row without changing this, so the selection and what is being written stay. */
export function rowIdOf(entry: InboxEntry): number {
  return Math.min(...entryItems(entry).map((item) => item.id));
}

/** Names what is written to in the preview. A work item has one discussion, so its first mention does not make it another. */
export function conversationKeyOf(entry: InboxEntry): number {
  return isWorkItemItem(entry) ? rowIdOf(entry) : entry.id;
}

/** The review request or assignment a row stands for, alone or with comments. */
export function assignmentOf(entry: InboxEntry): InboxItem | undefined {
  return entryItems(entry).find(isAssignmentItem);
}

export function inboxSectionOf(entry: InboxEntry): InboxSection {
  return SECTION_OF_KIND[(assignmentOf(entry) ?? entry).kind] ?? "mention";
}

export function matchesInboxGroup(entry: InboxEntry, group: InboxGroup): boolean {
  return group === "all" || inboxSectionOf(entry) === group;
}

/** One row for items on the same pull request or work item: the conversation that has waited longest is shown first, being what can be answered. */
export function joinInboxItems(items: InboxItem[]): InboxEntry {
  if (items.length === 1) return items[0];
  const [lead, ...also] = [...items].sort((a, b) => Number(isAssignmentItem(a)) - Number(isAssignmentItem(b)) || a.id - b.id);
  return { ...lead, also };
}

const subjectKey = (item: InboxItem) =>
  [item.organizationId, isWorkItemItem(item) ? "wi" : "pr", item.repositoryId, item.subjectId].join("\n");

/**
 * Folds the comments on a pull request (work item) into the row that asks for
 * its review (that assigns it), so one thing to do is one row. Without such a
 * row each conversation keeps its own. `inbox_counts` in the backend counts the same way.
 */
export function foldInboxItems(items: InboxItem[]): InboxEntry[] {
  const assigned = new Set(items.filter(isAssignmentItem).map(subjectKey));
  if (assigned.size === 0) return items;
  const together = new Map<string, InboxItem[]>();
  for (const item of items) {
    const key = subjectKey(item);
    if (assigned.has(key)) together.set(key, [...(together.get(key) ?? []), item]);
  }
  // The row stands where its newest item does.
  return items.flatMap((item) => {
    const joined = together.get(subjectKey(item));
    if (!joined) return [item];
    return joined[0] === item ? [joinInboxItems(joined)] : [];
  });
}

const RANK = new Map(INBOX_SECTIONS.map((section, index) => [section.id, index]));

/** The open list goes heading by heading; inside one the rows keep their order. */
export function orderInboxEntries(entries: InboxEntry[], tab: InboxTab): InboxEntry[] {
  if (tab !== "open") return entries;
  const rank = (entry: InboxEntry) => RANK.get(inboxSectionOf(entry)) ?? 0;
  return [...entries].sort((a, b) => rank(a) - rank(b));
}

export type InboxListRow =
  | { kind: "heading"; section: (typeof INBOX_SECTIONS)[number]; count: number }
  | { kind: "entry"; entry: InboxEntry; index: number };

/** The rows drawn, with a heading before each section when `headings` is set. `entries` must be in section order then. */
export function buildInboxRows(entries: InboxEntry[], headings: boolean): {
  rows: InboxListRow[];
  /** Position of `entries[i]` in `rows`. */
  rowOf: number[];
} {
  const rows: InboxListRow[] = [];
  const rowOf: number[] = [];
  let heading: Extract<InboxListRow, { kind: "heading" }> | null = null;
  entries.forEach((entry, index) => {
    const section = headings ? inboxSectionOf(entry) : null;
    if (section && heading?.section.id !== section) {
      heading = { kind: "heading", section: INBOX_SECTIONS[RANK.get(section) ?? 0], count: 0 };
      rows.push(heading);
    }
    if (heading) heading.count += 1;
    rowOf[index] = rows.length;
    rows.push({ kind: "entry", entry, index });
  });
  return { rows, rowOf };
}
