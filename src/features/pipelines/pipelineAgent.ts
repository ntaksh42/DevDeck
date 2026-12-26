import { listMarkdown, type AgentListScope } from "@/components/agent/agentListScope";
import type { AgentSubject } from "@/components/agent/agentSubject";
import type { PipelineRunSummary } from "@/lib/azdoCommands";
import type { ProjectApproval } from "./usePipelineApprovals";

/** A pipeline run as the Agent panel's subject (the material adds the timeline and failed logs). */
export function pipelineRunSubject(
  run: PipelineRunSummary,
  organizationId: string | undefined,
  projectId: string,
): AgentSubject {
  return {
    kind: "pipeline-run",
    id: run.buildId,
    title: `${run.buildNumber ?? run.buildId} (${run.definitionName ?? "pipeline"}${run.result ? `, ${run.result}` : ""})`,
    organizationId,
    projectId,
    webUrl: run.webUrl,
  };
}

/** The approvals waiting in the watched and selected projects, as an optional "Pending approvals" context. */
export function approvalsAgentList(approvals: readonly ProjectApproval[], organizationId: string): AgentListScope {
  return {
    id: `pipeline-approvals:${organizationId}`,
    label: "Pending approvals",
    count: approvals.length,
    markdown: () =>
      listMarkdown({
        title: "Pending pipeline approvals",
        headers: ["Project", "Status", "Instructions", "Approvers", "Min approvers", "Created"],
        rows: approvals.map((approval) => [
          approval.projectName,
          approval.status,
          approval.instructions,
          approval.assignedApprovers.join(", "),
          approval.minRequiredApprovers,
          approval.createdOn?.slice(0, 10),
        ]),
      }),
  };
}
