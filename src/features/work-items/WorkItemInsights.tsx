import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { WorkItemSummary } from "@/lib/azdoCommands";
import { HeaderToolbarPortal } from "@/components/HeaderToolbarSlot";
import { PreviewEmptyState } from "@/components/StateDisplay";
import { openExternalUrl } from "@/lib/openExternal";
import { useExtraColumnLabel } from "./useWorkItemFields";
import { hasBlockingViewSwitchOverlay } from "./workItemViewsShortcuts";
import {
  loadInsightsPrefs,
  saveInsightsPrefs,
} from "./workItemInsightsPrefs";
import { InsightsTrend } from "./InsightsTrend";
import { WiFieldColumnsSection } from "./WiFieldColumnsSection";
import {
  BUILTIN_AXES,
  EMPTY_KEY,
  insightLabel,
  axisId,
  buildHighlights,
  buildInsightsTable,
  buildTrend,
  insightsToMarkdown,
  isPathField,
  isTrendField,
  parseAxisId,
  percent,
  type InsightsAxis,
  type InsightsCell,
} from "./computeWorkItemInsights";
// The last entry is reserved for empty values; the others cycle.
const PALETTE = [
  "hsl(210 84% 46%)",
  "hsl(175 60% 36%)",
  "hsl(35 85% 48%)",
  "hsl(265 50% 55%)",
  "hsl(340 65% 52%)",
  "hsl(95 45% 42%)",
  "hsl(15 80% 52%)",
  "hsl(190 70% 42%)",
  "hsl(300 40% 50%)",
  "hsl(55 75% 42%)",
  "hsl(0 0% 55%)",
];

const panelClass = "rounded-md border border-border bg-card p-4";
const selectClass =
  "h-7 rounded border border-input bg-field px-1.5 text-xs outline-none focus:ring-1 focus:ring-ring";

type AxisOption = { id: string; label: string };

function AxisSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: AxisOption[];
  onChange: (next: string) => void;
}) {
  return (
    <label className="flex items-center gap-1 text-xs text-muted-foreground">
      {label}
      <select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

type Drill = { title: string; itemIds: Set<number> };

export function WorkItemInsights({
  results, loading = false, viewId, organizationId, extraColumns, onExtraColumnsChange, autoFocus = false,
}: {
  results: WorkItemSummary[]; loading?: boolean; viewId: string; organizationId: string;
  extraColumns: string[]; onExtraColumnsChange: (columns: string[]) => void; autoFocus?: boolean;
}) {
  const fieldLabel = useExtraColumnLabel(organizationId);
  const rootRef = useRef<HTMLDivElement>(null);
  const drillOriginRef = useRef<HTMLElement | null>(null);
  const drillListRef = useRef<HTMLUListElement>(null);

  const axisOptions = useMemo(
    () => [
      ...BUILTIN_AXES.map((axis) => ({ id: axisId({ kind: "builtin", id: axis.id }), label: axis.label })),
      ...extraColumns.map((referenceName) => ({
        id: axisId({ kind: "field", referenceName }),
        label: fieldLabel(referenceName),
      })),
    ],
    [extraColumns, fieldLabel],
  );
  const optionIds = new Set(axisOptions.map((option) => option.id));

  const areaId = extraColumns.find((name) => name.toLowerCase() === "system.areapath");
  // The trend's date columns hold one distinct value per item, so they are not a useful default axis.
  const customId = extraColumns.find((name) => !/^system\./i.test(name) && !isTrendField(name));

  const [prefs, setPrefs] = useState(() => loadInsightsPrefs(viewId));
  const { groupBy, colorBy, heatRows, heatCols, pathDepth } = prefs;
  const setGroupBy = (groupBy: string) => setPrefs((p) => ({ ...p, groupBy }));
  const setColorBy = (colorBy: string) => setPrefs((p) => ({ ...p, colorBy }));
  const setHeatRows = (heatRows: string) => setPrefs((p) => ({ ...p, heatRows }));
  const setHeatCols = (heatCols: string) => setPrefs((p) => ({ ...p, heatCols }));
  const setPathDepth = (pathDepth: number) => setPrefs((p) => ({ ...p, pathDepth }));
  useEffect(() => saveInsightsPrefs(viewId, prefs), [viewId, prefs]);
  const [drill, setDrill] = useState<Drill | null>(null);

  const resolveId = (v: string, fb: string) => (optionIds.has(v) ? v : fb);
  const defaultHeatRows = areaId ? `f:${areaId}` : customId ? `f:${customId}` : "b:workItemType";
  const defaultHeatCols = customId && `f:${customId}` !== defaultHeatRows ? `f:${customId}` : "b:state";
  const groupKey = resolveId(groupBy, "b:assignedTo"), colorKey = resolveId(colorBy, "b:state");
  const heatRowKey = resolveId(heatRows ?? defaultHeatRows, "b:workItemType"), heatColKey = resolveId(heatCols ?? defaultHeatCols, "b:state");
  const fbAxis = useMemo<InsightsAxis>(() => ({ kind: "builtin", id: "state" }), []);
  const groupAxis = useMemo(() => parseAxisId(groupKey) ?? fbAxis, [groupKey, fbAxis]), colorAxis = useMemo(() => parseAxisId(colorKey) ?? fbAxis, [colorKey, fbAxis]);
  const heatRowAxis = useMemo(() => parseAxisId(heatRowKey) ?? fbAxis, [heatRowKey, fbAxis]), heatColAxis = useMemo(() => parseAxisId(heatColKey) ?? fbAxis, [heatColKey, fbAxis]);

  const distribution = useMemo(
    () => buildInsightsTable(results, groupAxis, colorAxis, { pathDepth }),
    [results, groupAxis, colorAxis, pathDepth],
  );
  const heat = useMemo(
    () => buildInsightsTable(results, heatRowAxis, heatColAxis, { pathDepth }),
    [results, heatRowAxis, heatColAxis, pathDepth],
  );
  const trend = useMemo(
    () => buildTrend(results, heatRowAxis, { weeks: prefs.weeks, now: Date.now(), pathDepth }),
    [results, heatRowAxis, prefs.weeks, pathDepth],
  );
  const maxRowTotal = Math.max(1, ...distribution.rows.map((row) => row.total));
  const colorOf = (key: string) =>
    key === EMPTY_KEY ? PALETTE[PALETTE.length - 1]! : PALETTE[distribution.columnKeys.indexOf(key) % (PALETTE.length - 1)]!;
  const hasPath = isPathField(groupAxis) || isPathField(heatRowAxis) || isPathField(heatColAxis);

  const axisLabel = (axis: InsightsAxis) => axisOptions.find((o) => o.id === axisId(axis))?.label ?? "";
  const highlights = buildHighlights(
    distribution,
    groupAxis.kind === "builtin" && groupAxis.id === "assignedTo",
    heat,
    axisLabel(heatRowAxis),
    axisLabel(heatColAxis),
  );
  const [copied, setCopied] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const fieldsRef = useRef<HTMLDetailsElement>(null);
  const [activeCell, setActiveCell] = useState<[number, number]>([0, 0]);
  // The heatmap may have shrunk since that cell had focus.
  const tabRow = Math.min(activeCell[0], heat.rows.length - 1), tabCol = Math.min(activeCell[1], heat.columnKeys.length - 1);
  function copyHeatmap() {
    const text = insightsToMarkdown(heat, axisLabel(heatRowAxis), axisLabel(heatColAxis));
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => undefined);
  }

  function openDrill(event: { currentTarget: HTMLElement }, title: string, cell: InsightsCell | undefined) {
    if (cell) openItems(event, title, cell.items);
  }
  function openItems(event: { currentTarget: HTMLElement }, title: string, items: WorkItemSummary[]) {
    drillOriginRef.current = event.currentTarget;
    setDrill({ title, itemIds: new Set(items.map((item) => item.id)) });
  }
  const drillItems = useMemo(
    () => (drill ? results.filter((item) => drill.itemIds.has(item.id)) : []),
    [drill, results],
  );

  useEffect(() => {
    if (!fieldsOpen) return;
    const close = (event: PointerEvent) => {
      if (!fieldsRef.current?.contains(event.target as Node)) setFieldsOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [fieldsOpen]);

  const didAutoFocusRef = useRef(false);
  useEffect(() => {
    if (!autoFocus) {
      didAutoFocusRef.current = false;
      return;
    }
    if (didAutoFocusRef.current || !rootRef.current) return;
    didAutoFocusRef.current = true;
    if (!hasBlockingViewSwitchOverlay()) rootRef.current.focus();
  }, [autoFocus, loading, results.length]);

  useEffect(() => {
    if (drill) drillListRef.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, [drill]);

  function closeDrill() {
    setDrill(null);
    const origin = drillOriginRef.current;
    if (origin && origin.isConnected) origin.focus();
    else rootRef.current?.focus();
  }

  // Only keys this layout handles are kept from the app's global shortcuts
  // (Ctrl+K, Ctrl+F, Alt+Left ... must keep working while focus is inside).
  function onRootKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && drill) {
      event.preventDefault();
      event.stopPropagation();
      closeDrill();
    }
  }

  function onHeatKeyDown(event: ReactKeyboardEvent<HTMLTableElement>) {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-hm]");
    if (!target) return;
    const [r, c] = (target.dataset.hm ?? "").split(",").map(Number) as [number, number];
    const delta: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const move = delta[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    const next = event.currentTarget.querySelector<HTMLElement>(`[data-hm="${r + move[0]},${c + move[1]}"]`);
    next?.focus();
  }

  if (loading && results.length === 0) {
    return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Loading insights…</div>;
  }
  if (results.length === 0) {
    return (
      <div ref={rootRef} tabIndex={-1} aria-label="Work item insights" className="flex min-h-0 flex-1 flex-col outline-none">
        <PreviewEmptyState message="No work items in this view to aggregate." />
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onRootKeyDown}
      aria-label="Work item insights"
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-2 outline-none"
    >
      {[groupAxis, colorAxis, heatRowAxis, heatColAxis].some((a) => a.kind === "builtin" && a.id === "tags") ? (
        <p className="text-xs text-muted-foreground">An item with several tags is counted under each tag.</p>
      ) : null}
      <HeaderToolbarPortal>
        {hasPath ? (
          <label title="Path depth" className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            <span className="sr-only xl:not-sr-only">Path depth</span>
            <select
              className={selectClass}
              value={pathDepth}
              onChange={(e) => setPathDepth(Number(e.target.value))}
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <details
          ref={fieldsRef}
          open={fieldsOpen}
          onToggle={(e) => setFieldsOpen(e.currentTarget.open)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || !fieldsOpen) return;
            e.preventDefault();
            e.stopPropagation();
            setFieldsOpen(false);
            fieldsRef.current?.querySelector("summary")?.focus();
          }}
          className="relative shrink-0 text-xs text-muted-foreground"
        >
          <summary className="inline-flex h-7 cursor-pointer select-none items-center rounded-md border border-input bg-field px-2.5 text-foreground hover:bg-secondary">
            Fields ({extraColumns.length})
          </summary>
          <div
            data-view-switch-overlay={fieldsOpen ? "true" : undefined}
            className="absolute right-0 z-20 mt-1 max-h-[calc(100vh-4rem)] w-72 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-md"
          >
            <p className="px-2 py-1 text-3xs text-muted-foreground">
              Add any field (for example your bug rank) to use it as an axis. It is also added as a grid column.
            </p>
            <WiFieldColumnsSection
              organizationId={organizationId}
              extraColumns={extraColumns}
              onExtraColumnsChange={onExtraColumnsChange}
            />
          </div>
        </details>
      </HeaderToolbarPortal>

      {highlights.length > 0 ? (
        <ul aria-label="Highlights" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {highlights.map((h) => (
            <li
              key={h.text}
              className={`rounded-md border border-l-4 bg-background px-3 py-2 text-sm ${
                h.tone === "warn" ? "border-destructive/30 border-l-destructive" : "border-border border-l-primary"
              }`}
            >
              {h.text}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,30rem),1fr))] gap-3">
      <section className={panelClass} aria-label="Distribution">
        <h3 className="text-sm font-semibold">Distribution</h3>
        <p className="mb-2 text-xs text-muted-foreground">Items per value, split by another field. Click a bar to list items.</p>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <AxisSelect options={axisOptions} label="Group by" value={axisId(groupAxis)} onChange={setGroupBy} />
          <AxisSelect options={axisOptions} label="Color by" value={axisId(colorAxis)} onChange={setColorBy} />
        </div>
        <div className="flex flex-col gap-1.5">
          {distribution.rows.map((row) => (
            <div key={row.key} className="grid grid-cols-[8rem_1fr_5.5rem] items-center gap-3 text-sm">
              <span className={`truncate ${row.key === EMPTY_KEY ? "text-destructive" : ""}`} title={insightLabel(row.key)}>
                {row.key === EMPTY_KEY ? "Unassigned / empty" : row.key}
              </span>
              <div className="h-5 rounded bg-secondary/70">
                <div className="flex h-full overflow-hidden rounded" style={{ width: `${(row.total / maxRowTotal) * 100}%` }}>
                  {distribution.columnKeys.map((colKey) => {
                    const cell = row.cells.get(colKey);
                    if (!cell) return null;
                    return (
                      <button
                        key={colKey}
                        type="button"
                        onClick={(e) => openDrill(e, `${insightLabel(row.key)} · ${insightLabel(colKey)}`, cell)}
                        title={`${insightLabel(row.key)} · ${insightLabel(colKey)}: ${cell.count}`}
                        aria-label={`${insightLabel(row.key)}, ${insightLabel(colKey)}, ${cell.count} items`}
                        className="h-full border-r border-background/60 last:border-r-0 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
                        style={{ width: `${(cell.count / row.total) * 100}%`, background: colorOf(colKey) }}
                      />
                    );
                  })}
                </div>
              </div>
              <span className="text-right tabular-nums">
                <b className="font-semibold">{row.total}</b>
                <span className="ml-1 text-xs text-muted-foreground">{percent(row.total, distribution.itemCount)}%</span>
              </span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {distribution.columnKeys.map((key) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(key) }} />
              {insightLabel(key)}
            </span>
          ))}
        </div>
      </section>

      <section className={panelClass} aria-label="Heatmap">
        <h3 className="text-sm font-semibold">Heatmap</h3>
        <p className="mb-2 text-xs text-muted-foreground">Count at each row × column. Darker means more concentrated.</p>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <AxisSelect options={axisOptions} label="Rows" value={axisId(heatRowAxis)} onChange={setHeatRows} />
          <AxisSelect options={axisOptions} label="Columns" value={axisId(heatColAxis)} onChange={setHeatCols} />
          <button
            type="button"
            onClick={copyHeatmap}
            className="ml-auto h-7 rounded border border-border px-2 text-xs hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring"
          >
            {copied ? "Copied" : "Copy as Markdown"}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-max border-separate border-spacing-1 text-sm" onKeyDown={onHeatKeyDown}>
            <thead>
              <tr>
                <th />
                {heat.columnKeys.map((key) => (
                  <th key={key} className="w-20 px-1 py-1 text-center text-xs font-medium text-muted-foreground">
                    {insightLabel(key)}
                  </th>
                ))}
                <th className="px-2 py-1 pl-3 text-right text-xs font-medium text-muted-foreground">Total</th>
              </tr>
            </thead>
            <tbody>
              {heat.rows.map((row, r) => (
                <tr key={row.key}>
                  <th scope="row" className="max-w-[14rem] truncate pr-3 text-left font-normal" title={insightLabel(row.key)}>
                    {insightLabel(row.key)}
                  </th>
                  {heat.columnKeys.map((colKey, c) => {
                    const cell = row.cells.get(colKey);
                    const intensity = cell ? cell.count / heat.maxCell : 0;
                    return (
                      <td key={colKey} className="p-0 text-center">
                        <button
                          type="button"
                          data-hm={`${r},${c}`}
                          tabIndex={r === tabRow && c === tabCol ? 0 : -1}
                          onFocus={() => setActiveCell([r, c])}
                          aria-disabled={!cell}
                          onClick={(e) => openDrill(e, `${insightLabel(row.key)} × ${insightLabel(colKey)}`, cell)}
                          aria-label={`${insightLabel(row.key)}, ${insightLabel(colKey)}, ${cell?.count ?? 0} items`}
                          className={`h-9 w-full rounded px-2 text-sm font-medium tabular-nums focus:outline-none focus:ring-2 focus:ring-ring ${cell ? "" : "cursor-default"}`}
                          style={{
                            background: cell ? `hsl(var(--destructive) / ${0.1 + intensity * 0.75})` : "hsl(var(--secondary) / 0.5)",
                            color: intensity > 0.6 ? "hsl(var(--destructive-foreground))" : undefined,
                          }}
                        >
                          {cell?.count ?? ""}
                        </button>
                      </td>
                    );
                  })}
                  <td className="pl-3 text-right tabular-nums">
                    <b className="font-semibold">{row.total}</b>
                    <span className="ml-1 text-xs text-muted-foreground">{percent(row.total, heat.itemCount)}%</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </div>

      <InsightsTrend
        trend={trend}
        rowLabel={axisLabel(heatRowAxis)}
        weeks={prefs.weeks}
        onWeeksChange={(weeks) => setPrefs((p) => ({ ...p, weeks }))}
        extraColumns={extraColumns}
        onExtraColumnsChange={onExtraColumnsChange}
        onOpen={openItems}
      />

      {drill ? (
        <section className={panelClass} aria-label="Matching items">
          <div className="mb-1 flex items-center justify-between text-sm">
            <h3 className="font-semibold">
              {drill.title} · {drillItems.length}
            </h3>
            <button
              type="button"
              onClick={closeDrill}
              className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary"
            >
              Close (Esc)
            </button>
          </div>
          <ul ref={drillListRef} className="flex flex-col text-xs">
            {drillItems.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={!item.webUrl}
                  onClick={() => item.webUrl && void openExternalUrl(item.webUrl)}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                    e.preventDefault();
                    e.stopPropagation();
                    const li = e.currentTarget.closest("li");
                    const sibling = e.key === "ArrowDown" ? li?.nextElementSibling : li?.previousElementSibling;
                    sibling?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
                  }}
                  className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <span className="w-14 shrink-0 tabular-nums text-muted-foreground">#{item.id}</span>
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  <span className="shrink-0 text-muted-foreground">{item.state ?? ""}</span>
                  <span className="w-28 shrink-0 truncate text-muted-foreground">
                    {item.assignedTo?.replace(/\s*<[^>]+>$/, "") ?? "Unassigned"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
