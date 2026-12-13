import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Loader2, X } from "lucide-react";
import { type PipelineApprovalSummary } from "@/lib/azdoCommands";
import { formatRelativeDate } from "@/lib/utils";

export function PipelineApprovalsPanel({
  approvals,
  pendingApprovalId,
  error,
  onAct,
  expanded: expandedProp,
  onExpandedChange,
}: {
  approvals: PipelineApprovalSummary[];
  pendingApprovalId: string | null;
  error: string | null;
  onAct: (approvalId: string, status: "approved" | "rejected") => void;
  /** Controlled open state (the board's approvals pill toggles it); uncontrolled when omitted. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  // Folded to a one-line banner (count + first request) until expanded.
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = expandedProp ?? ownExpanded;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const setExpanded = (update: (value: boolean) => boolean) => {
    const next = update(expanded);
    setOwnExpanded(next);
    onExpandedChange?.(next);
  };

  useEffect(() => {
    if (!expanded) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOwnExpanded(false);
        onExpandedChange?.(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOwnExpanded(false);
        onExpandedChange?.(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [expanded, onExpandedChange]);

  const first =
    approvals[0]?.pipelineName ||
    approvals[0]?.instructions?.trim() ||
    "Approval required to continue";
  return (
    <div ref={rootRef} className="frame-surface relative min-w-0 rounded-md border border-warning/30 bg-card">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        title={`Pending approvals (${approvals.length})`}
        className="flex h-7 w-full items-center gap-1.5 overflow-hidden rounded-md bg-warning/10 px-2.5 text-left text-xs focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
      >
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
        )}
        {/* The label truncates before the count so a narrow header never hides how many are waiting. */}
        <span className="flex min-w-0 items-center gap-1 font-medium text-warning">
          <span className="min-w-0 truncate">Pending approvals</span>
          <span className="shrink-0 tabular-nums">({approvals.length})</span>
        </span>
        {!expanded && approvals.length > 0 ? (
          <span className="min-w-0 flex-1 basis-0 truncate text-2xs text-muted-foreground">
            {first}
            {approvals.length > 1 ? ` · +${approvals.length - 1} more` : ""}
          </span>
        ) : null}
      </button>
      {error || expanded ? (
        <div className="absolute right-0 top-full z-40 mt-1 max-h-80 w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-lg">
          {error ? (
            <p role="alert" className="border-b border-border bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}
          {expanded ? (
            <ul className="divide-y divide-border">
              {approvals.map((approval) => {
                const busy = pendingApprovalId === approval.id;
                const heading = [approval.pipelineName, approval.runName].filter(Boolean).join(" · ");
                return (
                  <li
                    key={approval.id}
                    className="flex items-center gap-3 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      {heading ? (
                        <p className="truncate font-semibold text-foreground" title={heading}>
                          {heading}
                        </p>
                      ) : null}
                      <p className="truncate text-foreground">
                        {approval.instructions?.trim() || "Approval required to continue"}
                      </p>
                      <p className="truncate text-2xs text-muted-foreground">
                        {approval.assignedApprovers.join(", ") || "Assigned to you"}
                        {approval.minRequiredApprovers > 1
                          ? ` · ${approval.minRequiredApprovers} approvers required`
                          : ""}
                        {approval.createdOn ? ` · ${formatRelativeDate(approval.createdOn)}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAct(approval.id, "approved")}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-success/40 bg-success/15 px-2 text-xs font-medium text-success hover:bg-success/25 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAct(approval.id, "rejected")}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Reject
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
