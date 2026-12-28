import type {
  PipelineApprovalSummary,
  PipelineDefinitionDetail,
  PipelineVariable,
} from "@/lib/azdoCommands";

export function demoPipelineProjects() {
  return [
    { id: "demo-project", name: "Demo Project" },
    { id: "demo-tools", name: "Tooling" },
  ];
}

export function demoPipelineDefinitions() {
  return [
    { id: 1, name: "CI" },
    { id: 2, name: "Nightly" },
  ];
}

const decidedApprovals = new Set<string>();

type DemoApprovalScope = { organizationId?: string; projectId: string };

function demoApprovalKey({ organizationId = "contoso", projectId }: DemoApprovalScope, approvalId: string) {
  return JSON.stringify([organizationId, projectId, approvalId]);
}

export function demoPipelineApprovals(scope: DemoApprovalScope): PipelineApprovalSummary[] {
  const pending: PipelineApprovalSummary[] = [
    {
      id: "demo-approval-1",
      status: "pending",
      instructions: "Approve to deploy to Production.",
      minRequiredApprovers: 1,
      executionOrder: "anyOrder",
      createdOn: "2026-05-27T07:30:00Z",
      assignedApprovers: ["Demo User"],
      pipelineName: "web-deploy",
      runName: "20260527.3",
    },
    {
      id: "demo-approval-2",
      status: "pending",
      instructions: null,
      minRequiredApprovers: 2,
      executionOrder: "inSequence",
      createdOn: "2026-05-27T06:10:00Z",
      assignedApprovers: ["Demo User", "Grace Chen"],
      pipelineName: null,
      runName: null,
    },
  ];
  return pending.filter((approval) => !decidedApprovals.has(demoApprovalKey(scope, approval.id)));
}

export function demoUpdatePipelineApproval(input: DemoApprovalScope & {
  approvalId: string;
  status: "approved" | "rejected";
}): PipelineApprovalSummary[] {
  const approval = demoPipelineApprovals(input).find(({ id }) => id === input.approvalId);
  if (!approval) throw new Error("Approval is no longer pending");
  decidedApprovals.add(demoApprovalKey(input, approval.id));
  return [{ ...approval, status: input.status }];
}

export function demoPipelineRuns() {
  return [
    {
      organizationId: "contoso",
      projectId: "demo-project",
      projectName: "Demo Project",
      buildId: 1001,
      buildNumber: "20260613.3",
      definitionId: 1,
      definitionName: "CI",
      status: "completed",
      result: "succeeded",
      sourceBranch: "refs/heads/main",
      reason: "individualCI",
      requestedFor: "Demo User",
      queueTime: "2026-06-13T09:00:00Z",
      startTime: "2026-06-13T09:00:05Z",
      finishTime: "2026-06-13T09:04:00Z",
      webUrl: "https://dev.azure.com/contoso/Demo%20Project/_build/results?buildId=1001",
    },
    {
      organizationId: "contoso",
      projectId: "demo-project",
      projectName: "Demo Project",
      buildId: 1002,
      buildNumber: "20260613.4",
      definitionId: 1,
      definitionName: "CI",
      status: "completed",
      result: "failed",
      sourceBranch: "refs/heads/feature/login",
      reason: "pullRequest",
      requestedFor: "Demo User",
      queueTime: "2026-06-13T10:00:00Z",
      startTime: "2026-06-13T10:00:05Z",
      finishTime: "2026-06-13T10:02:30Z",
      webUrl: "https://dev.azure.com/contoso/Demo%20Project/_build/results?buildId=1002",
    },
    {
      organizationId: "contoso",
      projectId: "demo-project",
      projectName: "Demo Project",
      buildId: 1003,
      buildNumber: "20260613.5",
      definitionId: 2,
      definitionName: "Nightly",
      status: "inProgress",
      result: null,
      sourceBranch: "refs/heads/main",
      reason: "schedule",
      requestedFor: "Scheduler",
      queueTime: "2026-06-13T11:00:00Z",
      startTime: "2026-06-13T11:00:05Z",
      finishTime: null,
      webUrl: "https://dev.azure.com/contoso/Demo%20Project/_build/results?buildId=1003",
    },
  ];
}

// Test totals per demo build: 1002 (the failed run) lists failures, a running
// build has published nothing yet, the rest pass.
export function demoPipelineTestResults(buildId: number) {
  if (buildId === 1002) {
    return {
      total: 128,
      passed: 124,
      failed: 3,
      other: 1,
      failedTests: [
        {
          name: "RegistryClient.pushes layers in order",
          runName: "Unit tests",
          errorMessage: "Expected 3 layers but found 2 (RegistryClient.test.ts:42)",
          durationMs: 214,
        },
        {
          name: "RegistryClient.retries on 503",
          runName: "Unit tests",
          errorMessage: "Timeout of 5000ms exceeded",
          durationMs: 5003,
        },
        { name: "Publish.skips unchanged artifacts", runName: "Unit tests", errorMessage: null, durationMs: null },
      ],
      truncated: false,
    };
  }
  if (buildId === 1003) {
    return { total: 0, passed: 0, failed: 0, other: 0, failedTests: [], truncated: false };
  }
  return { total: 128, passed: 127, failed: 0, other: 1, failedTests: [], truncated: false };
}

// Flaky comparison for the demo pipeline: of build 1002's failures, one is a
// known flaky test, one broke recently, one is new in the compared window.
export function demoFlakyTests() {
  return {
    comparedRuns: 10,
    skippedRuns: 0,
    tests: [
      {
        name: "RegistryClient.retries on 503",
        kind: "flaky",
        failedRuns: 3,
        observedRuns: 10,
        sinceBuildId: null,
        sinceBuildNumber: null,
      },
      {
        name: "RegistryClient.pushes layers in order",
        kind: "newFailure",
        failedRuns: 2,
        observedRuns: 10,
        sinceBuildId: 997,
        sinceBuildNumber: "20260612.3",
      },
      {
        name: "Publish.skips unchanged artifacts",
        kind: "unstable",
        failedRuns: 4,
        observedRuns: 10,
        sinceBuildId: null,
        sinceBuildNumber: null,
      },
    ],
  };
}

type DemoTimelineNode = {
  id: string;
  parentId: string | null;
  nodeType: string;
  name: string;
  state: string;
  result: string | null;
  logId: number | null;
  errorCount?: number;
  warningCount?: number;
};

// A failed run gets a realistic multi-stage tree (a folded-away successful
// branch, a failing job with tasks, and a skipped stage) so the browser
// preview exercises timeline folding and "first failure".
function demoFailedTimeline(): DemoTimelineNode[] {
  return [
    { id: "stage-1", parentId: null, nodeType: "Stage", name: "Build", state: "completed", result: "failed", logId: null, errorCount: 2 },
    { id: "job-setup", parentId: "stage-1", nodeType: "Job", name: "Setup", state: "completed", result: "succeeded", logId: 11 },
    { id: "task-checkout", parentId: "job-setup", nodeType: "Task", name: "Checkout", state: "completed", result: "succeeded", logId: 12 },
    { id: "task-restore", parentId: "job-setup", nodeType: "Task", name: "Restore packages", state: "completed", result: "succeeded", logId: 13 },
    { id: "job-test", parentId: "stage-1", nodeType: "Job", name: "Unit tests", state: "completed", result: "succeeded", logId: 14 },
    { id: "job-publish", parentId: "stage-1", nodeType: "Job", name: "Publish", state: "completed", result: "failed", logId: 15, errorCount: 2 },
    { id: "task-pack", parentId: "job-publish", nodeType: "Task", name: "Pack", state: "completed", result: "succeeded", logId: 16 },
    { id: "task-push", parentId: "job-publish", nodeType: "Task", name: "Push to registry", state: "completed", result: "failed", logId: 17, errorCount: 2 },
    { id: "stage-2", parentId: null, nodeType: "Stage", name: "Deploy", state: "completed", result: "canceled", logId: null },
  ];
}

export function demoPipelineRunDetail(buildId: number) {
  const runs = demoPipelineRuns();
  const run = runs.find((r) => r.buildId === buildId) ?? runs[0];
  if (run.result === "failed") {
    return {
      run,
      timelineUnavailable: false,
      timeline: demoFailedTimeline().map((node, index) => ({
        ...node,
        identifier: node.nodeType === "Stage" ? node.name.replace(/\W+/g, "_") : null,
        errorCount: node.errorCount ?? 0,
        warningCount: 0,
        startTime: run.startTime,
        finishTime: run.finishTime,
        order: index + 1,
      })),
    };
  }
  return {
    run,
    timelineUnavailable: false,
    timeline: [
      {
        id: "stage-1",
        parentId: null,
        nodeType: "Stage",
        name: "Build",
        identifier: "Build",
        state: "completed",
        result: run.result ?? "succeeded",
        startTime: run.startTime,
        finishTime: run.finishTime,
        logId: null,
        errorCount: 0,
        warningCount: 0,
        order: 1,
      },
      {
        id: "job-1",
        parentId: "stage-1",
        nodeType: "Job",
        name: "Compile",
        identifier: null,
        state: "completed",
        result: run.result ?? "succeeded",
        startTime: run.startTime,
        finishTime: run.finishTime,
        logId: 7,
        errorCount: 0,
        warningCount: 0,
        order: 1,
      },
      // A running run is in its second stage, with one more to come.
      ...(run.status === "inProgress"
        ? [
            { name: "Deploy", state: "inProgress" },
            { name: "Verify", state: "pending" },
          ].map(({ name, state }, index) => ({
            id: `stage-${index + 2}`,
            parentId: null,
            nodeType: "Stage",
            name,
            identifier: name,
            state,
            result: null,
            startTime: state === "pending" ? null : run.startTime,
            finishTime: null,
            logId: null,
            errorCount: 0,
            warningCount: 0,
            order: index + 2,
          }))
        : []),
    ],
  };
}

export function demoPipelineRunProgress(buildId: number) {
  const stages = demoPipelineRunDetail(buildId).timeline.filter((node) => node.nodeType === "Stage");
  const index = stages.findIndex((stage) => stage.state === "inProgress");
  return index < 0
    ? null
    : { stage: stages[index].name, position: index + 1, total: stages.length, waiting: false };
}

export function demoPipelineLogTail(logId: number) {
  if (logId === 17) {
    return {
      lines: [
        "2026-06-13T10:02:10.0000000Z Starting: Push to registry",
        "2026-06-13T10:02:11.1000000Z Login Succeeded",
        "2026-06-13T10:02:12.2000000Z Pushing web:20260613.4 ...",
        "2026-06-13T10:02:13.3000000Z ##[warning]Layer already exists, skipping",
        "2026-06-13T10:02:14.4000000Z ##[error]unauthorized: authentication required",
        "2026-06-13T10:02:14.5000000Z ##[error]Process completed with exit code 1.",
        "2026-06-13T10:02:14.6000000Z 0 errors reported by lint (not a failure line)",
        "2026-06-13T10:02:14.7000000Z Finishing: Push to registry",
      ],
      firstLine: 1,
      truncated: false,
    };
  }
  if (logId >= 11 && logId <= 16) {
    return { lines: ["Starting step", "Step completed successfully"], firstLine: 1, truncated: false };
  }
  return { lines: ["[command] npm run build", "ERROR: build failed (exit 1)"], firstLine: 1, truncated: false };
}

// Definitions are cached per session so edits made through
// `demoUpdatePipelineDefinition` remain visible on subsequent reads.
const demoDefinitionStore = new Map<number, PipelineDefinitionDetail>();

function buildDemoPipelineDefinitionDetail(definitionId: number): PipelineDefinitionDetail {
  if (definitionId === 2) {
    return {
      definitionId: 2,
      name: "Nightly",
      revision: 1,
      triggers: [
        {
          triggerType: "schedule",
          branchFilters: ["+refs/heads/main"],
          pathFilters: [],
        },
      ],
      variables: [
        {
          name: "BuildConfiguration",
          value: "Release",
          isSecret: false,
          allowOverride: true,
        },
      ],
      // Demo mode has no repository catalog to resolve branches against, so
      // the Queue run branch field falls back to free-text entry.
      repository: null,
    };
  }
  return {
    definitionId: 1,
    name: "CI",
    revision: 1,
    triggers: [
      {
        triggerType: "continuousIntegration",
        branchFilters: ["+refs/heads/main"],
        pathFilters: ["-/docs"],
      },
      {
        triggerType: "pullRequest",
        branchFilters: ["+refs/heads/main"],
        pathFilters: [],
      },
    ],
    variables: [
      {
        name: "BuildConfiguration",
        value: "Debug",
        isSecret: false,
        allowOverride: true,
      },
      {
        name: "DeployApiKey",
        value: null,
        isSecret: true,
        allowOverride: false,
      },
    ],
    repository: null,
  };
}

export function demoPipelineDefinitionDetail(definitionId: number): PipelineDefinitionDetail {
  const existing = demoDefinitionStore.get(definitionId);
  if (existing) {
    return existing;
  }
  const created = buildDemoPipelineDefinitionDetail(definitionId);
  demoDefinitionStore.set(definitionId, created);
  return created;
}

export function demoUpdatePipelineDefinition(input: {
  definitionId?: number;
  baseRevision?: number;
  variables?: { name: string; value?: string | null; allowOverride: boolean }[];
  ciTrigger?: { enabled: boolean; branchFilters: string[]; pathFilters: string[] } | null;
}): PipelineDefinitionDetail {
  const definitionId = input.definitionId ?? 1;
  const current = demoPipelineDefinitionDetail(definitionId);
  const revision = current.revision ?? 1;
  if (input.baseRevision != null && input.baseRevision !== revision) {
    throw new Error("the pipeline definition was changed after you opened it");
  }

  const secretVariables = current.variables.filter((variable) => variable.isSecret);
  const nextVariables: PipelineVariable[] = [
    ...secretVariables,
    ...(input.variables ?? []).map((variable) => ({
      name: variable.name,
      value: variable.value ?? null,
      isSecret: false,
      allowOverride: variable.allowOverride,
    })),
  ].sort((a, b) => a.name.localeCompare(b.name));

  let nextTriggers = current.triggers;
  if (input.ciTrigger) {
    const { enabled, branchFilters, pathFilters } = input.ciTrigger;
    const otherTriggers = current.triggers.filter(
      (trigger) => trigger.triggerType !== "continuousIntegration",
    );
    nextTriggers = enabled
      ? [...otherTriggers, { triggerType: "continuousIntegration", branchFilters, pathFilters }]
      : otherTriggers;
  }

  const updated: PipelineDefinitionDetail = {
    ...current,
    revision: revision + 1,
    variables: nextVariables,
    triggers: nextTriggers,
  };
  demoDefinitionStore.set(definitionId, updated);
  return updated;
}

export function demoPipelineRunsFiltered(input?: {
  definitionId?: number;
  branch?: string;
  result?: string;
  requestedForMe?: boolean;
}) {
  let runs = demoPipelineRuns();
  // The real backend passes `definitions=<id>`, returning only that pipeline's runs.
  if (input?.definitionId != null) {
    runs = runs.filter((run) => run.definitionId === input.definitionId);
  }
  if (input?.branch) {
    const needle = input.branch.toLowerCase();
    runs = runs.filter((run) => run.sourceBranch.toLowerCase().includes(needle));
  }
  if (input?.result) {
    runs = runs.filter((run) => run.result === input.result);
  }
  if (input?.requestedForMe) {
    runs = runs.filter((run) => run.requestedFor === "Demo User");
  }
  return runs;
}
