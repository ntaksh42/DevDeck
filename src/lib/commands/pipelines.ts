import { z } from "zod";
import { invokeCommand } from "./runtime";

const pipelineProjectOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
});
const pipelineProjectOptionsSchema = z.array(pipelineProjectOptionSchema);
export type PipelineProjectOption = z.infer<typeof pipelineProjectOptionSchema>;

const pipelineDefinitionOptionSchema = z.object({
  id: z.number(),
  name: z.string(),
});
const pipelineDefinitionOptionsSchema = z.array(pipelineDefinitionOptionSchema);
export type PipelineDefinitionOption = z.infer<typeof pipelineDefinitionOptionSchema>;

const pipelineRunSummarySchema = z.object({
  organizationId: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  buildId: z.number(),
  buildNumber: z.string().nullable(),
  definitionId: z.number().nullable(),
  definitionName: z.string().nullable(),
  status: z.string().nullable(),
  result: z.string().nullable(),
  sourceBranch: z.string().nullable(),
  reason: z.string().nullable(),
  requestedFor: z.string().nullable(),
  queueTime: z.string().nullable(),
  startTime: z.string().nullable(),
  finishTime: z.string().nullable(),
  webUrl: z.string(),
});
const pipelineRunSummariesSchema = z.array(pipelineRunSummarySchema);
export type PipelineRunSummary = z.infer<typeof pipelineRunSummarySchema>;

const pipelineApprovalSummarySchema = z.object({
  id: z.string(),
  status: z.string(),
  instructions: z.string().nullable(),
  minRequiredApprovers: z.number(),
  executionOrder: z.string().nullable(),
  createdOn: z.string().nullable(),
  assignedApprovers: z.array(z.string()),
  /** The pipeline and its waiting run's build number, when the service sends them. */
  pipelineName: z.string().nullable().default(null),
  runName: z.string().nullable().default(null),
});
const pipelineApprovalSummariesSchema = z.array(pipelineApprovalSummarySchema);
export type PipelineApprovalSummary = z.infer<typeof pipelineApprovalSummarySchema>;

const timelineNodeSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  nodeType: z.string().nullable(),
  name: z.string().nullable(),
  /** Reference name; for a stage, what retryPipelineStage takes. */
  identifier: z.string().nullable().optional(),
  state: z.string().nullable(),
  result: z.string().nullable(),
  startTime: z.string().nullable(),
  finishTime: z.string().nullable(),
  logId: z.number().nullable(),
  errorCount: z.number(),
  warningCount: z.number(),
  order: z.number().nullable(),
});
export type TimelineNode = z.infer<typeof timelineNodeSchema>;

const pipelineRunDetailSchema = z.object({
  run: pipelineRunSummarySchema,
  timeline: z.array(timelineNodeSchema),
  timelineUnavailable: z.boolean().default(false),
});
export type PipelineRunDetail = z.infer<typeof pipelineRunDetailSchema>;

const pipelineLogTailSchema = z.object({
  lines: z.array(z.string()),
  /** The number the first of `lines` has in the whole log, from 1. */
  firstLine: z.number().int().positive(),
  truncated: z.boolean(),
});
export type PipelineLogTail = z.infer<typeof pipelineLogTailSchema>;

const pipelineTriggerSchema = z.object({
  triggerType: z.string().nullable(),
  branchFilters: z.array(z.string()),
  pathFilters: z.array(z.string()),
});
export type PipelineTrigger = z.infer<typeof pipelineTriggerSchema>;

const pipelineVariableSchema = z.object({
  name: z.string(),
  value: z.string().nullable(),
  isSecret: z.boolean(),
  allowOverride: z.boolean(),
});
export type PipelineVariable = z.infer<typeof pipelineVariableSchema>;

const pipelineDefinitionRepositorySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
});
export type PipelineDefinitionRepository = z.infer<
  typeof pipelineDefinitionRepositorySchema
>;

const pipelineDefinitionDetailSchema = z.object({
  definitionId: z.number(),
  name: z.string(),
  /** Increases with every saved change of the definition. */
  revision: z.number().nullable().optional(),
  triggers: z.array(pipelineTriggerSchema),
  variables: z.array(pipelineVariableSchema),
  repository: pipelineDefinitionRepositorySchema.nullable(),
});
export type PipelineDefinitionDetail = z.infer<typeof pipelineDefinitionDetailSchema>;

const pipelineArtifactSchema = z.object({
  name: z.string(),
  downloadUrl: z.string().nullable(),
});
const pipelineArtifactsSchema = z.array(pipelineArtifactSchema);
export type PipelineArtifact = z.infer<typeof pipelineArtifactSchema>;

const pipelineTestResultsSchema = z.object({
  total: z.number(),
  passed: z.number(),
  failed: z.number(),
  /** Skipped, not executed, inconclusive, ...: neither passed nor failed. */
  other: z.number(),
  failedTests: z.array(
    z.object({
      name: z.string(),
      runName: z.string().nullable(),
      errorMessage: z.string().nullable(),
      durationMs: z.number().nullable(),
    }),
  ),
  /** True when more tests failed than failedTests lists. */
  truncated: z.boolean(),
});
export type PipelineTestResults = z.infer<typeof pipelineTestResultsSchema>;

const flakyTestKindSchema = z.enum(["flaky", "unstable", "newFailure", "consistent", "fixed"]);
export type FlakyTestKind = z.infer<typeof flakyTestKindSchema>;

const flakyTestReportSchema = z.object({
  /** Completed runs compared (runs that published tests). */
  comparedRuns: z.number(),
  /** Runs whose test results could not be fetched. */
  skippedRuns: z.number(),
  /** Every test that failed at least once in the compared runs. */
  tests: z.array(
    z.object({
      name: z.string(),
      kind: flakyTestKindSchema,
      failedRuns: z.number(),
      observedRuns: z.number(),
      sinceBuildId: z.number().nullable(),
      sinceBuildNumber: z.string().nullable(),
    }),
  ),
});
export type FlakyTestReport = z.infer<typeof flakyTestReportSchema>;
export type FlakyTestStat = FlakyTestReport["tests"][number];

export type ListPipelineRunsInput = {
  organizationId?: string;
  projectId: string;
  definitionId?: number;
  branch?: string;
  result?: string;
  status?: string;
  requestedForMe?: boolean;
};

export async function listPipelineProjects(input: {
  organizationId?: string;
}): Promise<PipelineProjectOption[]> {
  const result = await invokeCommand("list_pipeline_projects", { input });
  return pipelineProjectOptionsSchema.parse(result);
}

export async function listPipelineRuns(
  input: ListPipelineRunsInput,
): Promise<PipelineRunSummary[]> {
  const result = await invokeCommand("list_pipeline_runs", { input });
  return pipelineRunSummariesSchema.parse(result);
}

export async function listPipelineDefinitions(input: {
  organizationId?: string;
  projectId: string;
  nameFilter?: string;
}): Promise<PipelineDefinitionOption[]> {
  const result = await invokeCommand("list_pipeline_definitions", { input });
  return pipelineDefinitionOptionsSchema.parse(result);
}

export async function getPipelineRun(input: {
  organizationId?: string;
  projectId: string;
  buildId: number;
}): Promise<PipelineRunDetail> {
  const result = await invokeCommand("get_pipeline_run", { input });
  return pipelineRunDetailSchema.parse(result);
}

const pipelineRunProgressSchema = z.object({
  stage: z.string(),
  position: z.number(),
  total: z.number(),
  waiting: z.boolean(),
});
export type PipelineRunProgress = z.infer<typeof pipelineRunProgressSchema>;

/** The stage a running run is in; null when its pipeline declares no stages or none is left. */
export async function getPipelineRunProgress(input: {
  organizationId?: string;
  projectId: string;
  buildId: number;
}): Promise<PipelineRunProgress | null> {
  const result = await invokeCommand("get_pipeline_run_progress", { input });
  return pipelineRunProgressSchema.nullable().parse(result);
}

export async function listPipelineArtifacts(input: {
  organizationId?: string;
  projectId: string;
  buildId: number;
}): Promise<PipelineArtifact[]> {
  const result = await invokeCommand("list_pipeline_artifacts", { input });
  return pipelineArtifactsSchema.parse(result);
}

// Test totals and the failed tests of a build.
export async function listPipelineTestResults(input: {
  organizationId?: string;
  projectId: string;
  buildId: number;
}): Promise<PipelineTestResults> {
  const result = await invokeCommand("list_pipeline_test_results", { input });
  return pipelineTestResultsSchema.parse(result);
}

// How the tests that failed in the definition's recent completed runs behaved
// across those runs (flaky / unstable / new failure / ...).
export async function listFlakyTests(input: {
  organizationId?: string;
  projectId: string;
  definitionId: number;
  branch?: string;
  runs?: number;
}): Promise<FlakyTestReport> {
  const result = await invokeCommand("list_flaky_tests", { input });
  return flakyTestReportSchema.parse(result);
}

export async function getPipelineDefinition(input: {
  organizationId?: string;
  projectId: string;
  definitionId: number;
}): Promise<PipelineDefinitionDetail> {
  const result = await invokeCommand("get_pipeline_definition", { input });
  return pipelineDefinitionDetailSchema.parse(result);
}

export async function getPipelineRunLogTail(input: {
  organizationId?: string;
  projectId: string;
  buildId: number;
  logId: number;
  maxLines?: number;
}): Promise<PipelineLogTail> {
  const result = await invokeCommand("get_pipeline_run_log_tail", { input });
  return pipelineLogTailSchema.parse(result);
}

export async function rerunPipelineRun(input: {
  organizationId?: string;
  projectId: string;
  definitionId: number;
  sourceBranch: string;
}): Promise<PipelineRunSummary> {
  const result = await invokeCommand("rerun_pipeline_run", { input });
  return pipelineRunSummarySchema.parse(result);
}

export async function queuePipelineRun(input: {
  organizationId?: string;
  projectId: string;
  definitionId: number;
  sourceBranch: string;
  parameters?: Record<string, string>;
}): Promise<PipelineRunSummary> {
  const result = await invokeCommand("queue_pipeline_run", { input });
  return pipelineRunSummarySchema.parse(result);
}

// Re-runs one stage of a finished run: its failed jobs, or every job when
// forceRetryAllJobs is set. Unlike rerunPipelineRun this reuses the same run.
export async function retryPipelineStage(input: {
  organizationId?: string;
  projectId: string;
  buildId: number;
  stageIdentifier: string;
  forceRetryAllJobs?: boolean;
}): Promise<void> {
  await invokeCommand("retry_pipeline_stage", { input });
}

export async function cancelPipelineRun(input: {
  organizationId?: string;
  projectId: string;
  buildId: number;
}): Promise<PipelineRunSummary> {
  const result = await invokeCommand("cancel_pipeline_run", { input });
  return pipelineRunSummarySchema.parse(result);
}

export async function listPipelineApprovals(input: {
  organizationId?: string;
  projectId: string;
}): Promise<PipelineApprovalSummary[]> {
  const result = await invokeCommand("list_pipeline_approvals", { input });
  return pipelineApprovalSummariesSchema.parse(result);
}

export async function updatePipelineApproval(input: {
  organizationId?: string;
  projectId: string;
  approvalId: string;
  status: "approved" | "rejected";
  comment?: string;
}): Promise<PipelineApprovalSummary[]> {
  const result = await invokeCommand("update_pipeline_approval", { input });
  return pipelineApprovalSummariesSchema.parse(result);
}

export type UpdatePipelineDefinitionVariableInput = {
  name: string;
  value?: string | null;
  allowOverride: boolean;
};

export type UpdatePipelineDefinitionCiTriggerInput = {
  enabled: boolean;
  branchFilters: string[];
  pathFilters: string[];
};

export async function updatePipelineDefinition(input: {
  organizationId?: string;
  projectId: string;
  definitionId: number;
  /** The revision the edit started from; saving over a newer one is refused. */
  baseRevision?: number;
  /** The complete desired set of non-secret variables; secret variables are
   * never included here and cannot be changed through this command. */
  variables: UpdatePipelineDefinitionVariableInput[];
  /** `undefined`/`null` leaves the definition's triggers untouched. */
  ciTrigger?: UpdatePipelineDefinitionCiTriggerInput | null;
}): Promise<PipelineDefinitionDetail> {
  const result = await invokeCommand("update_pipeline_definition", { input });
  return pipelineDefinitionDetailSchema.parse(result);
}
