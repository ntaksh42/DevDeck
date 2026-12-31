import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { commandErrorMessage } from "@/lib/azdoCommands";
import { resolveLinkedPr } from "./resolveLinkedPr";
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";
import { focusPrimaryGrid, isEditableTarget } from "@/lib/utils";
import { isAuthoredRow } from "../toReviewSummary";
import { prefetchOpeningDiff } from "./prefetchOpeningDiff";
import { AllReviewedDialog } from "./AllReviewedDialog";
import { neighbourPr, nextUnvotedPr, samePr, OPEN_LINKED_DIFF, type LinkedDiff, OPEN_PR_DIFF_REVIEW_EVENT, type OpenPrDiffReviewDetail } from "./openPrDiffReview";

const PrDiffReview = lazy(() => import("./PrDiffReview").then((module) => ({ default: module.PrDiffReview })));

/** Mounted once at the app root; shows the file review when asked to. */
export function PrDiffReviewHost() {
  const client = useQueryClient();
  const [open, setOpen] = useState<OpenPrDiffReviewDetail | { target: LinkedDiff; resumeId: number; returnFocus: HTMLElement | null } | null>(null);
  const moved = useRef(false);
  const resumeId = useRef(0);
  // Sent on without a vote: Submit & next does not come back to these.
  const passed = useRef<ReviewPullRequestSummary[]>([]);
  const [finished, setFinished] = useState(false);
  const target = open && "target" in open ? open.target : null;
  const linked = useQuery({
    queryKey: ["linkedDiff", target?.organizationId, target?.repositoryId, target?.pullRequestId, target?.github],
    queryFn: () => resolveLinkedPr(target!, client),
    enabled: !!target,
    retry: false,
    staleTime: 30_000,
  });

  useEffect(() => {
    function onOpen(event: Event) {
      const detail = (event as CustomEvent<OpenPrDiffReviewDetail>).detail;
      if (detail?.pr) {
        void prefetchOpeningDiff(client, detail.pr, detail.filePath);
        moved.current = false;
        passed.current = [];
        setFinished(false);
        setOpen(detail);
      }
    }
    function onLinked(event: Event) {
      const target = (event as CustomEvent<LinkedDiff>).detail;
      moved.current = false;
      setFinished(false);
      setOpen({ target, resumeId: target.resumeReview ? ++resumeId.current : 0, returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null });
    }
    window.addEventListener(OPEN_LINKED_DIFF, onLinked);
    window.addEventListener(OPEN_PR_DIFF_REVIEW_EVENT, onOpen);
    return () => {
      window.removeEventListener(OPEN_LINKED_DIFF, onLinked);
      window.removeEventListener(OPEN_PR_DIFF_REVIEW_EVENT, onOpen);
    };
  }, [client]);

  useEffect(() => {
    if (target && linked.data) void prefetchOpeningDiff(client, linked.data, target.thread?.filePath, true);
  }, [client, target, linked.data]);

  if (!open) return null;

  function close() {
    const opener = open?.returnFocus;
    const advanced = moved.current;
    moved.current = false;
    setFinished(false);
    setOpen(null);
    window.setTimeout(() => {
      if (!advanced && opener && opener !== document.body && document.contains(opener)) opener.focus();
      else focusPrimaryGrid();
    }, 0);
  }

  const pr = "pr" in open ? open.pr : linked.data;
  const pending = <LoadingDiff error={linked.error} onClose={close} />;
  if (!pr) return pending;
  const queue = "queue" in open ? open.queue : undefined;
  const nextPr = nextUnvotedPr(pr, queue?.filter((item) => samePr(item, pr) || !passed.current.some((done) => samePr(done, item))));

  function show(next: ReviewPullRequestSummary) {
    if (!open || !("pr" in open)) return;
    moved.current = true;
    open.onSelectPr?.(next);
    setOpen((now) => (now && "pr" in now ? { ...now, pr: next, filePath: undefined } : now));
  }

  function onSent(vote: number | null, moveOn: boolean) {
    if (!pr || !queue) return;
    if (vote == null) {
      if (moveOn) passed.current.push(pr);
      return;
    }
    // The list the review was opened from is a copy, so the vote is noted here too.
    setOpen((now) => (now && "queue" in now ? { ...now, queue: now.queue?.map((item) => (samePr(item, pr) ? { ...item, myVote: vote } : item)) } : now));
    // Own pull requests carry no vote, so their list is never finished.
    if (moveOn && vote !== 0 && !isAuthoredRow(pr) && queue.every((item) => item.myVote || samePr(item, pr))) setFinished(true);
  }

  /** Alt+J / Alt+K, unless something is being written or a dialog or menu is open. */
  function onKeyDownCapture(event: KeyboardEvent) {
    const direction = { j: 1, k: -1 }[event.key.toLowerCase()] as 1 | -1 | undefined;
    if (!direction || !pr || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (isEditableTarget(target) || !target.closest("[role=dialog],[role=alertdialog],[role=menu]")?.matches("[data-diff-review]")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const next = queue ? neighbourPr(pr, queue, direction) : null;
    if (next) show(next);
    else pushToast(!queue ? "Open the files with V in a pull request list to go on to the next one." : direction > 0 ? "This is the last pull request in the list." : "This is the first pull request in the list.", undefined, NOTICE_TOAST_MS);
  }

  return (
    <div className="contents" onKeyDownCapture={onKeyDownCapture}>
    <Suspense fallback={pending}>
      <PrDiffReview
        key={`${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}:${"resumeId" in open ? open.resumeId : 0}`}
        pr={pr}
        initialPath={"filePath" in open ? open.filePath : target?.thread?.filePath}
        initialThread={target?.thread}
        linked={!!target}
        resumeReview={target?.resumeReview}
        nextPr={nextPr}
        onOpenNext={nextPr ? () => show(nextPr) : undefined}
        onSent={onSent}
        onClose={close}
      />
    </Suspense>
    {finished && queue ? <AllReviewedDialog queue={queue} onBack={close} onStay={() => { setFinished(false); window.setTimeout(() => document.querySelector<HTMLElement>("[data-diff-review]")?.focus(), 0); }} /> : null}
    </div>
  );
}

function LoadingDiff({ error, onClose }: { error: unknown; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="Opening pull request diff"
      className="fixed inset-0 z-40 flex items-center justify-center gap-3 bg-background text-sm"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}>
      <span role={error ? "alert" : "status"}>{error ? commandErrorMessage(error) : "Loading diff…"}</span>
      <button autoFocus type="button" className="rounded border border-input px-2 py-1" onClick={onClose}>Back</button>
    </div>
  );
}
