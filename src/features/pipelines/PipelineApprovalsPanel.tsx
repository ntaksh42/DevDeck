import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Loader2, X } from "lucide-react";
import { type PipelineApprovalSummary } from "@/lib/azdoCommands";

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
  const setExpanded = (update: (value: boolean) => boolean) => {
    const next = update(expanded);
    setOwnExpanded(next);
    onExpandedChange?.(next);
  };
  const first = approvals[0]?.instructions?.trim() || "Approval required to continue";
  return (
    <div className="frame-surface relative min-w-0 rounded-md border border-warning/30 bg-card">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        title={`Pending approvals (${approvals.length})`}
        className="flex w-full items-center gap-2 overflow-hidden rounded-md bg-warning/10 px-3 py-0.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
      >
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
        )}
        {/* The label truncates before the count so a narrow header never hides how many are waiting. */}
        <span className="flex min-w-0 items-center gap-1 font-medium text-warning">
          <span className="min-w-0 truncate">Pending approvals</span>
          <span className="shrink-0">({approvals.length})</span>
        </span>
        {!expanded && approvals.length > 0 ? (
          <span className="min-w-0 flex-1 basis-0 truncate text-xs text-muted-foreground">
            {first}
            {approvals.length > 1 ? ` · +${approvals.length - 1} more` : ""}
          </span>
        ) : null}
      </button>
      {error || expanded ? (
        <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-md border border-warning/30 bg-warning/10 shadow-lg">
      {error ? (
        <p role="alert" className="px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {expanded ? (
      <ul className="divide-y divide-warning/20 border-t border-warning/30">
        {approvals.map((approval) => {
          const busy = pendingApprovalId === approval.id;
          return (
            <li
              key={approval.id}
              className="flex items-center gap-3 px-3 py-2 text-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-foreground">
                  {approval.instructions?.trim() || "Approval required to continue"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {approval.assignedApprovers.join(", ") || "Assigned to you"}
                  {approval.minRequiredApprovers > 1
                    ? ` · ${approval.minRequiredApprovers} approvers required`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAct(approval.id, "approved")}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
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
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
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
