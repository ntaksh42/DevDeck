import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { WorkItemSummary } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { useExtraColumnLabel } from "./useWorkItemFields";
import {
  loadInsightsPrefs,
  saveInsightsPrefs,
} from "./workItemInsightsPrefs";
import { InsightsTrend } from "./InsightsTrend";
import { WiFieldColumnsSection } from "./WiFieldColumnsSection";
import {
  BUILTIN_AXES,
  EMPTY_KEY,
  axisId,
  buildHighlights,
  buildInsightsTable,
  buildTrend,
  insightsToMarkdown,
  isPathField,
  parseAxisId,
  percent,
  type InsightsAxis,
  type InsightsCell,
} from "./workItemInsights";

const PALETTE = [
  "hsl(210 84% 46%)",
  "hsl(175 60% 36%)",
  "hsl(35 85% 48%)",
  "hsl(265 50% 55%)",
  "hsl(340 65% 52%)",
  "hsl(95 45% 42%)",
  "hsl(0 0% 55%)",
];

const selectClass =
  "h-7 rounded border border-input bg-background px-1.5 text-xs outline-none focus:ring-1 focus:ring-ring";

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

type Drill = { title: string; items: WorkItemSummary[] };

export function WorkItemInsights({
  results,
  viewId,
  organizationId,
  extraColumns,
  onExtraColumnsChange,
}: {
  results: WorkItemSummary[];
  viewId: string;
  organizationId: string;
  extraColumns: string[];
  onExtraColumnsChange: (columns: string[]) => void;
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
  const customId = extraColumns.find((name) => !name.toLowerCase().startsWith("system."));

  const [prefs, setPrefs] = useState(() => loadInsightsPrefs(viewId));
  const { groupBy, colorBy, heatRows, heatCols, pathDepth } = prefs;
  const setGroupBy = (groupBy: string) => setPrefs((p) => ({ ...p, groupBy }));
  const setColorBy = (colorBy: string) => setPrefs((p) => ({ ...p, colorBy }));
  const setHeatRows = (heatRows: string) => setPrefs((p) => ({ ...p, heatRows }));
  const setHeatCols = (heatCols: string) => setPrefs((p) => ({ ...p, heatCols }));
  const setPathDepth = (pathDepth: number) => setPrefs((p) => ({ ...p, pathDepth }));
  useEffect(() => saveInsightsPrefs(viewId, prefs), [viewId, prefs]);
  const [drill, setDrill] = useState<Drill | null>(null);

  const resolve = (value: string, fallback: string): InsightsAxis =>
    parseAxisId(optionIds.has(value) ? value : fallback) ?? { kind: "builtin", id: "state" };
  const defaultHeatRows = areaId ? `f:${areaId}` : customId ? `f:${customId}` : "b:workItemType";
  const defaultHeatCols = customId && `f:${customId}` !== defaultHeatRows ? `f:${customId}` : "b:state";
  const groupAxis = resolve(groupBy, "b:assignedTo");
  const colorAxis = resolve(colorBy, "b:state");
  const heatRowAxis = resolve(heatRows ?? defaultHeatRows, "b:workItemType");
  const heatColAxis = resolve(heatCols ?? defaultHeatCols, "b:state");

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
    setDrill({ title, items });
  }

  useEffect(() => {
    if (drill) drillListRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [drill]);

  function closeDrill() {
    setDrill(null);
    const origin = drillOriginRef.current;
    if (origin && origin.isConnected) origin.focus();
    else rootRef.current?.focus();
  }

  function onRootKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.key === "Escape" && drill) {
      event.preventDefault();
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
    const next = event.currentTarget.querySelector<HTMLElement>(`[data-hm="${r + move[0]},${c + move[1]}"]`);
    next?.focus();
  }

  if (results.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
        No work items in this view to aggregate.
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
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>
          {results.length} items · Arrow keys move between cells, Enter lists the items, Esc closes the list
        </span>
        {hasPath ? (
          <label className="flex items-center gap-1">
            Path depth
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
        <details className="relative">
          <summary className="cursor-pointer select-none rounded border border-border px-2 py-1 hover:bg-secondary">
            Fields ({extraColumns.length})
          </summary>
          <div className="absolute left-0 z-20 mt-1 w-72 rounded-md border border-border bg-popover p-1 shadow-md">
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
      </div>

      {highlights.length > 0 ? (
        <ul aria-label="Highlights" className="flex flex-wrap gap-2 text-xs">
          {highlights.map((h) => (
            <li
              key={h.text}
              className={`rounded border px-2 py-1 ${
                h.tone === "warn"
                  ? "border-destructive/40 bg-destructive/10 text-foreground"
                  : "border-border bg-secondary text-foreground"
              }`}
            >
              {h.text}
            </li>
          ))}
        </ul>
      ) : null}

      <section className="rounded-md border border-border p-3" aria-label="Distribution">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold">Distribution</h3>
          <AxisSelect options={axisOptions} label="Group by" value={axisId(groupAxis)} onChange={setGroupBy} />
          <AxisSelect options={axisOptions} label="Color by" value={axisId(colorAxis)} onChange={setColorBy} />
        </div>
        <div className="flex flex-col gap-1">
          {distribution.rows.map((row) => (
            <div key={row.key} className="grid grid-cols-[9rem_1fr_6rem] items-center gap-2 text-xs">
              <span className={`truncate ${row.key === EMPTY_KEY ? "text-destructive" : ""}`} title={row.key}>
                {row.key === EMPTY_KEY ? "Unassigned / empty" : row.key}
              </span>
              <div className="flex h-4 overflow-hidden rounded bg-secondary" style={{ width: `${(row.total / maxRowTotal) * 100}%` }}>
                {distribution.columnKeys.map((colKey) => {
                  const cell = row.cells.get(colKey);
                  if (!cell) return null;
                  return (
                    <button
                      key={colKey}
                      type="button"
                      onClick={(e) => openDrill(e, `${row.key} · ${colKey}`, cell)}
                      title={`${row.key} · ${colKey}: ${cell.count}`}
                      aria-label={`${row.key}, ${colKey}, ${cell.count} items`}
                      className="h-full focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
                      style={{ width: `${(cell.count / row.total) * 100}%`, background: colorOf(colKey) }}
                    />
                  );
                })}
              </div>
              <span className="tabular-nums text-muted-foreground">
                {row.total} ({percent(row.total, distribution.itemCount)}%)
              </span>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-3xs text-muted-foreground">
          {distribution.columnKeys.map((key) => (
            <span key={key} className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-sm" style={{ background: colorOf(key) }} />
              {key === EMPTY_KEY ? "(empty)" : key}
            </span>
          ))}
        </div>
      </section>

      <section className="rounded-md border border-border p-3" aria-label="Heatmap">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold">Heatmap</h3>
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
          <table className="border-separate border-spacing-0.5 text-xs" onKeyDown={onHeatKeyDown}>
            <thead>
              <tr>
                <th />
                {heat.columnKeys.map((key) => (
                  <th key={key} className="px-2 py-1 text-center font-medium text-muted-foreground">
                    {key === EMPTY_KEY ? "(empty)" : key}
                  </th>
                ))}
                <th className="px-2 py-1 text-right font-medium text-muted-foreground">Total</th>
              </tr>
            </thead>
            <tbody>
              {heat.rows.map((row, r) => (
                <tr key={row.key}>
                  <th scope="row" className="max-w-[16rem] truncate pr-2 text-left font-normal" title={row.key}>
                    {row.key === EMPTY_KEY ? "(empty)" : row.key}
                  </th>
                  {heat.columnKeys.map((colKey, c) => {
                    const cell = row.cells.get(colKey);
                    const intensity = cell ? cell.count / heat.maxCell : 0;
                    return (
                      <td key={colKey} className="p-0 text-center">
                        <button
                          type="button"
                          data-hm={`${r},${c}`}
                          disabled={!cell}
                          onClick={(e) => openDrill(e, `${row.key} × ${colKey}`, cell)}
                          aria-label={`${row.key}, ${colKey}, ${cell?.count ?? 0} items`}
                          className="h-7 w-full min-w-[3rem] rounded px-2 tabular-nums focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-default"
                          style={{
                            background: cell ? `hsl(var(--destructive) / ${0.08 + intensity * 0.8})` : "transparent",
                            color: intensity > 0.6 ? "hsl(var(--destructive-foreground))" : undefined,
                          }}
                        >
                          {cell?.count ?? ""}
                        </button>
                      </td>
                    );
                  })}
                  <td className="px-2 text-right tabular-nums text-muted-foreground">
                    {row.total} ({percent(row.total, heat.itemCount)}%)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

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
        <section className="rounded-md border border-border p-3" aria-label="Matching items">
          <div className="mb-1 flex items-center justify-between text-sm">
            <h3 className="font-semibold">
              {drill.title} · {drill.items.length}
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
            {drill.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={!item.webUrl}
                  onClick={() => item.webUrl && void openExternalUrl(item.webUrl)}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                    e.preventDefault();
                    const li = e.currentTarget.closest("li");
                    const sibling = e.key === "ArrowDown" ? li?.nextElementSibling : li?.previousElementSibling;
                    sibling?.querySelector("button")?.focus();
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
