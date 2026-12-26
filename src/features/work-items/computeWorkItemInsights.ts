import type { WorkItemSummary } from "@/lib/azdoCommands";

/**
 * Pure aggregation behind the Work Item View "Insights" layout. An axis is
 * either a built-in column of the summary or any Azure DevOps field the view
 * already loads as an extra column (so user-defined fields such as a bug rank
 * can be aggregated too).
 */
export type InsightsAxis =
  | { kind: "builtin"; id: BuiltinAxisId }
  | { kind: "field"; referenceName: string };

export type BuiltinAxisId = "assignedTo" | "state" | "workItemType" | "project" | "tags";

export const BUILTIN_AXES: { id: BuiltinAxisId; label: string }[] = [
  { id: "assignedTo", label: "Assignee" },
  { id: "state", label: "State" },
  { id: "workItemType", label: "Type" },
  { id: "project", label: "Project" },
  { id: "tags", label: "Tags" },
];

// Axis values are trimmed and blank tags are discarded, so no real value uses this key.
export const EMPTY_KEY = "";

export function insightLabel(key: string): string {
  return key === EMPTY_KEY ? "(empty)" : key;
}

export function axisId(axis: InsightsAxis): string {
  return axis.kind === "builtin" ? `b:${axis.id}` : `f:${axis.referenceName}`;
}

export function parseAxisId(value: string): InsightsAxis | null {
  if (value.startsWith("b:")) {
    const id = value.slice(2);
    return BUILTIN_AXES.some((axis) => axis.id === id)
      ? { kind: "builtin", id: id as BuiltinAxisId }
      : null;
  }
  if (value.startsWith("f:") && value.length > 2) {
    return { kind: "field", referenceName: value.slice(2) };
  }
  return null;
}

/** Display name for identity values like "Aki <aki@example.com>". */
function cleanValue(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return EMPTY_KEY;
  const identity = /^(.*?)\s*<[^<>]*@[^<>]*>$/.exec(trimmed);
  return identity && identity[1] ? identity[1].trim() : trimmed;
}

/** The account behind an identity value, when it is known. */
function accountOf(item: WorkItemSummary, axis: InsightsAxis): string | null {
  if (axis.kind === "builtin") {
    if (axis.id !== "assignedTo") return null;
    if (item.assignedToUniqueName) return item.assignedToUniqueName.toLowerCase();
  }
  const wanted = axis.kind === "field" ? axis.referenceName.toLowerCase() : null;
  const raw = wanted
    ? item.extraFields.find((f) => f.referenceName.toLowerCase() === wanted)?.value
    : item.assignedTo;
  return /<([^<>]*@[^<>]*)>\s*$/.exec(raw ?? "")?.[1]?.toLowerCase() ?? null;
}

/** `axisValues`, telling apart people who share a display name. */
function labelledValues(items: WorkItemSummary[], axis: InsightsAxis): (item: WorkItemSummary) => string[] {
  const accounts = new Map<string, Set<string>>();
  for (const item of items) {
    const account = accountOf(item, axis);
    if (!account) continue;
    for (const name of axisValues(item, axis)) {
      accounts.set(name, (accounts.get(name) ?? new Set()).add(account));
    }
  }
  return (item) => {
    const account = accountOf(item, axis);
    return axisValues(item, axis).map((name) =>
      account && (accounts.get(name)?.size ?? 0) > 1 ? `${name} (${account})` : name,
    );
  };
}

/** Values an item contributes to an axis (Tags can contribute several). */
export function axisValues(item: WorkItemSummary, axis: InsightsAxis): string[] {
  if (axis.kind === "field") {
    const wanted = axis.referenceName.toLowerCase();
    const field = item.extraFields.find((f) => f.referenceName.toLowerCase() === wanted);
    return [cleanValue(field?.value)];
  }
  switch (axis.id) {
    case "assignedTo":
      return [cleanValue(item.assignedTo)];
    case "state":
      return [cleanValue(item.state)];
    case "workItemType":
      return [cleanValue(item.workItemType)];
    case "project":
      return [cleanValue(item.projectName)];
    case "tags": {
      const tags = (item.tags ?? "")
        .split(";")
        .map((tag) => tag.trim())
        .filter(Boolean);
      return tags.length > 0 ? tags : [EMPTY_KEY];
    }
  }
}

/** Area/Iteration paths are shortened to their first `depth` segments. */
export function truncatePath(value: string, depth: number): string {
  if (depth <= 0 || !value.includes("\\")) return value;
  return value.split("\\").slice(0, depth).join("\\");
}

export function isPathField(axis: InsightsAxis): boolean {
  if (axis.kind !== "field") return false;
  const name = axis.referenceName.toLowerCase();
  return name === "system.areapath" || name === "system.iterationpath";
}

export type InsightsCell = { count: number; items: WorkItemSummary[] };

export type InsightsRow = {
  key: string;
  total: number;
  cells: Map<string, InsightsCell>;
};

export type InsightsTable = {
  rows: InsightsRow[];
  columnKeys: string[];
  /** Largest single cell, used to scale the heat colour. */
  maxCell: number;
  /** Distinct items counted (an item with several tags counts once). */
  itemCount: number;
};

function compareKeys(a: string, b: string): number {
  if (a === EMPTY_KEY) return 1;
  if (b === EMPTY_KEY) return -1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

export function buildInsightsTable(
  items: WorkItemSummary[],
  rowAxis: InsightsAxis,
  columnAxis: InsightsAxis,
  options: { pathDepth?: number } = {},
): InsightsTable {
  const depth = options.pathDepth ?? 0;
  const rowMap = new Map<string, InsightsRow>();
  const columnTotals = new Map<string, number>();
  const shorten = (axis: InsightsAxis, value: string) =>
    isPathField(axis) ? truncatePath(value, depth) : value;
  const rowValues = labelledValues(items, rowAxis);
  const columnValues = labelledValues(items, columnAxis);

  for (const item of items) {
    const rowKeys = [...new Set(rowValues(item).map((v) => shorten(rowAxis, v)))];
    const colKeys = [...new Set(columnValues(item).map((v) => shorten(columnAxis, v)))];
    for (const rowKey of rowKeys) {
      let row = rowMap.get(rowKey);
      if (!row) {
        row = { key: rowKey, total: 0, cells: new Map() };
        rowMap.set(rowKey, row);
      }
      row.total += 1;
      for (const colKey of colKeys) {
        const cell = row.cells.get(colKey) ?? { count: 0, items: [] };
        cell.count += 1;
        cell.items.push(item);
        row.cells.set(colKey, cell);
        columnTotals.set(colKey, (columnTotals.get(colKey) ?? 0) + 1);
      }
    }
  }

  const rows = [...rowMap.values()].sort(
    (a, b) => (a.key === EMPTY_KEY ? 1 : 0) - (b.key === EMPTY_KEY ? 1 : 0) || b.total - a.total || compareKeys(a.key, b.key),
  );
  const columnKeys = [...columnTotals.keys()].sort(compareKeys);
  let maxCell = 0;
  for (const row of rows) for (const cell of row.cells.values()) maxCell = Math.max(maxCell, cell.count);
  return { rows, columnKeys, maxCell, itemCount: items.length };
}

/** Share (0-100, rounded) of `part` in `whole`; 0 when `whole` is 0. */
export function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

export type Highlight = { tone: "warn" | "info"; text: string };

/** Short plain-language callouts so the skew is readable without scanning the chart. */
export function buildHighlights(
  distribution: InsightsTable,
  distributionIsAssignee: boolean,
  heat: InsightsTable,
  rowLabel: string,
  columnLabel: string,
): Highlight[] {
  const out: Highlight[] = [];
  const total = distribution.itemCount;
  if (total === 0) return out;
  const empty = distribution.rows.find((row) => row.key === EMPTY_KEY);
  if (distributionIsAssignee && empty && empty.total / total >= 0.2) {
    out.push({ tone: "warn", text: `${empty.total} items (${percent(empty.total, total)}%) have no assignee.` });
  }
  const top = distribution.rows.find((row) => row.key !== EMPTY_KEY);
  if (top && distribution.rows.length > 1 && top.total / total >= 0.35) {
    out.push({ tone: "warn", text: `${top.key} holds ${top.total} items (${percent(top.total, total)}%).` });
  }
  let hot: { row: string; col: string; count: number } | null = null;
  for (const row of heat.rows) {
    for (const [col, cell] of row.cells) {
      if (!hot || cell.count > hot.count) hot = { row: row.key, col, count: cell.count };
    }
  }
  if (hot && hot.count >= 2 && heat.rows.length > 1) {
    out.push({
      tone: "info",
      text: `Hottest cell: ${rowLabel} ${insightLabel(hot.row)} × ${columnLabel} ${insightLabel(hot.col)} (${hot.count}).`,
    });
  }
  return out;
}

/** Markdown table of the heatmap, for pasting into a ticket or chat. */
export function insightsToMarkdown(table: InsightsTable, rowLabel: string, columnLabel: string): string {
  const esc = (value: string) => value.replace(/\r\n|\r|\n/g, " ").replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
  const head = `| ${esc(rowLabel)} \\ ${esc(columnLabel)} | ${table.columnKeys.map((key) => esc(insightLabel(key))).join(" | ")} | Total |`;
  const sep = `| --- |${table.columnKeys.map(() => " ---: |").join("")} ---: |`;
  const lines = table.rows.map(
    (row) =>
      `| ${esc(insightLabel(row.key))} | ${table.columnKeys.map((key) => row.cells.get(key)?.count ?? 0).join(" | ")} | ${row.total} |`,
  );
  return [head, sep, ...lines].join("\n");
}

export const CREATED_FIELD = "System.CreatedDate";
export const RESOLVED_FIELDS = ["Microsoft.VSTS.Common.ResolvedDate", "Microsoft.VSTS.Common.ClosedDate"];
export const TREND_FIELDS = [CREATED_FIELD, ...RESOLVED_FIELDS];
export const isTrendField = (name: string) =>
  TREND_FIELDS.some((field) => field.toLowerCase() === name.toLowerCase());

export type TrendSeries = {
  key: string;
  /** The series over every item. A tag can also be called "All". */
  total?: boolean;
  opened: number[];
  resolved: number[];
  openedItems: WorkItemSummary[];
};

export type Trend = {
  weekStarts: number[];
  series: TrendSeries[];
  hasCreated: boolean;
  hasResolved: boolean;
};

const DAY_MS = 86_400_000;

/** Monday 00:00 UTC of the week containing `ms`. */
export function weekStart(ms: number): number {
  const day = Math.floor(ms / DAY_MS);
  // 1970-01-01 was a Thursday; (day + 3) % 7 === 0 on Mondays.
  return (day - ((day + 3) % 7)) * DAY_MS;
}

function fieldDate(item: WorkItemSummary, names: string[]): number | null {
  for (const name of names) {
    const wanted = name.toLowerCase();
    const value = item.extraFields.find((f) => f.referenceName.toLowerCase() === wanted)?.value;
    if (value) {
      const ms = Date.parse(value);
      if (!Number.isNaN(ms)) return ms;
    }
  }
  return null;
}

/**
 * Weekly opened/resolved counts for the busiest values of `axis`, plus an
 * "All" series first. Needs the created (and optionally resolved) date fields
 * to be loaded as view columns.
 */
export function buildTrend(
  items: WorkItemSummary[],
  axis: InsightsAxis,
  options: { weeks: number; now: number; pathDepth?: number; maxSeries?: number },
): Trend {
  const lastWeek = weekStart(options.now);
  const weekStarts = Array.from({ length: options.weeks }, (_, i) => lastWeek - (options.weeks - 1 - i) * 7 * DAY_MS);
  const first = weekStarts[0]!;
  const index = (ms: number | null) => {
    if (ms === null || ms < first || ms >= lastWeek + 7 * DAY_MS) return -1;
    return Math.floor((weekStart(ms) - first) / (7 * DAY_MS));
  };
  const make = (key: string): TrendSeries => ({
    key,
    opened: Array(options.weeks).fill(0),
    resolved: Array(options.weeks).fill(0),
    openedItems: [],
  });
  const all: TrendSeries = { ...make("All"), total: true };
  const byKey = new Map<string, TrendSeries>();
  const totals = new Map<string, number>();
  const depth = options.pathDepth ?? 0;
  const values = labelledValues(items, axis);
  let hasCreated = false;
  let hasResolved = false;

  for (const item of items) {
    const created = fieldDate(item, [CREATED_FIELD]);
    const resolved = fieldDate(item, RESOLVED_FIELDS);
    if (created !== null) hasCreated = true;
    if (resolved !== null) hasResolved = true;
    const o = index(created);
    const r = index(resolved);
    const keys = [
      ...new Set(values(item).map((v) => (isPathField(axis) ? truncatePath(v, depth) : v))),
    ];
    if (o >= 0) {
      all.opened[o]! += 1;
      all.openedItems.push(item);
    }
    if (r >= 0) all.resolved[r]! += 1;
    for (const key of keys) {
      let series = byKey.get(key);
      if (!series) {
        series = make(key);
        byKey.set(key, series);
      }
      totals.set(key, (totals.get(key) ?? 0) + 1);
      if (o >= 0) {
        series.opened[o]! += 1;
        series.openedItems.push(item);
      }
      if (r >= 0) series.resolved[r]! += 1;
    }
  }
  const top = [...byKey.values()]
    .filter((s) => s.key !== EMPTY_KEY)
    .sort((a, b) => (totals.get(b.key) ?? 0) - (totals.get(a.key) ?? 0) || compareKeys(a.key, b.key))
    .slice(0, options.maxSeries ?? 6);
  return { weekStarts, series: [all, ...top], hasCreated, hasResolved };
}

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
