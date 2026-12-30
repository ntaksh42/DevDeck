import { useEffect, useRef, type ReactNode } from "react";
import { OPEN_PR_COMMENTS_EVENT } from "@/lib/utils";

/**
 * The preview's comments, closed until asked for: `M`, `Shift+M` and `F` open
 * them (`openPrComments`), the comment badge in the header opens and closes them.
 */
export function PrCommentsFold({
  open,
  onOpen,
  children,
}: {
  open: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.addEventListener(OPEN_PR_COMMENTS_EVENT, onOpen);
    return () => element?.removeEventListener(OPEN_PR_COMMENTS_EVENT, onOpen);
  }, [onOpen]);
  // Warm the review UI while the PR preview is idle. No file contents are fetched.
  useEffect(() => {
    if (typeof requestIdleCallback === "undefined") return;
    const idle = requestIdleCallback(() => {
      void import("./diff-review/PrDiffReview").catch(() => {
        // The lazy import can retry when the user opens the review.
      });
    });
    return () => cancelIdleCallback(idle);
  }, []);

  // Mounted while closed: code snippets are loaded before the first open, and an unsent comment survives closing.
  return (
    <div ref={ref} data-pr-comments="true" hidden={!open}>
      {children}
    </div>
  );
}
