import { describe, expect, it } from "vitest";
import type { WorkItemSummary } from "@/lib/azdoCommands";
import {
  EMPTY_KEY,
  buildInsightsTable,
  parseAxisId,
  axisId,
  truncatePath,
  percent,
  type InsightsAxis,
} from "./computeWorkItemInsights";

const assignee: InsightsAxis = { kind: "builtin", id: "assignedTo" };
const state: InsightsAxis = { kind: "builtin", id: "state" };
const tags: InsightsAxis = { kind: "builtin", id: "tags" };
const rank: InsightsAxis = { kind: "field", referenceName: "Custom.BugRank" };
const area: InsightsAxis = { kind: "field", referenceName: "System.AreaPath" };

function item(id: number, patch: Partial<WorkItemSummary> = {}): WorkItemSummary {
  return {
    organizationId: "org",
    projectId: "p",
    projectName: "Web",
    id,
    title: `Bug ${id}`,
    workItemType: "Bug",
    state: "Active",
    assignedTo: "Aki <aki@example.com>",
    changedDate: null,
    webUrl: null,
    tags: null,
    extraFields: [],
    depth: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
    ...patch,
  };
}

describe("buildInsightsTable", () => {
  it("counts assignee by state and keeps unassigned last", () => {
    const table = buildInsightsTable(
      [
        item(1),
        item(2, { state: "New" }),
        item(3, { assignedTo: "Mori" }),
        item(4, { assignedTo: null }),
        item(5, { assignedTo: null }),
        item(6, { assignedTo: null }),
      ],
      assignee,
      state,
    );
    expect(table.rows.map((r) => [r.key, r.total])).toEqual([
      ["Aki", 2],
      ["Mori", 1],
      [EMPTY_KEY, 3],
    ]);
    expect(table.columnKeys).toEqual(["Active", "New"]);
    expect(table.rows[0]!.cells.get("New")?.count).toBe(1);
  });

  it("aggregates a user-defined field case-insensitively", () => {
    const field = (value: string | null) => [{ referenceName: "custom.bugrank", value }];
    const table = buildInsightsTable(
      [
        item(1, { extraFields: field("A") }),
        item(2, { extraFields: field("A") }),
        item(3, { extraFields: field("B") }),
        item(4),
      ],
      rank,
      state,
    );
    expect(table.rows.map((r) => [r.key, r.total])).toEqual([
      ["A", 2],
      ["B", 1],
      [EMPTY_KEY, 1],
    ]);
  });

  it("keeps a literal (none) tag separate from items without tags", () => {
    const items = [item(1, { tags: "(none); needs-triage" }), item(2, {}), item(3, { tags: " ; " })];
    const table = buildInsightsTable(items, tags, state);
    expect(table.rows.find((row) => row.key === "(none)")?.total).toBe(1);
    expect(table.rows.find((row) => row.key === EMPTY_KEY)?.total).toBe(2);
    expect(buildInsightsTable(items, state, tags).columnKeys).toContainEqual("(none)");
  });

  it("splits tags and counts each tag", () => {
    const table = buildInsightsTable(
      [item(1, { tags: "ui; perf" }), item(2, { tags: "ui" })],
      tags,
      state,
    );
    expect(table.rows.map((r) => [r.key, r.total])).toEqual([
      ["ui", 2],
      ["perf", 1],
    ]);
    expect(table.itemCount).toBe(2);
  });

  it("shortens area paths to the requested depth", () => {
    const field = (value: string) => [{ referenceName: "System.AreaPath", value }];
    const table = buildInsightsTable(
      [
        item(1, { extraFields: field("Web\\Auth\\Login") }),
        item(2, { extraFields: field("Web\\Auth\\Token") }),
        item(3, { extraFields: field("Web\\Billing") }),
      ],
      area,
      state,
      { pathDepth: 2 },
    );
    expect(table.rows.map((r) => [r.key, r.total])).toEqual([
      ["Web\\Auth", 2],
      ["Web\\Billing", 1],
    ]);
    expect(table.maxCell).toBe(2);
  });
});

describe("helpers", () => {
  it("round-trips axis ids and rejects unknown ones", () => {
    expect(parseAxisId(axisId(rank))).toEqual(rank);
    expect(parseAxisId(axisId(state))).toEqual(state);
    expect(parseAxisId("b:nope")).toBeNull();
    expect(parseAxisId("x")).toBeNull();
  });

  it("truncates paths and computes percent", () => {
    expect(truncatePath("A\\B\\C", 2)).toBe("A\\B");
    expect(truncatePath("A", 2)).toBe("A");
    expect(truncatePath("A\\B", 0)).toBe("A\\B");
    expect(percent(1, 3)).toBe(33);
    expect(percent(1, 0)).toBe(0);
  });
});

import { buildHighlights, insightsToMarkdown } from "./computeWorkItemInsights";

describe("highlights and markdown", () => {
  const items = [item(1), item(2), item(3, { assignedTo: null }), item(4, { assignedTo: null }), item(5, { assignedTo: "Mori" })];

  it("calls out unassigned share and the largest holder", () => {
    const dist = buildInsightsTable(items, assignee, state);
    const heat = buildInsightsTable(items, assignee, state);
    const text = buildHighlights(dist, true, heat, "Assignee", "State").map((h) => h.text);
    expect(text).toContain("2 items (40%) have no assignee.");
    expect(text).toContain("Aki holds 2 items (40%).");
  });

  it("renders a markdown table with totals", () => {
    const md = insightsToMarkdown(buildInsightsTable(items, assignee, state), "Assignee", "State");
    expect(md.split("\n")[0]).toBe("| Assignee \\ State | Active | Total |");
    expect(md).toContain("| Aki | 2 | 2 |");
  });
});

import { buildTrend, weekStart } from "./computeWorkItemInsights";

describe("buildTrend", () => {
  const now = Date.parse("2026-11-26T12:00:00Z"); // Thursday
  const dated = (id: number, created: string, resolved: string | null, area: string) =>
    item(id, {
      extraFields: [
        { referenceName: "System.CreatedDate", value: created },
        { referenceName: "Microsoft.VSTS.Common.ResolvedDate", value: resolved },
        { referenceName: "System.AreaPath", value: area },
      ],
    });

  it("finds Monday as the week start", () => {
    expect(new Date(weekStart(now)).toISOString()).toBe("2026-11-23T00:00:00.000Z");
  });

  it("counts opened and resolved per week per area and ignores out-of-window dates", () => {
    const trend = buildTrend(
      [
        dated(1, "2026-11-24T01:00:00Z", null, "Web\\Auth\\A"),
        dated(2, "2026-11-17T01:00:00Z", "2026-11-25T01:00:00Z", "Web\\Auth\\B"),
        dated(3, "2026-01-01T00:00:00Z", null, "Web\\Billing"),
      ],
      area,
      { weeks: 4, now, pathDepth: 2 },
    );
    expect(trend.weekStarts).toHaveLength(4);
    const all = trend.series[0]!;
    expect(all.opened).toEqual([0, 0, 1, 1]);
    expect(all.resolved).toEqual([0, 0, 0, 1]);
    const auth = trend.series.find((s) => s.key === "Web\\Auth")!;
    expect(auth.opened).toEqual([0, 0, 1, 1]);
    expect(trend.hasCreated).toBe(true);
    expect(trend.hasResolved).toBe(true);
  });
});

describe("review follow-ups", () => {
  const custom: InsightsAxis = { kind: "field", referenceName: "Custom.Note" };
  const withNote = (id: number, value: string) =>
    item(id, { extraFields: [{ referenceName: "Custom.Note", value }] });

  it("only strips an e-mail suffix from identity-like values", () => {
    const table = buildInsightsTable(
      [withNote(1, "Vector <3>"), withNote(2, "Aki <aki@example.com>")],
      custom,
      state,
    );
    expect(table.rows.map((r) => r.key).sort()).toEqual(["Aki", "Vector <3>"]);
  });

  it("uses the exact ratio, not the rounded percent, for highlight thresholds", () => {
    // 39 of 200 items unassigned is 19.5%, which rounds to 20% but is below the threshold.
    const items = [
      ...Array.from({ length: 39 }, (_, i) => item(i, { assignedTo: null })),
      ...Array.from({ length: 80 }, (_, i) => item(100 + i, { assignedTo: `P${i % 20}` })),
      ...Array.from({ length: 81 }, (_, i) => item(300 + i, { assignedTo: `Q${i % 30}` })),
    ];
    const dist = buildInsightsTable(items, assignee, state);
    const texts = buildHighlights(dist, true, dist, "Assignee", "State").map((h) => h.text);
    expect(texts.some((t) => t.includes("no assignee"))).toBe(false);
  });

  it("escapes backslashes in markdown cells", () => {
    const md = insightsToMarkdown(
      buildInsightsTable([withNote(1, "Proj\\_x")], custom, state),
      "Note",
      "State",
    );
    expect(md).toContain("| Proj\\\\_x |");
  });
});

describe("insights regressions", () => {
  const assignee = { kind: "builtin", id: "assignedTo" } as const;
  const tags = { kind: "builtin", id: "tags" } as const;

  it("keeps assignees with the same display name apart", () => {
    const table = buildInsightsTable(
      [
        item(1, { assignedTo: "Aki", assignedToUniqueName: "0@example.org" }),
        item(2, { assignedTo: "Aki", assignedToUniqueName: "1@example.org" }),
        item(3, { assignedTo: "Ben", assignedToUniqueName: "ben@example.org" }),
      ],
      assignee,
      state,
    );
    expect(table.rows.map((row) => row.key)).toEqual(["Aki (0@example.org)", "Aki (1@example.org)", "Ben"]);
  });

  it("separates a tag called All from the total", () => {
    const created = [{ referenceName: "System.CreatedDate", value: "2026-01-06T00:00:00Z" }];
    const trend = buildTrend(
      [item(1, { tags: "All", extraFields: created }), item(2, { tags: "Team", extraFields: created })],
      tags,
      { weeks: 1, now: Date.parse("2026-01-07T00:00:00Z") },
    );
    expect(trend.series.map((s) => [s.key, !!s.total, s.opened[0]])).toEqual([
      ["All", true, 2],
      ["All", false, 1],
      ["Team", false, 1],
    ]);
  });

  it("keeps a multi-line value on one Markdown row", () => {
    const field = { kind: "field", referenceName: "Custom.Note" } as const;
    const table = buildInsightsTable(
      [item(1, { extraFields: [{ referenceName: "Custom.Note", value: "one\r\ntwo" }] })],
      field,
      state,
    );
    expect(insightsToMarkdown(table, "Note", "State").split("\n")).toHaveLength(3);
  });
});

