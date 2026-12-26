import type { WorkItemSummary } from "@/lib/azdoCommands";
import { MAX_VIEW_EXTRA_COLUMNS, normalizeViewExtraColumns } from "./workItemViewsStorage";
import { RESOLVED_FIELDS, TREND_FIELDS, sum, type Trend, type TrendSeries } from "./computeWorkItemInsights";

const W = 220;
const H = 70;
const PAD = 4;

function points(values: number[], max: number): string {
  const step = values.length > 1 ? (W - PAD * 2) / (values.length - 1) : 0;
  return values
    .map((v, i) => `${(PAD + i * step).toFixed(1)},${(H - PAD - (v / max) * (H - PAD * 2)).toFixed(1)}`)
    .join(" ");
}

function formatWeek(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

function Chart({
  series,
  weekStarts,
  max,
  rowLabel,
  onOpen,
}: {
  series: TrendSeries;
  weekStarts: number[];
  max: number;
  rowLabel: string;
  onOpen: (event: { currentTarget: HTMLElement }, title: string, items: WorkItemSummary[]) => void;
}) {
  const opened = sum(series.opened);
  const resolved = sum(series.resolved);
  const net = opened - resolved;
  const title = series.total ? "All" : `${rowLabel}: ${series.key}`;
  const name = !series.total && series.key === "All" ? title : series.key;
  return (
    <button
      type="button"
      disabled={series.openedItems.length === 0}
      onClick={(e) => onOpen(e, `${title} · opened in the last ${weekStarts.length} weeks`, series.openedItems)}
      aria-label={`${title}: ${opened} opened, ${resolved} resolved, net ${net >= 0 ? "+" : ""}${net}`}
      className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border p-3 text-left hover:bg-secondary/50 focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-default disabled:hover:bg-transparent"
    >
      <span className="flex items-center justify-between gap-2 text-sm">
        <span className="truncate font-medium" title={name}>
          {name}
        </span>
        <span
          className={`shrink-0 tabular-nums ${net > 0 ? "text-destructive" : net < 0 ? "text-success" : "text-muted-foreground"}`}
        >
          {net > 0 ? "+" : ""}
          {net}
        </span>
      </span>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-20 w-full" aria-hidden="true">
        <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} stroke="hsl(var(--border))" />
        <polyline fill="none" strokeWidth="2" stroke="hsl(var(--destructive))" points={points(series.opened, max)} />
        <polyline fill="none" strokeWidth="2" stroke="hsl(var(--success))" points={points(series.resolved, max)} />
      </svg>
      <span className="flex justify-between text-xs text-muted-foreground">
        <span>{formatWeek(weekStarts[0]!)}</span>
        <span>{formatWeek(weekStarts[weekStarts.length - 1]!)}</span>
      </span>
      <span className="text-xs tabular-nums text-muted-foreground">
        opened {opened} · resolved {resolved}
      </span>
    </button>
  );
}

export function InsightsTrend({
  trend,
  rowLabel,
  weeks,
  onWeeksChange,
  extraColumns,
  onExtraColumnsChange,
  onOpen,
}: {
  trend: Trend;
  rowLabel: string;
  weeks: number;
  onWeeksChange: (weeks: number) => void;
  extraColumns: string[];
  onExtraColumnsChange: (columns: string[]) => void;
  onOpen: (event: { currentTarget: HTMLElement }, title: string, items: WorkItemSummary[]) => void;
}) {
  const have = new Set(extraColumns.map((c) => c.toLowerCase()));
  const missing = TREND_FIELDS.filter((f) => !have.has(f.toLowerCase()));
  const missingResolved = RESOLVED_FIELDS.filter((f) => !have.has(f.toLowerCase()));
  // Adding past the limit would silently drop some of the date columns.
  const overBy = (added: string[]) => extraColumns.length + added.length - MAX_VIEW_EXTRA_COLUMNS;
  const limitNote = (added: string[]) =>
    `Remove ${overBy(added)} ${overBy(added) === 1 ? "column" : "columns"} in Fields to add the date columns (limit ${MAX_VIEW_EXTRA_COLUMNS}).`;
  const max = Math.max(1, ...trend.series.flatMap((s) => [...s.opened, ...s.resolved]));
  return (
    <section className="rounded-md border border-border bg-card p-4" aria-label="Weekly trend">
      <h3 className="text-sm font-semibold">Weekly trend</h3>
      <p className="mb-2 text-xs text-muted-foreground">
        <span className="text-destructive">━</span> opened <span className="text-success">━</span> resolved
        per week, by {rowLabel}. The number is opened minus resolved.
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          Weeks
          <select
            value={weeks}
            onChange={(e) => onWeeksChange(Number(e.target.value))}
            className="h-7 rounded border border-input bg-field px-1.5 text-xs outline-none focus:ring-1 focus:ring-ring"
          >
            {[4, 8, 12, 26].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      {missing.length > 0 && !trend.hasCreated ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          The trend needs the created and resolved dates.
          {overBy(missing) > 0 ? (
            <span role="status">{limitNote(missing)}</span>
          ) : (
            <button
              type="button"
              onClick={() => onExtraColumnsChange(normalizeViewExtraColumns([...extraColumns, ...missing]))}
              className="h-7 rounded border border-primary px-2 text-primary hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring"
            >
              Add date columns
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
            {trend.series.map((series) => (
              <Chart
                key={series.total ? "total" : `value:${series.key}`}
                series={series}
                weekStarts={trend.weekStarts}
                max={max}
                rowLabel={rowLabel}
                onOpen={onOpen}
              />
            ))}
          </div>
          {!trend.hasResolved ? (
            missingResolved.length > 0 ? (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                The resolved date columns are not loaded.
                {overBy(missingResolved) > 0 ? (
                  <span role="status">{limitNote(missingResolved)}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onExtraColumnsChange(normalizeViewExtraColumns([...extraColumns, ...missingResolved]))
                    }
                    className="h-7 rounded border border-primary px-2 text-primary hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    Add resolved date columns
                  </button>
                )}
              </p>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                No resolved dates found. Use a View that also includes resolved or closed items to see them.
              </p>
            )
          ) : null}
        </>
      )}
    </section>
  );
}
