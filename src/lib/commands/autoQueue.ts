import { z } from "zod";
import { invokeCommand } from "./runtime";
import type { AgentKind } from "./agentNotes";

// Hands pull requests and work items picked in the views to the agent,
// independently of the automatic review setting.

export type AutoQueueTarget = {
  organizationId: string;
  target: "pull-request" | "work-item";
  id: number;
};

/** Hands the picked items to the agent; resolves with how many were queued. `focus` is what the agent should look at first. */
export async function runAutoQueue(input: AutoQueueTarget[], focus?: string): Promise<number> {
  const result = await invokeCommand("run_auto_queue", { input, focus });
  return z.number().int().parse(result);
}

/** Investigates every unhandled work item assigned to me, three at a time; resolves with how many were queued. */
export async function runAssignedWorkItemInvestigations(agent?: AgentKind): Promise<number> {
  const result = await invokeCommand("run_assigned_work_item_investigations", { agent });
  return z.number().int().parse(result);
}

export type WorkItemInvestigationTarget = {
  organizationId: string;
  projectId: string;
  projectName: string;
  id: number;
  title: string;
};

/** Investigates the work items picked in a view, three at a time; resolves with how many were queued. */
export async function runWorkItemInvestigations(input: WorkItemInvestigationTarget[], agent?: AgentKind): Promise<number> {
  const result = await invokeCommand("run_work_item_investigations", { input, agent });
  return z.number().int().parse(result);
}

/** Hands a failed pipeline run and its material to the agent; false when it was not accepted. */
export async function submitPipelineInvestigation(input: {
  organizationId: string;
  projectId: string;
  buildId: number;
  body: string;
  context: string;
  contextDocument: string;
}): Promise<boolean> {
  return z.boolean().parse(await invokeCommand("start_pipeline_investigation", { input }));
}
