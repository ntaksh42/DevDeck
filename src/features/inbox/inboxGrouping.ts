import { useCallback, useState } from "react";
import { readStoredJson, storageKey, writeStoredJson } from "@/lib/storage";
import { isPipelineItem, isWorkItemItem, type InboxEntry, type InboxTab } from "./inboxPresentation";

export type InboxGroupBy = "kind" | "none";

export type InboxSectionKey = "waiting" | "mentions" | "pipelines" | "replies" | "assigned" | "other";

export type InboxSectionDef = {
  key: InboxSectionKey;
  label: string;
  barClass: string;
  textClass: string;
  badgeClass: string;
  kinds: readonly string[];
};

/** Sections in triage order: overdue reminders and mentions first, then failures, replies and assignments. */
export const INBOX_SECTIONS: readonly InboxSectionDef[] = [
  {
    key: "waiting",
    label: "Waiting",
    barClass: "border-l-rose-500",
    textClass: "text-rose-700 dark:text-rose-300",
    badgeClass: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
    kinds: ["pr_waiting", "wi_waiting"],
  },
  {
    key: "mentions",
    label: "Mentions",
    barClass: "border-l-amber-500",
    textClass: "text-amber-700 dark:text-amber-300",
    badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
    kinds: ["pr_mention", "pr_group_mention", "wi_mention"],
  },
  {
    key: "pipelines",
    label: "Failed pipelines",
    barClass: "border-l-red-500",
    textClass: "text-red-700 dark:text-red-300",
    badgeClass: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
    kinds: ["pipeline_failed"],
  },
  {
    key: "replies",
    label: "Replies",
    barClass: "border-l-sky-500",
    textClass: "text-sky-700 dark:text-sky-300",
    badgeClass: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
    kinds: ["pr_reply", "wi_reply"],
  },
  {
    key: "assigned",
    label: "Assigned",
    barClass: "border-l-emerald-500",
    textClass: "text-emerald-700 dark:text-emerald-300",
    badgeClass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    kinds: ["pr_review_request", "wi_assigned"],
  },
  {
    key: "other",
    label: "Other",
    barClass: "border-l-slate-400",
    textClass: "text-muted-foreground",
    badgeClass: "bg-muted text-muted-foreground",
    kinds: [],
  },
];

const SECTION_BY_KEY = new Map<InboxSectionKey, InboxSectionDef>(INBOX_SECTIONS.map((s) => [s.key, s]));
const SECTION_BY_KIND = new Map<string, InboxSectionDef>();
for (const section of INBOX_SECTIONS) {
  for (const kind of section.kinds) SECTION_BY_KIND.set(kind, section);
}
const OTHER_SECTION = SECTION_BY_KEY.get("other")!;

export function inboxSectionOf(item: Pick<InboxEntry, "kind">): InboxSectionDef {
  return SECTION_BY_KIND.get(item.kind) ?? OTHER_SECTION;
}

export function inboxSectionDef(key: InboxSectionKey): InboxSectionDef {
  return SECTION_BY_KEY.get(key) ?? OTHER_SECTION;
}

/** Short muted summary shown on a collapsed header. */
export function inboxSectionPreview(items: readonly InboxEntry[]): string {
  const shown = items.slice(0, 2).map((item) =>
    isPipelineItem(item)
      ? `${item.title} ${item.snippet ?? ""}`.trim()
      : `${isWorkItemItem(item) ? "#" : "!"}${item.subjectId} ${item.title}`.trim(),
  );
  const rest = items.length - shown.length;
  return `${shown.join(" · ")}${rest > 0 ? ` (+${rest})` : ""}`;
}

export type InboxDisplayRow =
  | { kind: "header"; key: InboxSectionKey; label: string; count: number; preview: string }
  | { kind: "item"; entry: InboxEntry; entryIndex: number };

export function inboxDisplayRowKey(row: InboxDisplayRow): string {
  return row.kind === "header" ? `group:${row.key}` : String(row.entry.id);
}

/**
 * Turns entries (already filtered & sorted) into display rows with collapsible
 * kind headers. When grouping is on, collapsed sections keep only their header
 * and omit their entries from `orderedEntries` so keyboard navigation moves
 * cleanly across visible items.
 */
export function buildInboxDisplayRows(
  entries: readonly InboxEntry[],
  grouped: boolean,
  collapsed: ReadonlySet<InboxSectionKey>,
): {
  displayRows: InboxDisplayRow[];
  orderedEntries: InboxEntry[];
  entryDisplayIndex: number[];
} {
  if (!grouped) {
    const orderedEntries = [...entries];
    return {
      displayRows: orderedEntries.map((entry, entryIndex) => ({ kind: "item", entry, entryIndex })),
      orderedEntries,
      entryDisplayIndex: orderedEntries.map((_, i) => i),
    };
  }

  const buckets = new Map<InboxSectionKey, InboxEntry[]>();
  for (const entry of entries) {
    const key = inboxSectionOf(entry).key;
    const list = buckets.get(key);
    if (list) list.push(entry);
    else buckets.set(key, [entry]);
  }

  const displayRows: InboxDisplayRow[] = [];
  const orderedEntries: InboxEntry[] = [];
  const entryDisplayIndex: number[] = [];

  for (const section of INBOX_SECTIONS) {
    const groupEntries = buckets.get(section.key);
    if (!groupEntries || groupEntries.length === 0) continue;
    const isCollapsed = collapsed.has(section.key);
    displayRows.push({
      kind: "header",
      key: section.key,
      label: section.label,
      count: groupEntries.length,
      preview: isCollapsed ? inboxSectionPreview(groupEntries) : "",
    });
    if (isCollapsed) continue;
    for (const entry of groupEntries) {
      const entryIndex = orderedEntries.length;
      entryDisplayIndex.push(displayRows.length);
      orderedEntries.push(entry);
      displayRows.push({ kind: "item", entry, entryIndex });
    }
  }

  return { displayRows, orderedEntries, entryDisplayIndex };
}

type GroupByByTab = Record<InboxTab, InboxGroupBy>;

const DEFAULT_GROUP_BY: GroupByByTab = {
  open: "kind",
  snoozed: "none",
  done: "none",
};

const GROUP_BY_STORAGE_KEY = storageKey("azdodeck:inbox:groupBy", 1);
const COLLAPSED_STORAGE_KEY = storageKey("azdodeck:inbox:collapsed", 1);

function parseGroupByByTab(raw: unknown): GroupByByTab | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Partial<Record<InboxTab, unknown>>;
  const pick = (tab: InboxTab): InboxGroupBy =>
    record[tab] === "kind" || record[tab] === "none" ? record[tab] : DEFAULT_GROUP_BY[tab];
  return { open: pick("open"), snoozed: pick("snoozed"), done: pick("done") };
}

function parseCollapsed(raw: unknown): InboxSectionKey[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((value): value is InboxSectionKey => typeof value === "string" && SECTION_BY_KEY.has(value as InboxSectionKey));
}

/** Per-tab grouping mode (`kind` default on Open, `none` on Done/Snoozed) and persisted collapsed sections. */
export function useInboxGrouping(tab: InboxTab) {
  const [groupByTab, setGroupByTab] = useState<GroupByByTab>(() =>
    readStoredJson(GROUP_BY_STORAGE_KEY, parseGroupByByTab, DEFAULT_GROUP_BY),
  );
  const [collapsed, setCollapsed] = useState<ReadonlySet<InboxSectionKey>>(
    () => new Set(readStoredJson(COLLAPSED_STORAGE_KEY, parseCollapsed, [])),
  );

  const groupBy = groupByTab[tab];

  const setGroupBy = useCallback((next: InboxGroupBy) => {
    setGroupByTab((prev) => {
      const updated = { ...prev, [tab]: next };
      writeStoredJson(GROUP_BY_STORAGE_KEY, updated);
      return updated;
    });
  }, [tab]);

  const toggleGroupBy = useCallback(() => {
    setGroupByTab((prev) => {
      const next: InboxGroupBy = prev[tab] === "kind" ? "none" : "kind";
      const updated = { ...prev, [tab]: next };
      writeStoredJson(GROUP_BY_STORAGE_KEY, updated);
      return updated;
    });
  }, [tab]);

  const toggleSection = useCallback((key: InboxSectionKey) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      writeStoredJson(COLLAPSED_STORAGE_KEY, [...next]);
      return next;
    });
  }, []);

  return { groupBy, setGroupBy, toggleGroupBy, collapsed, toggleSection };
}
