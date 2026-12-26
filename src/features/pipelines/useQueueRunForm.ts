import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  commandErrorMessage,
  getPipelineDefinition,
  listRepoBranches,
  type PipelineVariable,
  queuePipelineRun,
} from "@/lib/azdoCommands";
import { loadQueueRecent, type QueueRecent, saveQueueRecent } from "./pipelineQueueRecent";

// The Queue run branch picker (and its free-text fallback) works with short
// branch names, e.g. "main", but the build API's sourceBranch requires the
// full ref, e.g. "refs/heads/main" (see queue_build in azdo-client).
export function toSourceBranchRef(branch: string): string {
  return branch.startsWith("refs/") ? branch : `refs/heads/${branch}`;
}

// Secret variables never carry their current value to the client, so their
// input starts empty rather than pre-filled.
function queueParamDefault(variable: PipelineVariable): string {
  return variable.isSecret ? "" : (variable.value ?? "");
}

interface UseQueueRunFormParams {
  organizationId: string;
  projectId: string;
  definitionId: number | null;
  canQueue: boolean;
  definitionName: string | undefined;
}

interface QueueRunSubmission {
  input: Parameters<typeof queuePipelineRun>[0] & { organizationId: string };
  recent: QueueRecent;
  definitionName: string | undefined;
  formRevision: number;
}

// Queue a new pipeline run (#397): pick the selected definition, a branch, and
// optional runtime parameters.
export function useQueueRunForm({
  organizationId,
  projectId,
  definitionId,
  canQueue,
  definitionName,
}: UseQueueRunFormParams) {
  const queryClient = useQueryClient();
  const [queueOpen, setQueueOpenState] = useState(false);
  // Counts openings, so opening the form again while it is open also starts it afresh.
  const [opening, setOpening] = useState(0);
  const [branchOverride, setQueueBranch] = useState<string | null>(null);
  const [queueParams, setQueueParams] = useState("");
  const [queueParamValues, setQueueParamValues] = useState<Record<string, string>>({});
  const [queueError, setQueueError] = useState<string | null>(null);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  // The branch / variable values last queued for this pipeline, read each time
  // the form opens. Held in a ref so loading them does not re-render the form.
  const recentRef = useRef<QueueRecent | null>(null);
  // A branch to start from instead of the last one queued, for this opening only.
  const startBranchRef = useRef<string | null>(null);
  const formRevision = useRef(0);
  const noticeTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);
  const setQueueOpen = useCallback((open: boolean, startBranch: string | null = null) => {
    formRevision.current += 1;
    startBranchRef.current = startBranch;
    setQueueOpenState(open);
    if (open) setOpening((count) => count + 1);
  }, []);

  useEffect(() => {
    if (!queueOpen || definitionId == null) return;
    recentRef.current = loadQueueRecent(organizationId, projectId, definitionId);
    const branch = startBranchRef.current ?? recentRef.current?.branch;
    if (branch) setQueueBranch(branch);
  }, [queueOpen, opening, organizationId, projectId, definitionId]);

  // The definition detail (same query PipelineDefinitionPanel uses, so the
  // cache is shared) carries the repository the pipeline builds from. Only a
  // TfsGit repository with a known id can back a branch picker.
  const queueDefinitionDetailQuery = useQuery({
    queryKey: ["pipelineDefinition", organizationId, projectId, definitionId],
    queryFn: () =>
      getPipelineDefinition({
        organizationId,
        projectId,
        definitionId: definitionId as number,
      }),
    enabled: queueOpen && canQueue && definitionId != null,
    staleTime: 5 * 60_000,
  });
  const queueRepository = queueDefinitionDetailQuery.data?.repository ?? null;
  const canPickQueueBranch =
    !!queueRepository && queueRepository.type === "TfsGit" && !!queueRepository.id;

  // Variables the definition allows overriding at queue time get their own
  // labeled input; everything else keeps using the free-text textarea below.
  const overridableVariables = useMemo(
    () => (queueDefinitionDetailQuery.data?.variables ?? []).filter((v) => v.allowOverride),
    [queueDefinitionDetailQuery.data],
  );

  // Populate variables from this pipeline's recent values or defaults, even
  // when its definition was already cached before the form opened.
  useEffect(() => {
    if (!queueOpen) return;
    const defaults: Record<string, string> = {};
    for (const variable of overridableVariables) {
      defaults[variable.name] = recentRef.current?.variables[variable.name] ?? queueParamDefault(variable);
    }
    setQueueParamValues(defaults);
  }, [queueOpen, opening, overridableVariables]);

  const queueBranchesQuery = useQuery({
    queryKey: ["pipelineQueueBranches", organizationId, projectId, queueRepository?.id],
    queryFn: () =>
      listRepoBranches({
        organizationId,
        project: projectId,
        repository: queueRepository!.id,
      }),
    enabled: queueOpen && canPickQueueBranch,
    staleTime: 5 * 60_000,
  });
  const queueBranchOptions = useMemo(
    () =>
      (queueBranchesQuery.data ?? []).map((branch) => ({
        value: branch.name,
        label: branch.isDefault ? `${branch.name} (default)` : branch.name,
      })),
    [queueBranchesQuery.data],
  );
  // Keep free-text entry available while suggestions load or when unavailable.
  const showQueueBranchSelect =
    canPickQueueBranch && !queueBranchesQuery.isLoading && !queueBranchesQuery.isError;

  const defaultBranch = canPickQueueBranch
    ? queueBranchesQuery.data?.find((branch) => branch.isDefault)?.name
    : undefined;
  const queueBranch = branchOverride ?? defaultBranch ?? "main";

  const queueMutation = useMutation({
    mutationFn: ({ input }: QueueRunSubmission) => queuePipelineRun(input),
    onSuccess: (run, submission) => {
      if (submission.formRevision === formRevision.current) {
        setQueueError(null);
        setQueueOpen(false);
      }
      const target = submission.input;
      saveQueueRecent(target.organizationId, target.projectId, target.definitionId, submission.recent);
      setQueueNotice(`Queued ${submission.definitionName ?? "pipeline"} #${run.buildId}.`);
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setQueueNotice(null), 4000);
      void queryClient.invalidateQueries({ queryKey: ["pipelineSubscriptionHistory"] });
    },
    onError: (error, submission) => {
      if (submission.formRevision === formRevision.current) {
        setQueueError(commandErrorMessage(error));
      }
    },
  });

  function submitQueue(branchValue = queueBranch) {
    if (!canQueue || definitionId == null || queueMutation.isPending) return;
    const branch = branchValue.trim();
    if (!branch) {
      setQueueError("Enter a branch.");
      return;
    }
    const parameters: Record<string, string> = Object.create(null);
    for (const line of queueParams.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) {
        setQueueError(`Parameters must be name=value.`);
        return;
      }
      const name = trimmed.slice(0, eq).trim();
      if (Object.prototype.hasOwnProperty.call(parameters, name)) {
        setQueueError("Duplicate parameter in additional parameters: " + name + ". Keep only one line.");
        return;
      }
      parameters[name] = trimmed.slice(eq + 1).trim();
    }
    // Reject collisions with additional parameters. Only variables
    // actually changed from their default are sent.
    for (const variable of overridableVariables) {
      const current = queueParamValues[variable.name];
      if (current === undefined || current === queueParamDefault(variable)) continue;
      if (Object.prototype.hasOwnProperty.call(parameters, variable.name)) {
        setQueueError(variable.name + " is set in both Variables and additional parameters. Remove one entry.");
        return;
      }
      parameters[variable.name] = current;
    }
    // Remember the branch and any non-secret variable the user changed.
    const variables: Record<string, string> = {};
    for (const variable of overridableVariables) {
      const current = queueParamValues[variable.name];
      if (!variable.isSecret && current !== undefined) variables[variable.name] = current;
    }
    queueMutation.mutate({
      input: {
        organizationId,
        projectId,
        definitionId,
        sourceBranch: toSourceBranchRef(branch),
        parameters: Object.keys(parameters).length > 0 ? parameters : undefined,
      },
      recent: { branch, variables },
      definitionName,
      formRevision: formRevision.current,
    });
  }

  return {
    queueOpen,
    opening,
    setQueueOpen,
    queueBranch,
    setQueueBranch,
    queueParams,
    setQueueParams,
    queueParamValues,
    setQueueParamValues,
    queueError,
    setQueueError,
    queueNotice,
    setQueueNotice,
    showQueueBranchSelect,
    queueBranchOptions,
    overridableVariables,
    queueMutation,
    submitQueue,
  };
}
