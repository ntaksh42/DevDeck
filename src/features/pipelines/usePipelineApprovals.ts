import { useMemo } from "react";
import { useMutation, useQueries, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { listPipelineApprovals, type PipelineApprovalSummary, updatePipelineApproval } from "@/lib/azdoCommands";
import { type PipelineSubscription, watchedProjectIds } from "./pipelineSubscriptionsStorage";

/** An approval with the project it waits in: approval ids are only known to be unique within one. */
export type ProjectApproval = PipelineApprovalSummary & { key: string; projectId: string; projectName: string };

export type ApprovalDecision = {
  approval: ProjectApproval;
  status: "approved" | "rejected";
  comment?: string;
};

const approvalLists = (results: UseQueryResult<PipelineApprovalSummary[]>[]) => results.map(({ data }) => data);

/**
 * The approvals waiting for the user in every watched project and the selected
 * one. The sidebar badge counts the watched ones from the same queries.
 */
export function usePipelineApprovals({
  organizationId,
  subscriptions,
  selectedProject,
}: {
  organizationId: string;
  subscriptions: PipelineSubscription[];
  selectedProject: { id: string; name: string } | undefined;
}) {
  const queryClient = useQueryClient();
  const projects = useMemo(() => {
    const names = new Map(subscriptions.map((sub) => [sub.projectId, sub.projectName]));
    const watched = watchedProjectIds(subscriptions, organizationId).map((id) => ({ id, name: names.get(id) ?? "" }));
    return selectedProject && !watched.some(({ id }) => id === selectedProject.id)
      ? [...watched, selectedProject]
      : watched;
  }, [subscriptions, organizationId, selectedProject]);

  const lists = useQueries({
    combine: approvalLists,
    queries: projects.map(({ id }) => ({
      queryKey: ["pipelineApprovals", organizationId, id],
      queryFn: () => listPipelineApprovals({ organizationId, projectId: id }),
      enabled: !!organizationId,
      staleTime: 30_000,
      refetchInterval: 60_000,
    })),
  });
  const approvals = useMemo<ProjectApproval[]>(
    () =>
      projects.flatMap((project, index) =>
        (lists[index] ?? []).map((approval) => ({
          ...approval,
          key: `${project.id} ${approval.id}`,
          projectId: project.id,
          projectName: project.name,
        })),
      ),
    [projects, lists],
  );

  const mutation = useMutation({
    mutationFn: ({ approval, status, comment }: ApprovalDecision & { organizationId: string }) =>
      updatePipelineApproval({
        organizationId,
        projectId: approval.projectId,
        approvalId: approval.id,
        status,
        comment,
      }),
    // Pending until the list is fetched again, so a decided request cannot be decided twice.
    onSuccess: (_data, decided) =>
      queryClient.invalidateQueries({
        queryKey: ["pipelineApprovals", decided.organizationId, decided.approval.projectId],
      }),
  });

  return {
    approvals,
    pendingKey: mutation.isPending ? (mutation.variables?.approval.key ?? null) : null,
    error: mutation.error,
    resetError: mutation.reset,
    /** `onDecided` runs once the decision is sent and the list is fetched again, not when it fails. */
    decide: (decision: ApprovalDecision, onDecided: () => void) =>
      mutation.mutate({ ...decision, organizationId }, { onSuccess: onDecided }),
  };
}
