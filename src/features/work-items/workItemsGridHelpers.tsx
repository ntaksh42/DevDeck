import type { ReactNode } from 'react';
import {
  formatDate,
  formatRelativeDate,
  type SortDirection,
} from '@/lib/utils';
import { readStoredJson, writeStoredJson, storageKey } from '@/lib/storage';
import type { WorkItemSummary } from '@/lib/azdoCommands';
import { openExternalUrl } from '@/lib/openExternal';
import { STALE_TEXT_CLASS } from '@/lib/gridRowState';
import { isValidFieldReferenceName } from './previewFieldsStorage';
import { WorkItemStatePill } from './WorkItemBadges';

// ─── Grid layout constants ────────────────────────────────────────────────────

export const DEFAULT_WI_COLUMN_WIDTHS = [46, 76, 84, 240, 82, 92, 140, 72];
export const WI_COLUMN_MIN_WIDTHS = [44, 76, 84, 240, 70, 92, 60, 72];
export const WI_COLUMN_MAX_WIDTHS = [120, 200, 180, 720, 300, 260, 400, 160];
export const WI_COLUMN_WIDTHS_STORAGE_KEY = storageKey("azdodeck:layout:wiSearchGridColumnWidths", 3);
export const WI_VISIBLE_COLUMNS_STORAGE_KEY = storageKey("azdodeck:layout:wiSearchGridVisibleColumns", 2);
export const WI_SORT_STORAGE_KEY = storageKey("azdodeck:view:wiSearchGridSort", 1);
export const WI_COLUMN_FILTERS_STORAGE_KEY = storageKey("azdodeck:view:wiSearchGridColumnFilters", 1);
export const DEFAULT_WORK_ITEM_PREVIEW_WIDTH = 440;
// Effectively unbounded: the pane is still capped by the window because the
// preview grid column is minmax(300px, var(--work-item-preview-width)).
export const MAX_WORK_ITEM_PREVIEW_WIDTH = 8192;
export const WORK_ITEM_PREVIEW_WIDTH_STORAGE_KEY = "azdodeck:layout:workItemPreviewWidth";
export const WI_GRID_ROW_HEIGHT = 29;
export const WI_GRID_OVERSCAN = 8;

// ─── Sort types ───────────────────────────────────────────────────────────────

export type WiSortKey =
  | "id"
  | "workItemType"
  | "state"
  | "title"
  | "projectName"
  | "assignedTo"
  | "tags"
  | "changedDate";
export type WiSortColumn = WiSortKey | `field:${string}`;
export type WiSortState = { key: WiSortColumn; direction: SortDirection };

// ─── Row key helpers ──────────────────────────────────────────────────────────

export function workItemSummaryKey(item: Pick<WorkItemSummary, "organizationId" | "projectId" | "id">): string {
  return `${item.organizationId}:${item.projectId}:${item.id}`;
}

// ChangedDate bumps on every revision, so an archived item resurfaces as soon
// as it changes in Azure DevOps.
export function workItemTriageSnapshot(item: WorkItemSummary): string {
  return item.changedDate ?? "";
}

// ─── Sort helpers ─────────────────────────────────────────────────────────────

export const wiSortLabels: Record<WiSortKey, string> = {
  id: "#",
  workItemType: "Type",
  state: "State",
  title: "Title",
  projectName: "Project",
  assignedTo: "Assignee",
  tags: "Tags",
  changedDate: "Changed",
};

const fieldCollator = new Intl.Collator(undefined, { numeric: true });

export function compareWorkItems(a: WorkItemSummary, b: WorkItemSummary, key: WiSortColumn): number {
  if (key.startsWith("field:")) {
    const referenceName = key.slice(6);
    const left = extraFieldValue(a, referenceName);
    const right = extraFieldValue(b, referenceName);
    if (left === null || left === "") return right === null || right === "" ? 0 : 1;
    if (right === null || right === "") return -1;
    const leftNumber = Number(left);
    const rightNumber = Number(right);
    if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
    return fieldCollator.compare(left, right);
  }
  switch (key) {
    case "id":
      return a.id - b.id;
    case "workItemType":
      return (a.workItemType ?? "￿").localeCompare(b.workItemType ?? "￿");
    case "state":
      return (a.state ?? "￿").localeCompare(b.state ?? "￿");
    case "title":
      return a.title.localeCompare(b.title);
    case "projectName":
      return a.projectName.localeCompare(b.projectName);
    case "assignedTo":
      return (a.assignedTo ?? "￿").localeCompare(b.assignedTo ?? "￿");
    case "tags":
      // Empty tags sort last; otherwise compare the raw "tag1; tag2" strings.
      return (a.tags ?? "￿").localeCompare(b.tags ?? "￿");
    case "changedDate":
      return (a.changedDate ?? "").localeCompare(b.changedDate ?? "");
    default:
      return 0;
  }
}

// ─── Column registry ──────────────────────────────────────────────────────────

export const WI_GRID_KEYS: WiSortKey[] = [
  "id",
  "workItemType",
  "state",
  "title",
  "projectName",
  "assignedTo",
  "tags",
  "changedDate",
];
export const WI_GRID_REQUIRED_COLUMNS: WiSortKey[] = ["id", "title"];

export function loadVisibleWorkItemColumns(key: string): WiSortKey[] {
  return readStoredJson(
    key,
    (raw) => {
      if (!Array.isArray(raw)) return undefined;
      const visible = raw.filter((value): value is WiSortKey =>
        WI_GRID_KEYS.includes(value as WiSortKey),
      );
      for (const required of WI_GRID_REQUIRED_COLUMNS) {
        if (!visible.includes(required)) visible.push(required);
      }
      return visible.length > 0 ? visible : undefined;
    },
    [...WI_GRID_KEYS],
  );
}

export function isWorkItemSortColumn(value: unknown): value is WiSortColumn {
  return typeof value === "string" && (
    WI_GRID_KEYS.includes(value as WiSortKey) ||
    (value.startsWith("field:") && isValidFieldReferenceName(value.slice(6)))
  );
}

export function defaultWorkItemSort(): WiSortState {
  return { key: "changedDate", direction: "desc" };
}

export function loadWorkItemSort(key: string, fallback: WiSortState): WiSortState {
  return readStoredJson(
    key,
    (raw) => {
      const parsed = raw as Partial<WiSortState> | null;
      if (
        !parsed ||
        !isWorkItemSortColumn(parsed.key) ||
        (parsed.direction !== "asc" && parsed.direction !== "desc")
      ) {
        return undefined;
      }
      return { key: parsed.key as WiSortColumn, direction: parsed.direction };
    },
    fallback,
  );
}

export function loadWorkItemColumnFilters(
  key: string,
): Partial<Record<FilterableColumn, Set<string>>> {
  return readStoredJson(
    key,
    (raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
      const parsed = raw as Record<string, unknown>;
      const filters: Partial<Record<FilterableColumn, Set<string>>> = {};
      for (const column of Object.keys(FILTERABLE_COLUMNS) as FilterableColumn[]) {
        const values = parsed[column];
        if (Array.isArray(values)) {
          const cleaned = values.filter((value): value is string => typeof value === "string");
          // An empty array is a meaningful "none selected" state, distinct from
          // an absent key which means "show all", so preserve it.
          filters[column] = new Set(cleaned);
        }
      }
      return filters;
    },
    {},
  );
}

export function storeWorkItemColumnFilters(
  key: string,
  filters: Partial<Record<FilterableColumn, Set<string>>>,
) {
  const serialized: Partial<Record<FilterableColumn, string[]>> = {};
  for (const column of Object.keys(FILTERABLE_COLUMNS) as FilterableColumn[]) {
    const values = filters[column];
    // Persist a present set even when empty ("none selected"); only an absent
    // key means "show all".
    if (values) serialized[column] = [...values];
  }
  writeStoredJson(key, serialized);
}

export function activeColumnFilterCount(
  filters: Partial<Record<FilterableColumn, Set<string>>>,
): number {
  return (Object.values(filters) as (Set<string> | undefined)[]).filter(
    (values) => values !== undefined,
  ).length;
}

// ─── Cell rendering ───────────────────────────────────────────────────────────

/** `staleDays` is set only for a stale item, and colors its age. */
export function workItemCellValue(
  item: WorkItemSummary,
  column: WiSortKey,
  staleDays: number | null = null,
): ReactNode {
  switch (column) {
    case "id":
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (item.webUrl) openExternalUrl(item.webUrl);
          }}
          className="truncate text-left font-mono text-xs text-link hover:underline"
          title={`#${item.id} (Ctrl+Enter)`}
          tabIndex={-1}
        >
          #{item.id}
        </button>
      );
    case "workItemType":
      return (
        <span className="truncate text-xs text-muted-foreground" title={item.workItemType ?? undefined}>
          {item.workItemType ?? "—"}
        </span>
      );
    case "state":
      return item.state ? (
        <span className="flex min-w-0" title={item.state}>
          <WorkItemStatePill state={item.state} />
        </span>
      ) : (
        <span className="truncate text-xs">—</span>
      );
    case "title":
      return (
        <span className="truncate font-medium text-foreground" title={item.title}>
          {item.title}
        </span>
      );
    case "projectName":
      return (
        <span className="truncate text-xs text-muted-foreground" title={item.projectName}>
          {item.projectName}
        </span>
      );
    case "assignedTo":
      return (
        <span
          className="truncate text-xs text-muted-foreground"
          title={item.assignedTo ?? "Unassigned"}
        >
          {item.assignedTo ?? "—"}
        </span>
      );
    case "tags": {
      const tags = splitWorkItemTags(item.tags);
      if (tags.length === 0) {
        return <span className="text-xs text-muted-foreground">—</span>;
      }
      const shown = tags.slice(0, 2);
      const overflow = tags.length - shown.length;
      return (
        <div
          className="flex min-w-0 items-center gap-1 overflow-hidden"
          title={tags.join(", ")}
        >
          {shown.map((tag) => (
            <span
              key={tag}
              className="min-w-0 max-w-[110px] truncate rounded border border-border bg-muted px-1.5 text-2xs leading-[18px] text-muted-foreground"
            >
              {tag}
            </span>
          ))}
          {overflow > 0 ? (
            <span className="shrink-0 rounded border border-border bg-secondary px-1 text-3xs font-medium text-muted-foreground">
              +{overflow}
            </span>
          ) : null}
        </div>
      );
    }
    case "changedDate":
      return (
        <span
          className={`text-xs ${staleDays === null ? "text-muted-foreground" : STALE_TEXT_CLASS}`}
          title={
            item.changedDate
              ? `${formatDate(item.changedDate)}${staleDays === null ? "" : ` · Not updated for ${staleDays} days`}`
              : undefined
          }
        >
          {item.changedDate ? formatRelativeDate(item.changedDate) : "—"}
        </span>
      );
  }
}

// Azure DevOps stores tags as a single "tag1; tag2; tag3" string. Split it into
// trimmed, non-empty tags so the grid can render one chip per tag.
export function splitWorkItemTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(";")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

export function extraFieldValue(item: WorkItemSummary, referenceName: string): string | null {
  return (
    item.extraFields.find(
      (field) => field.referenceName.toLowerCase() === referenceName.toLowerCase(),
    )?.value ?? null
  );
}

export function extraColumnLabel(referenceName: string): string {
  return referenceName.split(".").pop() || referenceName;
}

export const PRIORITY_REFERENCE_NAME = "Microsoft.VSTS.Common.Priority";

export function setPriorityExtraField(
  extraFields: WorkItemSummary["extraFields"],
  priority: number,
): WorkItemSummary["extraFields"] {
  const value = String(priority);
  const existingIndex = extraFields.findIndex(
    (field) => field.referenceName.toLowerCase() === PRIORITY_REFERENCE_NAME.toLowerCase(),
  );
  if (existingIndex === -1) {
    return [...extraFields, { referenceName: PRIORITY_REFERENCE_NAME, value }];
  }
  return extraFields.map((field, index) =>
    index === existingIndex ? { ...field, value } : field,
  );
}

// ─── Filterable columns ───────────────────────────────────────────────────────

export type FilterableColumn = "workItemType" | "state" | "projectName" | "assignedTo";
export const FILTERABLE_COLUMNS: Record<FilterableColumn, (item: WorkItemSummary) => string> = {
  workItemType: (item) => item.workItemType ?? "(empty)",
  state: (item) => item.state ?? "(empty)",
  projectName: (item) => item.projectName,
  assignedTo: (item) => item.assignedTo ?? "(Unassigned)",
};
export function isFilterableColumn(col: WiSortKey): col is FilterableColumn {
  return col in FILTERABLE_COLUMNS;
}
