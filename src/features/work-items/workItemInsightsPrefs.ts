/** Per-view Insights settings kept in localStorage (best effort). */
export type InsightsPrefs = {
  groupBy: string;
  colorBy: string;
  heatRows: string | null;
  heatCols: string | null;
  pathDepth: number;
  weeks: number;
};

export const DEFAULT_INSIGHTS_PREFS: InsightsPrefs = {
  groupBy: "b:assignedTo",
  colorBy: "b:state",
  heatRows: null,
  heatCols: null,
  pathDepth: 2,
  weeks: 8,
};

const PREFIX = "azdodeck:workItemInsights:";

const str = (v: unknown, fallback: string) => (typeof v === "string" && v ? v : fallback);
const optStr = (v: unknown) => (typeof v === "string" && v ? v : null);
const int = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;

export function loadInsightsPrefs(viewId: string): InsightsPrefs {
  try {
    const raw = window.localStorage.getItem(PREFIX + viewId);
    if (!raw) return DEFAULT_INSIGHTS_PREFS;
    const v = JSON.parse(raw) as Record<string, unknown>;
    return {
      groupBy: str(v.groupBy, DEFAULT_INSIGHTS_PREFS.groupBy),
      colorBy: str(v.colorBy, DEFAULT_INSIGHTS_PREFS.colorBy),
      heatRows: optStr(v.heatRows),
      heatCols: optStr(v.heatCols),
      pathDepth: int(v.pathDepth, 1, 4, DEFAULT_INSIGHTS_PREFS.pathDepth),
      weeks: int(v.weeks, 4, 26, DEFAULT_INSIGHTS_PREFS.weeks),
    };
  } catch {
    return DEFAULT_INSIGHTS_PREFS;
  }
}

export function saveInsightsPrefs(viewId: string, prefs: InsightsPrefs): void {
  try {
    window.localStorage.setItem(PREFIX + viewId, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable; the settings then last for the session only.
  }
}
