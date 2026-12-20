import { useEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { MultiSelectFilter } from "@/components/MultiSelectFilter";

type FilterOption = { value: string; label: string };

/**
 * Keyboard-operable Filters popover for Work Item Search (matching PR Search's
 * Filters dialog so the header stays uncluttered at narrow widths).
 */
export function WiSearchFiltersPopover({
  anchor,
  projects,
  projectsLoading,
  stateOptions,
  typeOptions,
  projectIds,
  states,
  workItemTypes,
  onProjectIdsChange,
  onStatesChange,
  onWorkItemTypesChange,
  onApply,
  onReset,
  onClose,
}: {
  anchor: DOMRect;
  projects: FilterOption[];
  projectsLoading: boolean;
  stateOptions: FilterOption[];
  typeOptions: FilterOption[];
  projectIds: string[];
  states: string[];
  workItemTypes: string[];
  onProjectIdsChange: (next: string[]) => void;
  onStatesChange: (next: string[]) => void;
  onWorkItemTypesChange: (next: string[]) => void;
  onApply: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>("button[aria-haspopup], input, select, button")?.focus();
  }, []);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-wi-filters-trigger="true"]')) return;
      if (!dialogRef.current?.contains(target)) onCloseRef.current();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }

  const width = 320;
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
  const top = Math.min(anchor.bottom + 6, window.innerHeight - 280);

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-label="Work item search filters"
      onKeyDown={onKeyDown}
      style={{ top: Math.max(8, top), left, width }}
      className="fixed z-50 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-xl"
    >
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-xs font-semibold">Filters</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close filters"
          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid gap-2.5">
        <div className="grid gap-1">
          <span className="text-2xs font-medium text-muted-foreground">Project</span>
          <MultiSelectFilter
            options={projects}
            selected={projectIds}
            onChange={onProjectIdsChange}
            placeholder="All projects"
            ariaLabel="Filter by project"
            searchable
            disabled={projectsLoading}
            className="h-7"
          />
        </div>
        <div className="grid gap-1">
          <span className="text-2xs font-medium text-muted-foreground">State</span>
          <MultiSelectFilter
            options={stateOptions}
            selected={states}
            onChange={onStatesChange}
            placeholder="All states"
            ariaLabel="Filter by state"
            className="h-7"
          />
        </div>
        <div className="grid gap-1">
          <span className="text-2xs font-medium text-muted-foreground">Type</span>
          <MultiSelectFilter
            options={typeOptions}
            selected={workItemTypes}
            onChange={onWorkItemTypesChange}
            placeholder="Any type"
            ariaLabel="Filter by type"
            className="h-7"
          />
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
        <button
          type="button"
          onClick={onReset}
          className="rounded border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          Reset
        </button>
        <button
          type="button"
          onClick={() => {
            onApply();
            onClose();
          }}
          className="rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          Apply &amp; search
        </button>
      </div>
    </div>,
    document.body,
  );
}
