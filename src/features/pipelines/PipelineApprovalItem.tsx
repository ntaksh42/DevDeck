import { type KeyboardEvent, useEffect, useRef } from "react";
import { Check, Loader2, X } from "lucide-react";
import { formatRelativeDate, isImeComposing } from "@/lib/utils";
import type { ApprovalDecision, ProjectApproval } from "./usePipelineApprovals";

type Status = ApprovalDecision["status"];

const TONE: Record<Status, string> = {
  approved: "border-success/40 bg-success/15 text-success hover:bg-success/25",
  rejected: "border-border bg-card text-foreground hover:bg-secondary",
};
const ACTION =
  "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

/** One pending approval: Approve / Reject, then a confirmation with an optional comment. */
export function PipelineApprovalItem({
  approval,
  showProject,
  busy,
  disabled,
  asking,
  comment,
  onAsk,
  onCommentChange,
  onDecide,
}: {
  approval: ProjectApproval;
  showProject: boolean;
  busy: boolean;
  disabled: boolean;
  /** The decision waiting for confirmation, if it is this request's. */
  asking: Status | null;
  comment: string;
  onCommentChange: (comment: string) => void;
  /** Asks to confirm a decision; `null` goes back to the two buttons. */
  onAsk: (status: Status | null) => void;
  onDecide: (status: Status, comment: string | undefined) => void;
}) {
  const heading = [showProject ? approval.projectName : null, approval.pipelineName, approval.runName]
    .filter(Boolean)
    .join(" · ");
  const rootRef = useRef<HTMLLIElement | null>(null);
  const askedRef = useRef<Status | null>(null);

  // Going back from the confirmation returns to the button that asked for it.
  useEffect(() => {
    const asked = askedRef.current;
    askedRef.current = asking;
    if (asked && !asking && document.activeElement === document.body) {
      rootRef.current?.querySelector<HTMLElement>(`[data-decision="${asked}"]:not(:disabled)`)?.focus();
    }
  }, [asking]);

  return (
    <li ref={rootRef} className="px-3 py-2 text-xs">
      <div className="flex items-center gap-3">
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
            {approval.minRequiredApprovers > 1 ? ` · ${approval.minRequiredApprovers} approvers required` : ""}
            {approval.createdOn ? ` · ${formatRelativeDate(approval.createdOn)}` : ""}
          </p>
        </div>
        {asking ? null : (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-decision="approved"
              disabled={disabled}
              onClick={() => onAsk("approved")}
              className={`${ACTION} ${TONE.approved}`}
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
              data-decision="rejected"
              disabled={disabled}
              onClick={() => onAsk("rejected")}
              className={`${ACTION} ${TONE.rejected}`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Reject
            </button>
          </div>
        )}
      </div>
      {asking ? (
        <ApprovalConfirm
          key={asking}
          status={asking}
          approvers={approval.minRequiredApprovers}
          comment={comment}
          onCommentChange={onCommentChange}
          disabled={disabled}
          onCancel={() => onAsk(null)}
          onConfirm={(comment) => onDecide(asking, comment)}
        />
      ) : null}
    </li>
  );
}

function ApprovalConfirm({
  status,
  approvers,
  comment,
  onCommentChange,
  disabled,
  onCancel,
  onConfirm,
}: {
  status: Status;
  approvers: number;
  comment: string;
  onCommentChange: (comment: string) => void;
  disabled: boolean;
  onCancel: () => void;
  onConfirm: (comment: string | undefined) => void;
}) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  // Starts on the safe choice, like the other confirmations on this screen.
  useEffect(() => cancelRef.current?.focus(), []);
  const question =
    status === "rejected"
      ? "Reject and stop the run?"
      : approvers > 1
        ? `Approve? The run continues after ${approvers} approvals.`
        : "Approve and let the run continue?";
  const confirm = () => onConfirm(comment.trim() || undefined);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || isImeComposing(event)) return;
    event.preventDefault();
    if (!disabled) confirm();
  }

  return (
    <div role="alertdialog" aria-label={question} className="mt-2 grid gap-1.5 border-t border-border pt-2">
      <p className="font-medium text-foreground">{question}</p>
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={comment}
          readOnly={disabled}
          onChange={(event) => onCommentChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Comment (optional)"
          aria-label="Comment (optional)"
          className="h-7 min-w-0 flex-1 rounded-md border border-input bg-field px-2 text-xs outline-none focus:ring-2 focus:ring-ring"
        />
        <button ref={cancelRef} type="button" disabled={disabled} onClick={onCancel} className={`${ACTION} ${TONE.rejected}`}>
          Cancel
        </button>
        <button type="button" disabled={disabled} onClick={confirm} className={`${ACTION} ${
          status === "approved" ? TONE.approved : "border-red-600 bg-red-600 text-white hover:bg-red-700"
        }`}>
          {status === "approved" ? "Approve" : "Reject"}
        </button>
      </div>
    </div>
  );
}
