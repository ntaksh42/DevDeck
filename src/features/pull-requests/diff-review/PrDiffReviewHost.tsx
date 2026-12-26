import { useQuery } from "@tanstack/react-query";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { commandErrorMessage } from "@/lib/azdoCommands";
import { resolveLinkedPr } from "./resolveLinkedPr";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { focusPrimaryGrid } from "@/lib/utils";
import { nextUnvotedPr, OPEN_LINKED_DIFF, type LinkedDiff, OPEN_PR_DIFF_REVIEW_EVENT, type OpenPrDiffReviewDetail } from "./openPrDiffReview";

const PrDiffReview = lazy(() => import("./PrDiffReview").then((module) => ({ default: module.PrDiffReview })));

/** Mounted once at the app root; shows the file review when asked to. */
export function PrDiffReviewHost() {
  const [open, setOpen] = useState<OpenPrDiffReviewDetail | { target: LinkedDiff; returnFocus: HTMLElement | null } | null>(null);
  const moved = useRef(false);
  const target = open && "target" in open ? open.target : null;
  const linked = useQuery({
    queryKey: ["linkedDiff", target?.organizationId, target?.repositoryId, target?.pullRequestId],
    queryFn: () => resolveLinkedPr(target!),
    enabled: !!target,
    retry: false,
    staleTime: 30_000,
  });

  useEffect(() => {
    function onOpen(event: Event) {
      const detail = (event as CustomEvent<OpenPrDiffReviewDetail>).detail;
      if (detail?.pr) {
        moved.current = false;
        setOpen(detail);
      }
    }
    function onLinked(event: Event) {
      const target = (event as CustomEvent<LinkedDiff>).detail;
      moved.current = false;
      setOpen({ target, returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null });
    }
    window.addEventListener(OPEN_LINKED_DIFF, onLinked);
    window.addEventListener(OPEN_PR_DIFF_REVIEW_EVENT, onOpen);
    return () => {
      window.removeEventListener(OPEN_LINKED_DIFF, onLinked);
      window.removeEventListener(OPEN_PR_DIFF_REVIEW_EVENT, onOpen);
    };
  }, []);

  if (!open) return null;

  function close() {
    const opener = open?.returnFocus;
    const advanced = moved.current;
    moved.current = false;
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
  const nextPr = "pr" in open ? nextUnvotedPr(pr, queue) : null;
  const openNext =
    nextPr && "pr" in open
      ? () => {
          moved.current = true;
          open.onSelectPr?.(nextPr);
          const remaining = open.queue?.filter(
            (item) =>
              !(
                item.organizationId === pr.organizationId &&
                item.repositoryId === pr.repositoryId &&
                item.pullRequestId === pr.pullRequestId
              ),
          );
          setOpen({ ...open, pr: nextPr, filePath: undefined, queue: remaining });
        }
      : undefined;
  return (
    <Suspense fallback={pending}>
      <PrDiffReview
        key={`${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}`}
        pr={pr}
        initialPath={"filePath" in open ? open.filePath : target?.thread?.filePath}
        initialThread={target?.thread}
        nextPr={nextPr}
        onOpenNext={openNext}
        onClose={close}
      />
    </Suspense>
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
