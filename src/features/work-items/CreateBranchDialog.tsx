import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import {
  commandErrorMessage,
  createWorkItemBranch,
  listRepoBranches,
  listRepositories,
  type WorkItemPreview,
} from "@/lib/azdoCommands";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { isImeComposing } from "@/lib/utils";
import { defaultBranchName } from "./branchName";
import { workItemQueryKeys } from "./queryKeys";

const inputClass =
  "h-8 w-full rounded-md border border-input bg-field px-2.5 text-sm outline-none focus:ring-2 focus:ring-ring";
const labelClass = "text-xs font-medium text-muted-foreground";
const lastRepositoryKey = (projectId: string) => `azdodeck:wiBranch:repository:${projectId}`;

/**
 * Creates a branch for a work item and links it under Development. Opens on the
 * repository, Ctrl+Enter (or Enter in a field) creates, Esc cancels.
 */
export function CreateBranchDialog({
  preview,
  onClose,
}: {
  preview: WorkItemPreview;
  onClose: () => void;
}) {
  const { organizationId, projectId } = preview;
  const queryClient = useQueryClient();
  const baseListId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLSelectElement>(null);
  useFocusTrap(dialogRef);
  const [pickedRepository, setPickedRepository] = useState(
    () => window.localStorage.getItem(lastRepositoryKey(projectId)) ?? "",
  );
  const [pickedBase, setPickedBase] = useState<string | null>(null);
  const [name, setName] = useState(() => defaultBranchName(preview));
  // Set once the branch exists but its link failed: the form then only links.
  const [unlinked, setUnlinked] = useState<string | null>(null);

  const repositoriesQuery = useQuery({
    queryKey: ["repositories", organizationId],
    queryFn: () => listRepositories({ organizationId }),
    staleTime: 5 * 60_000,
  });
  // The work item's own project first; a shared repository can live elsewhere.
  const repositories = [...(repositoriesQuery.data ?? [])].sort(
    (a, b) => Number(b.projectId === projectId) - Number(a.projectId === projectId),
  );
  const repository =
    repositories.find((repo) => repo.repositoryId === pickedRepository) ?? repositories[0];
  const branchesQuery = useQuery({
    queryKey: ["repoBranches", organizationId, repository?.repositoryId],
    queryFn: () =>
      listRepoBranches({
        organizationId,
        project: repository!.projectId,
        repository: repository!.repositoryId,
      }),
    enabled: !!repository,
    staleTime: 60_000,
  });
  const branches = branchesQuery.data ?? [];
  const base = pickedBase ?? branches.find((branch) => branch.isDefault)?.name ?? branches[0]?.name ?? "";

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const mutation = useMutation({
    mutationFn: createWorkItemBranch,
    onSuccess: (result, input) => {
      window.localStorage.setItem(lastRepositoryKey(projectId), input.repositoryId);
      void queryClient.invalidateQueries({ queryKey: ["repoBranches", organizationId, input.repositoryId] });
      if (result.linkError) {
        setUnlinked(result.linkError);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.previewRoot() });
      pushToast(`Branch ${result.branchName} is linked to #${preview.id}.`, undefined, NOTICE_TOAST_MS);
      onClose();
    },
  });
  // Stay open while creating, or a failed link would go unseen.
  function close() {
    if (!mutation.isPending) onClose();
  }
  const canSubmit = !!repository && !!base && !!name.trim() && !mutation.isPending;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSubmit || !repository) return;
    mutation.mutate({
      organizationId,
      projectId,
      workItemId: preview.id,
      repositoryProjectId: repository.projectId,
      repositoryId: repository.repositoryId,
      baseBranch: base,
      branchName: name.trim(),
      linkOnly: unlinked !== null,
    });
  }

  // Contain keys so the preview and the grid behind do not react.
  function handleKeyDown(event: KeyboardEvent) {
    event.stopPropagation();
    if (isImeComposing(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  }

  const locked = unlinked !== null;
  const loadError = repositoriesQuery.error ?? branchesQuery.error;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Create branch for #${preview.id}`}
        className="w-full max-w-md rounded-lg border border-border bg-popover shadow-xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 className="min-w-0 truncate text-sm font-semibold" title={preview.title}>
            Create branch for #{preview.id} {preview.title}
          </h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={close}
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <form className="grid gap-3 p-4" onSubmit={submit}>
          <label className="grid gap-1.5">
            <span className={labelClass}>Repository</span>
            <select
              ref={firstRef}
              value={repository?.repositoryId ?? ""}
              disabled={locked}
              onChange={(event) => {
                setPickedRepository(event.target.value);
                setPickedBase(null);
              }}
              className={inputClass}
            >
              {repositories.length === 0 ? (
                <option value="">{repositoriesQuery.isLoading ? "Loading…" : "No repositories"}</option>
              ) : null}
              {repositories.map((repo) => (
                <option key={repo.repositoryId} value={repo.repositoryId}>
                  {repo.projectId === projectId ? repo.repositoryName : `${repo.projectName} / ${repo.repositoryName}`}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5">
            <span className={labelClass}>Based on</span>
            <input
              list={baseListId}
              value={base}
              disabled={locked}
              placeholder={branchesQuery.isLoading ? "Loading…" : "Branch"}
              onChange={(event) => setPickedBase(event.target.value)}
              className={inputClass}
            />
            <datalist id={baseListId}>
              {branches.map((branch) => (
                <option key={branch.name} value={branch.name} />
              ))}
            </datalist>
          </label>
          <label className="grid gap-1.5">
            <span className={labelClass}>Branch name</span>
            <input
              value={name}
              disabled={locked}
              onChange={(event) => setName(event.target.value)}
              className={`${inputClass} font-mono`}
            />
          </label>
          {locked ? (
            <p role="alert" className="text-xs text-warning">
              The branch was created, but it could not be linked to #{preview.id}: {unlinked}
            </p>
          ) : null}
          {mutation.isError || loadError ? (
            <p role="alert" className="text-xs text-destructive">
              {commandErrorMessage(mutation.error ?? loadError)}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <span className="mr-auto text-2xs text-muted-foreground">Ctrl+Enter to create</span>
            <button
              type="button"
              onClick={close}
              className="inline-flex h-8 items-center rounded-md border border-border px-3 text-sm font-medium hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {locked ? "Close" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
            >
              {mutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              {locked ? "Retry link" : "Create branch"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
