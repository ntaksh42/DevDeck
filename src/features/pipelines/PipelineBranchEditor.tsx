import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { isImeComposing } from "@/lib/utils";
import { FilterableSelect } from "@/components/FilterableSelect";
import type { PipelineSubscription } from "./pipelineSubscriptionsStorage";
import { usePipelineBranches } from "./usePipelineBranches";

const BUTTON =
  "inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring";

/** Under a watched pipeline: the branch whose newest run decides its state. */
export function PipelineBranchEditor({
  sub,
  onSave,
  onClose,
}: {
  sub: PipelineSubscription;
  /** `undefined` goes back to every branch. */
  onSave: (branch: string | undefined) => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [branch, setBranch] = useState(sub.branch ?? "");
  const { options } = usePipelineBranches({
    organizationId: sub.organizationId,
    projectId: sub.projectId,
    definitionId: sub.definitionId,
    enabled: true,
  });
  useEffect(() => rootRef.current?.querySelector<HTMLElement>("input")?.focus(), []);

  function save(value = branch) {
    onSave(value.trim().replace(/^refs\/heads\//, "") || undefined);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (isImeComposing(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      save();
    } else if (event.key.startsWith("Arrow")) {
      event.stopPropagation();
    }
  }

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={`Branch for ${sub.definitionName}`}
      onKeyDown={handleKeyDown}
      className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 px-3 py-2 text-xs"
    >
      <span className="text-muted-foreground">Show the state of</span>
      <div className="w-52">
        <FilterableSelect
          ariaLabel="Branch"
          value={branch}
          options={options}
          placeholder="All branches"
          allowCustomValue
          onChange={setBranch}
          onSubmitValue={save}
        />
      </div>
      <button
        type="button"
        onClick={() => save()}
        disabled={!branch.trim()}
        aria-keyshortcuts="Control+Enter"
        title="Save (Ctrl+Enter)"
        className={`${BUTTON} border-primary bg-primary text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60`}
      >
        Save
      </button>
      {sub.branch ? (
        <button type="button" onClick={() => onSave(undefined)} className={`${BUTTON} border-border bg-card hover:bg-secondary`}>
          All branches
        </button>
      ) : null}
      <button type="button" onClick={onClose} className={`${BUTTON} border-border bg-card hover:bg-secondary`}>
        Cancel
      </button>
    </div>
  );
}
