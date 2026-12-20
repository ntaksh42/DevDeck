import { lazy, Suspense, useEffect, useState } from "react";
import { focusPrimaryGrid } from "@/lib/utils";
import { OPEN_PR_DIFF_REVIEW_EVENT, type OpenPrDiffReviewDetail } from "./openPrDiffReview";

const PrDiffReview = lazy(() => import("./PrDiffReview").then((module) => ({ default: module.PrDiffReview })));

/** Mounted once at the app root; shows the file review when asked to. */
export function PrDiffReviewHost() {
  const [open, setOpen] = useState<OpenPrDiffReviewDetail | null>(null);

  useEffect(() => {
    function onOpen(event: Event) {
      const detail = (event as CustomEvent<OpenPrDiffReviewDetail>).detail;
      if (detail?.pr) setOpen(detail);
    }
    window.addEventListener(OPEN_PR_DIFF_REVIEW_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PR_DIFF_REVIEW_EVENT, onOpen);
  }, []);

  if (!open) return null;

  function close() {
    const target = open?.returnFocus ?? null;
    setOpen(null);
    window.setTimeout(() => {
      if (target && document.contains(target)) target.focus();
      else focusPrimaryGrid();
    }, 0);
  }

  return (
    <Suspense fallback={null}>
      <PrDiffReview
        key={`${open.pr.organizationId}:${open.pr.repositoryId}:${open.pr.pullRequestId}`}
        pr={open.pr}
        initialPath={open.filePath}
        onClose={close}
      />
    </Suspense>
  );
}
