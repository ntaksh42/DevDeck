import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getPipelineDefinition, listRepoBranches } from "@/lib/azdoCommands";

/**
 * The branches a pipeline can be run on, for a branch picker. Only an Azure
 * Repos (TfsGit) repository with a known id has any; `options` stays undefined
 * while they load or when there are none, so the caller keeps free-text entry.
 */
export function usePipelineBranches({
  organizationId,
  projectId,
  definitionId,
  enabled,
}: {
  organizationId: string;
  projectId: string;
  definitionId: number | null;
  enabled: boolean;
}) {
  // The same query PipelineDefinitionPanel uses, so the cache is shared.
  const definitionQuery = useQuery({
    queryKey: ["pipelineDefinition", organizationId, projectId, definitionId],
    queryFn: () => getPipelineDefinition({ organizationId, projectId, definitionId: definitionId as number }),
    enabled: enabled && definitionId != null,
    staleTime: 5 * 60_000,
  });
  const repository = definitionQuery.data?.repository ?? null;
  const canPick = !!repository && repository.type === "TfsGit" && !!repository.id;
  const branchesQuery = useQuery({
    queryKey: ["pipelineQueueBranches", organizationId, projectId, repository?.id],
    queryFn: () => listRepoBranches({ organizationId, project: projectId, repository: repository!.id }),
    enabled: enabled && canPick,
    staleTime: 5 * 60_000,
  });
  const options = useMemo(
    () =>
      (branchesQuery.data ?? []).map((branch) => ({
        value: branch.name,
        label: branch.isDefault ? `${branch.name} (default)` : branch.name,
      })),
    [branchesQuery.data],
  );
  return {
    definition: definitionQuery.data,
    options: canPick && !branchesQuery.isLoading && !branchesQuery.isError ? options : undefined,
    defaultBranch: canPick ? branchesQuery.data?.find((branch) => branch.isDefault)?.name : undefined,
  };
}
