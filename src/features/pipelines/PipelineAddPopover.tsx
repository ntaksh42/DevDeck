import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { FilterableSelect, type SelectOption } from "@/components/FilterableSelect";
import { isImeComposing } from "@/lib/utils";

/**
 * "Add pipeline" in the header: picks a project and a pipeline to watch. Picking
 * closes it; a pipeline that is already watched only gets the focus on its row.
 */
export function PipelineAddPopover({
  projectId,
  projectOptions,
  projectsLoading,
  onProjectChange,
  pipelineOptions,
  pipelinesLoading,
  onPick,
}: {
  projectId: string;
  projectOptions: SelectOption[];
  projectsLoading: boolean;
  onProjectChange: (projectId: string) => void;
  pipelineOptions: SelectOption[];
  pipelinesLoading: boolean;
  /** False when it could not be watched. */
  onPick: (definitionId: string) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pipelineRef = useRef<HTMLDivElement>(null);
  const pipelinesDisabled = pipelinesLoading || pipelineOptions.length === 0;
  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  // Starts on the pipeline search, once its options have loaded. A disabled
  // input cannot take the focus, so the dialog holds it until then.
  useEffect(() => {
    if (!open) return;
    const input = pipelineRef.current?.querySelector("input");
    if (!input || input.disabled) rootRef.current?.querySelector<HTMLElement>("[role='dialog']")?.focus();
    else input.focus();
  }, [open, pipelinesDisabled]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open, close]);

  function onKeyDown(event: KeyboardEvent) {
    if (isImeComposing(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key.startsWith("Arrow")) {
      // The board underneath must not react.
      event.stopPropagation();
    }
  }

  return (
    <div
      ref={rootRef}
      className="shrink-0"
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !event.currentTarget.contains(next)) close(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Watch another pipeline"
        className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        Add pipeline
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Add pipeline"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="absolute left-0 top-full z-40 mt-1 grid w-[320px] max-w-full gap-2 rounded-lg border border-border bg-card p-3 shadow-lg outline-none"
        >
          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">Project</span>
            <FilterableSelect
              ariaLabel="Project"
              value={projectId}
              options={projectOptions}
              disabled={projectsLoading || projectOptions.length === 0}
              placeholder={projectOptions.length === 0 ? "No projects" : "Select a project"}
              onChange={onProjectChange}
            />
          </div>
          <div ref={pipelineRef} className="grid gap-1">
            <span className="text-xs text-muted-foreground">Pipeline</span>
            <FilterableSelect
              ariaLabel="Pipeline"
              value=""
              options={pipelineOptions}
              disabled={pipelinesDisabled}
              placeholder={pipelinesLoading ? "Loading pipelines…" : "Find a pipeline"}
              onChange={(value) => {
                if (!value) return;
                close(false);
                // No row to move to: back to the button.
                if (!onPick(value)) buttonRef.current?.focus();
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
