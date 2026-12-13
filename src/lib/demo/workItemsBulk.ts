import type { WorkItemSummary } from "@/lib/azdoCommands";

/**
 * Two hundred deterministic fake bugs with deliberately uneven spread
 * (assignee, area, bug rank, severity, dates) so the Insights layout has
 * something to show. Only returned for queries that mention `Custom.BugRank`,
 * so the small shared fixtures other screens rely on stay untouched.
 */
export const DEMO_BULK_QUERY_MARKER = "custom.bugrank";

const DAY = 86_400_000;
const PEOPLE = [
  { name: "Alice Johnson", weight: 30 },
  { name: "Bob Tanaka", weight: 18 },
  { name: "Carol Wang", weight: 14 },
  { name: "Eve Nakamura", weight: 10 },
  { name: "Frank Lee", weight: 8 },
  { name: "Grace Chen", weight: 6 },
  { name: "Demo User", weight: 4 },
  { name: null, weight: 20 },
] as const;
const AREAS: { path: string; weight: number }[] = [
  { path: "Auth\\Login", weight: 20 },
  { path: "Auth\\Token", weight: 12 },
  { path: "Billing\\Invoice", weight: 16 },
  { path: "Billing\\Payment", weight: 10 },
  { path: "Search\\Index", weight: 12 },
  { path: "Search\\Query", weight: 6 },
  { path: "Notifications", weight: 8 },
  { path: "Settings", weight: 4 },
];
const RANKS = [
  { v: "A", weight: 14 },
  { v: "B", weight: 30 },
  { v: "C", weight: 34 },
  { v: "D", weight: 16 },
  { v: null, weight: 6 },
];
const SEVERITIES = [
  { v: "1 - Critical", weight: 8 },
  { v: "2 - High", weight: 26 },
  { v: "3 - Medium", weight: 46 },
  { v: "4 - Low", weight: 20 },
];
const IMPACTS = [
  { v: "High", weight: 22 },
  { v: "Medium", weight: 40 },
  { v: "Low", weight: 38 },
];
const STATES = [
  { v: "New", weight: 16 },
  { v: "Active", weight: 38 },
  { v: "Resolved", weight: 20 },
  { v: "Closed", weight: 26 },
];
const PROJECTS = [
  { id: "platform", name: "Platform", weight: 55 },
  { id: "mobile", name: "Mobile", weight: 45 },
];
const TOPICS = [
  "ログイン後にセッションが切れる",
  "請求書の合計が1円ずれる",
  "検索結果が重複して表示される",
  "通知が二重に届く",
  "設定が保存されない",
  "トークン更新で 401 が続く",
  "支払い確認画面が固まる",
  "インデックス再構築が終わらない",
  "ダークモードで文字が読めない",
  "CSV 出力で文字化けする",
];


function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pick<T>(next: () => number, items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let r = next() * total;
  for (const item of items) {
    r -= weight(item);
    if (r < 0) return item;
  }
  return items[items.length - 1]!;
}

const fieldsById = new Map<number, Record<string, string | null>>();
let cache: WorkItemSummary[] | null = null;

export function demoBulkBugs(): WorkItemSummary[] {
  if (cache) return cache;
  const next = rng(20261129);
  const now = Date.now();
  const items: WorkItemSummary[] = [];
  for (let i = 0; i < 200; i += 1) {
    const id = 2000 + i;
    const project = pick(next, PROJECTS, (p) => p.weight);
    const person = pick(next, PEOPLE, (p) => p.weight);
    const area = pick(next, AREAS, (a) => a.weight);
    const rank = pick(next, RANKS, (r) => r.weight);
    const severity = pick(next, SEVERITIES, (s) => s.weight);
    const impact = pick(next, IMPACTS, (s) => s.weight);
    const state = pick(next, STATES, (s) => s.weight).v;
    // Newer bugs are more common, with a burst of Auth bugs a few weeks ago.
    const burst = area.path.startsWith("Auth") && next() < 0.4;
    const age = burst ? 21 + next() * 14 : Math.pow(next(), 1.6) * 110;
    const created = now - age * DAY;
    const resolved =
      state === "Resolved" || state === "Closed"
        ? Math.min(now, created + (2 + next() * 25) * DAY)
        : null;
    const topic = TOPICS[Math.floor(next() * TOPICS.length)]!;
    fieldsById.set(id, {
      "System.AreaPath": `${project.name}\\${area.path}`,
      "Custom.BugRank": rank.v ?? null,
      "Microsoft.VSTS.Common.Severity": severity.v,
      "Custom.CustomerImpact": impact.v,
      "System.CreatedDate": new Date(created).toISOString(),
      "Microsoft.VSTS.Common.ResolvedDate": resolved ? new Date(resolved).toISOString() : null,
      "Microsoft.VSTS.Common.ClosedDate": state === "Closed" && resolved ? new Date(resolved).toISOString() : null,
    });
    items.push({
      organizationId: "contoso",
      projectId: project.id,
      projectName: project.name,
      id,
      title: `[${area.path.split("\\")[0]}] ${topic}`,
      workItemType: "Bug",
      state: state ?? "Active",
      assignedTo: person.name,
      changedDate: new Date(resolved ?? created).toISOString(),
      webUrl: `https://dev.azure.com/contoso/${project.name}/_workitems/edit/${id}`,
      tags: next() < 0.3 ? "regression" : next() < 0.15 ? "needs-triage" : null,
      extraFields: [],
      depth: null,
      hasActivePullRequest: false,
      hasDraftPullRequest: false,
    });
  }
  cache = items;
  return items;
}

/** Value of a bulk bug's field, or `undefined` when `id` is not a bulk bug. */
export function demoBulkFieldValue(id: number, referenceName: string): string | null | undefined {
  demoBulkBugs();
  const fields = fieldsById.get(id);
  if (!fields) return undefined;
  const wanted = referenceName.toLowerCase();
  for (const [key, value] of Object.entries(fields)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return null;
}
