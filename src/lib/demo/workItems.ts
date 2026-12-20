import type {
  CreateWorkItemInput,
  ProjectQueryOption,
  RunWorkItemQueryInput,
  SearchWorkItemsInput,
  WorkItemProjectOption,
  WorkItemSummary,
} from "@/lib/azdoCommands";
import {
  applyWorkItemScenario,
} from "@/lib/azdoDemoHarness";
import { DEMO_BULK_QUERY_MARKER, demoBulkBugs, demoBulkFieldValue } from "@/lib/demo/workItemsBulk";


// Demo seed rows omit the derived `extraFields`/`depth` and treat `tags` as
// optional so most fixtures can skip it; `withEmptyExtraFields` fills the gaps.
type WorkItemSeed = Omit<
  WorkItemSummary,
  "extraFields" | "depth" | "tags" | "hasActivePullRequest" | "hasDraftPullRequest"
> & {
  tags?: string | null;
  hasActivePullRequest?: boolean;
  hasDraftPullRequest?: boolean;
};

export function withEmptyExtraFields(items: WorkItemSeed[]): WorkItemSummary[] {
  return items.map((item) => ({
    tags: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
    ...item,
    extraFields: [],
    depth: null,
  }));
}

// Work items created in this browser session via the create dialog. Prepended
// to demoWorkItems/demoMyWorkItems so creations persist across refetches.
const demoCreatedWorkItems: WorkItemSummary[] = [];
let nextDemoCreatedWorkItemId = 900;

export function demoCreateWorkItem(input?: CreateWorkItemInput): WorkItemSummary {
  const title = input?.title.trim() ?? "";
  if (!title) throw new Error("title is required");
  const workItemType = input?.workItemType.trim() || "Task";
  const projectId = input?.projectId ?? "platform";
  const projectName =
    demoWorkItemProjects().find((project) => project.projectId === projectId)
      ?.projectName ?? projectId;
  const id = nextDemoCreatedWorkItemId++;
  const created: WorkItemSummary = {
    organizationId: input?.organizationId ?? "contoso",
    projectId,
    projectName,
    id,
    title,
    workItemType,
    state: "New",
    assignedTo: input?.assignedTo?.trim() || null,
    changedDate: new Date().toISOString(),
    webUrl: `https://dev.azure.com/contoso/${encodeURIComponent(projectName)}/_workitems/edit/${id}`,
    tags: input?.tags?.length ? input.tags.join("; ") : null,
    extraFields: [],
    depth: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
  };
  demoCreatedWorkItems.unshift(created);
  return created;
}

export function demoWorkItems(input?: SearchWorkItemsInput): WorkItemSummary[] {
  const all: WorkItemSeed[] = [
    {
      organizationId: "contoso",
      projectId: "platform",
      projectName: "Platform",
      id: 123,
      title: "Validate onboarding with PAT credentials",
      workItemType: "Task",
      state: "Active",
      assignedTo: "Demo User",
      changedDate: "2026-05-27T08:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/123",
      hasActivePullRequest: true,
      hasDraftPullRequest: false,
    },
    {
      organizationId: "contoso",
      projectId: "platform",
      projectName: "Platform",
      id: 118,
      pullRequestIds: [101, 9001],
      title: "Rate limiting middleware causes 429 cascade on retries",
      workItemType: "Bug",
      state: "Active",
      assignedTo: "Alice Johnson",
      changedDate: "2026-05-26T15:30:00Z",
      webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/118",
      tags: "regression; needs-triage",
    },
    {
      organizationId: "contoso",
      projectId: "platform",
      projectName: "Platform",
      id: 110,
      pullRequestIds: [102],
      title: "Migrate token signing to RS256",
      workItemType: "User Story",
      state: "Resolved",
      assignedTo: "Bob Tanaka",
      changedDate: "2026-05-25T09:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/110",
      tags: "security",
    },
    {
      organizationId: "contoso",
      projectId: "platform",
      projectName: "Platform",
      id: 95,
      title: "Add OpenTelemetry span propagation to API gateway",
      workItemType: "Feature",
      state: "New",
      assignedTo: "Grace Chen",
      changedDate: "2026-05-24T11:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/95",
    },
    {
      organizationId: "contoso",
      projectId: "mobile",
      projectName: "Mobile",
      id: 187,
      pullRequestIds: [103],
      title: "Fix crash on launch for Android 14",
      workItemType: "Bug",
      state: "Active",
      assignedTo: "Frank Lee",
      changedDate: "2026-05-26T14:30:00Z",
      webUrl: "https://dev.azure.com/contoso/Mobile/_workitems/edit/187",
    },
    {
      organizationId: "contoso",
      projectId: "mobile",
      projectName: "Mobile",
      id: 175,
      pullRequestIds: [104, 103],
      title: "Add biometric auth for payment screen",
      workItemType: "User Story",
      state: "Active",
      assignedTo: "Carol Wang",
      changedDate: "2026-05-25T16:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Mobile/_workitems/edit/175",
      hasActivePullRequest: true,
      hasDraftPullRequest: true,
    },
    {
      organizationId: "contoso",
      projectId: "mobile",
      projectName: "Mobile",
      id: 160,
      title: "Dark mode support for all screens",
      workItemType: "Feature",
      state: "New",
      assignedTo: null,
      changedDate: "2026-05-23T08:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Mobile/_workitems/edit/160",
    },
    {
      organizationId: "contoso",
      projectId: "infrastructure",
      projectName: "Infrastructure",
      id: 51,
      title: "Upgrade EKS cluster to 1.29",
      workItemType: "Epic",
      state: "Active",
      assignedTo: "Eve Nakamura",
      changedDate: "2026-05-27T07:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Infrastructure/_workitems/edit/51",
    },
    {
      organizationId: "contoso",
      projectId: "infrastructure",
      projectName: "Infrastructure",
      id: 44,
      pullRequestIds: [9001],
      title: "Set up Datadog APM for production workloads",
      workItemType: "Task",
      state: "Closed",
      assignedTo: "Eve Nakamura",
      changedDate: "2026-05-20T12:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Infrastructure/_workitems/edit/44",
    },
  ];

  const query = input?.query?.trim().toLowerCase();
  const stateFilter = new Set((input?.states ?? []).filter(Boolean));
  const typeFilter = new Set((input?.workItemTypes ?? []).filter(Boolean));
  const projectFilter = new Set((input?.projectIds ?? []).filter(Boolean));

  return [
    ...demoCreatedWorkItems,
    ...applyWorkItemScenario(withEmptyExtraFields(all)),
  ].filter((item) => {
    if (projectFilter.size > 0 && !projectFilter.has(item.projectId)) return false;
    if (stateFilter.size > 0 && !(item.state && stateFilter.has(item.state))) return false;
    if (typeFilter.size > 0 && !(item.workItemType && typeFilter.has(item.workItemType))) return false;
    if (query) {
      const textMatch = [item.title, item.projectName, item.workItemType ?? "", item.state ?? "", item.assignedTo ?? ""].some(
        (v) => v.toLowerCase().includes(query),
      );
      const idMatch = /^\d+$/.test(query) && String(item.id).startsWith(query);
      if (!textMatch && !idMatch) return false;
    }
    return true;
  });
}

export function demoMyWorkItems(): WorkItemSummary[] {
  const createdMine = demoCreatedWorkItems.filter(
    (item) => item.assignedTo === "Demo User",
  );
  return [...createdMine, ...applyWorkItemScenario(withEmptyExtraFields([
    {
      organizationId: "contoso",
      projectId: "platform",
      projectName: "Platform",
      id: 201,
      title: "Implement My Work Items panel",
      workItemType: "Task",
      state: "Active",
      assignedTo: "Demo User",
      changedDate: "2026-05-27T08:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/201",
    },
    {
      organizationId: "contoso",
      projectId: "platform",
      projectName: "Platform",
      id: 123,
      title: "Validate onboarding with PAT credentials",
      workItemType: "Task",
      state: "Active",
      assignedTo: "Demo User",
      changedDate: "2026-05-26T10:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/123",
      hasActivePullRequest: true,
      pullRequestIds: [101, 9001],
    },
    {
      organizationId: "contoso",
      projectId: "mobile",
      projectName: "Mobile",
      id: 187,
      title: "Fix crash on launch for Android 14",
      workItemType: "Bug",
      state: "Active",
      assignedTo: "Demo User",
      changedDate: "2026-05-25T14:30:00Z",
      webUrl: "https://dev.azure.com/contoso/Mobile/_workitems/edit/187",
      tags: "crash; android; needs-triage",
    },
    {
      organizationId: "contoso",
      projectId: "platform",
      projectName: "Platform",
      id: 155,
      title: "Write ADR for auth middleware rewrite",
      workItemType: "Task",
      state: "New",
      assignedTo: "Demo User",
      changedDate: "2026-05-24T10:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/155",
    },
    {
      organizationId: "contoso",
      projectId: "infrastructure",
      projectName: "Infrastructure",
      id: 51,
      title: "Upgrade EKS cluster to 1.29",
      workItemType: "Epic",
      state: "Active",
      assignedTo: "Demo User",
      changedDate: "2026-05-23T07:00:00Z",
      webUrl: "https://dev.azure.com/contoso/Infrastructure/_workitems/edit/51",
    },
  ]))];
}

export function demoWorkItemProjects(): WorkItemProjectOption[] {
  const projects = new Map<string, string>();
  for (const item of [...demoWorkItems(), ...demoMyWorkItems()]) {
    projects.set(item.projectId, item.projectName);
  }
  return [...projects.entries()]
    .map(([projectId, projectName]) => ({ projectId, projectName }))
    .sort((a, b) => a.projectName.localeCompare(b.projectName));
}

export function demoProjectQueries(): ProjectQueryOption[] {
  return [
    {
      id: "demo-query-active-bugs",
      name: "Active Bugs",
      folderPath: "Shared Queries",
      isPublic: true,
      wiql: [
        "SELECT [System.Id]",
        "FROM WorkItems",
        "WHERE [System.WorkItemType] = 'Bug'",
        "AND [System.State] <> 'Closed'",
        "ORDER BY [System.ChangedDate] DESC",
      ].join("\n"),
    },
    {
      id: "demo-query-current-sprint",
      name: "Current Sprint",
      folderPath: "Shared Queries/Team A",
      isPublic: true,
      wiql: [
        "SELECT [System.Id]",
        "FROM WorkItems",
        "WHERE [System.IterationPath] = @CurrentIteration",
        "ORDER BY [System.ChangedDate] DESC",
      ].join("\n"),
    },
    {
      id: "demo-query-my-open-items",
      name: "My Open Items",
      folderPath: "My Queries",
      isPublic: false,
      wiql: [
        "SELECT [System.Id]",
        "FROM WorkItems",
        "WHERE [System.AssignedTo] = @Me",
        "AND [System.State] <> 'Closed'",
        "ORDER BY [System.ChangedDate] DESC",
      ].join("\n"),
    },
    {
      id: "demo-query-insights-bugs",
      name: "Bugs by rank (Insights demo)",
      folderPath: "Shared Queries",
      isPublic: true,
      wiql: [
        "SELECT [System.Id]",
        "FROM WorkItems",
        "WHERE [System.WorkItemType] = 'Bug'",
        "AND [Custom.BugRank] <> ''",
        "ORDER BY [System.ChangedDate] DESC",
      ].join("\n"),
    },
  ];
}

export function demoRunWorkItemQuery(input?: RunWorkItemQueryInput): WorkItemSummary[] {
  const wiql = input?.wiql.toLowerCase() ?? "";
  let results = demoWorkItems({ projectIds: input?.projectId ? [input.projectId] : undefined });
  if (wiql.includes(DEMO_BULK_QUERY_MARKER)) {
    // Opt-in fake data set for the Insights layout; plain queries stay small.
    results = demoBulkBugs().filter((item) => !input?.projectId || item.projectId === input.projectId);
  }

  const stateMatch = /\[system\.state\]\s*=\s*'([^']+)'/.exec(wiql);
  if (stateMatch) {
    const state = stateMatch[1].toLowerCase();
    results = results.filter((item) => item.state?.toLowerCase() === state);
  }

  const typeMatch = /\[system\.workitemtype\]\s*=\s*'([^']+)'/.exec(wiql);
  if (typeMatch) {
    const workItemType = typeMatch[1].toLowerCase();
    results = results.filter((item) => item.workItemType?.toLowerCase() === workItemType);
  }

  const titleMatch = /\[system\.title\]\s+contains\s+'([^']+)'/.exec(wiql);
  if (titleMatch) {
    const term = titleMatch[1].toLowerCase();
    results = results.filter((item) => item.title.toLowerCase().includes(term));
  }

  const extraFields = input?.extraFields ?? [];
  const isLinkQuery = /\bfrom\s+workitemlinks\b/.test(wiql);
  return results.slice(0, input?.limit || undefined).map((item, index) => ({
    ...item,
    extraFields: extraFields.map((referenceName) => ({
      referenceName,
      value: demoExtraFieldValue(referenceName, item),
    })),
    depth: isLinkQuery ? (index % 3 === 0 ? 0 : 1) : null,
  }));
}

export function demoCountWorkItemQuery(
  input: RunWorkItemQueryInput | undefined,
  snoozed: ReadonlySet<string>,
): number {
  const limit = input?.limit || undefined;
  const rows = demoRunWorkItemQuery(input && limit ? { ...input, limit: limit + 1 } : input);
  const count = rows.slice(0, limit).filter((item) => !snoozed.has(String(item.id))).length;
  const extra = limit !== undefined ? rows[limit] : undefined;
  return count + Number(count === limit && extra !== undefined && !snoozed.has(String(extra.id)));
}

function demoExtraFieldValue(referenceName: string, item: WorkItemSummary): string | null {
  const bulk = demoBulkFieldValue(item.id, referenceName);
  if (bulk !== undefined) return bulk;
  const lower = referenceName.toLowerCase();
  if (lower.endsWith(".priority")) return String((item.id % 4) + 1);
  if (lower.endsWith(".storypoints")) return String((item.id % 8) + 1);
  if (lower.endsWith(".severity")) return `${(item.id % 4) + 1} - Medium`;
  if (lower === "system.areapath") return `${item.projectName}\\${["Auth", "Billing", "Search"][item.id % 3]}`;
  if (lower === "custom.customerimpact") return ["Low", "Medium", "High"][item.id % 3] ?? null;
  if (lower === "custom.releasetrain") return ["Tokyo", "Osaka", "Nagoya"][item.id % 3] ?? null;
  if (lower === "system.createddate") return demoDaysAgo((item.id * 5) % 50);
  if (lower === "microsoft.vsts.common.resolveddate") {
    return item.id % 3 === 0 ? demoDaysAgo((item.id * 3) % 30) : null;
  }
  if (lower === "system.iterationpath") return `${item.projectName}\\Sprint ${(item.id % 3) + 1}`;
  return null;
}

function demoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}
