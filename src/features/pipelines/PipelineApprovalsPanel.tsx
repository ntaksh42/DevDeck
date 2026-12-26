import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { isImeComposing } from "@/lib/utils";
import { PipelineApprovalItem } from "./PipelineApprovalItem";
import type { ApprovalDecision, ProjectApproval } from "./usePipelineApprovals";

const CONTROLS = "button:not(:disabled), input";

export function PipelineApprovalsPanel({
  approvals,
  pendingKey,
  error,
  onDecide,
  selectedProjectId,
  expanded: expandedProp,
  onExpandedChange,
}: {
  approvals: ProjectApproval[];
  /** `key` of the approval being decided. */
  pendingKey: string | null;
  error: string | null;
  onDecide: (decision: ApprovalDecision, onDecided: () => void) => void;
  /** Approvals of any other project are shown with its name. */
  selectedProjectId?: string;
  /** Controlled open state (the board's approvals pill toggles it); uncontrolled when omitted. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  // Folded to a one-line banner (count + first request) until expanded.
  const [ownExpanded, setOwnExpanded] = useState(false);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  // The decision waiting for confirmation; gone with its request.
  const [ask, setAsk] = useState<{ key: string; status: ApprovalDecision["status"]; comment: string } | null>(null);
  const asking = approvals.some(({ key }) => key === ask?.key) ? ask : null;
  const expanded = expandedProp ?? ownExpanded;
  const visibleError = error && error !== dismissedError ? error : null;
  const popoverVisible = expanded || Boolean(visibleError);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const setExpanded = (update: (value: boolean) => boolean) => {
    const next = update(expanded);
    if (next) setDismissedError(null);
    setOwnExpanded(next);
    onExpandedChange?.(next);
  };

  useEffect(() => {
    if (!expanded) {
      // A decision being sent may still fail; its comment is needed then.
      if (pendingKey === null) setAsk(null);
      return;
    }
    const popover = popoverRef.current;
    const firstButton = popover?.querySelector<HTMLElement>("button:not(:disabled)");
    (firstButton ?? popover)?.focus();
  }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Deciding a request disables and then removes the pressed button; move on
  // to the next request instead of leaving the focus on <body>.
  useEffect(() => {
    if (!expanded || pendingKey !== null || document.activeElement !== document.body) return;
    const popover = popoverRef.current;
    const button = "button:not(:disabled)";
    (popover?.querySelector<HTMLElement>(`[role="alertdialog"] ${button}`) ?? popover?.querySelector<HTMLElement>(button))?.focus();
  }, [approvals, expanded, pendingKey]);

  useEffect(() => {
    if (!popoverVisible) return;
    function dismiss(restoreFocus: boolean) {
      if (expanded) {
        setOwnExpanded(false);
        onExpandedChange?.(false);
      }
      if (visibleError) setDismissedError(visibleError);
      if (restoreFocus) triggerRef.current?.focus();
    }
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        dismiss(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!asking) dismiss(true);
        else if (pendingKey === null) setAsk(null);
        return;
      }
      if (!popoverRef.current?.contains(event.target as Node)) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.stopPropagation();
        // Left / Right move the caret in the comment.
        if (event.target instanceof HTMLInputElement && (event.key === "ArrowLeft" || event.key === "ArrowRight")) return;
        event.preventDefault();
        const buttons = Array.from(popoverRef.current.querySelectorAll<HTMLElement>(CONTROLS));
        if (buttons.length === 0) return;
        const current = buttons.indexOf(document.activeElement as HTMLElement);
        const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
        const next = current < 0 ? 0 : (current + delta + buttons.length) % buttons.length;
        buttons[next]?.focus();
        return;
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [asking, pendingKey, expanded, onExpandedChange, popoverVisible, visibleError]);

  const showProject = approvals.some(({ projectId }) => projectId !== selectedProjectId);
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
        title={`Pending approvals (${approvals.length})${approvals.length > 0 ? `: ${first}` : ""}`}
        className="flex h-7 w-full items-center gap-1.5 overflow-hidden rounded-md bg-warning/10 px-2.5 text-left text-xs focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
      >
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
        )}
        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-warning">
          <span>Pending approvals</span>
          <span className="shrink-0 tabular-nums">({approvals.length})</span>
        </span>
        {!expanded && approvals.length > 0 ? (
          <span className="hidden min-w-0 flex-1 basis-0 truncate text-2xs text-muted-foreground 2xl:inline">
            {first}
            {approvals.length > 1 ? ` · +${approvals.length - 1} more` : ""}
          </span>
        ) : null}
      </button>
      {popoverVisible ? (
        <div
          ref={popoverRef}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.stopPropagation();
          }}
          className="absolute right-0 top-full z-40 mt-1 max-h-80 w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-lg outline-none"
        >
          {visibleError ? (
            <p role="alert" className="border-b border-border bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {visibleError}
            </p>
          ) : null}
          {expanded ? (
            <ul className="divide-y divide-border">
              {approvals.map((approval) => (
                <PipelineApprovalItem
                  key={approval.key}
                  approval={approval}
                  showProject={showProject}
                  busy={pendingKey === approval.key}
                  disabled={pendingKey !== null}
                  asking={asking?.key === approval.key ? asking.status : null}
                  onAsk={(status) => setAsk(status && { key: approval.key, status, comment: "" })}
                  comment={asking?.key === approval.key ? asking.comment : ""}
                  onCommentChange={(comment) => setAsk((current) => current && { ...current, comment })}
                  // Stays open until it is decided, so a failure does not lose the comment.
                  onDecide={(status, comment) => onDecide({ approval, status, comment }, () => setAsk(null))}
                />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
