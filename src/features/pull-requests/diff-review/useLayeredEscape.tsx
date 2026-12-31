import { useFocusTrap } from "@/lib/useFocusTrap";
import { useEffect, useState, type KeyboardEvent, type RefObject } from "react";

/** How long the second Esc counts as "twice in a row". */
const LEAVE_WINDOW_MS = 2000;

/**
 * Esc in the file review: it first closes whatever is open (comment box, find
 * bar, callers). With nothing open it takes two presses to leave, so one
 * stray Esc does not throw away the place in the review.
 */
export function useLayeredEscape(closeTop: (() => void) | null, leave: () => void) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), LEAVE_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  return {
    press() {
      // A reply or edit box left open in a thread keeps its own state: send it the Esc it closes on.
      const open = [...document.querySelectorAll("[data-diff-review] textarea")].find((box) => !box.closest("[data-agent-panel]"));
      if (closeTop) closeTop();
      else if (open) open.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      else if (armed) leave();
      else setArmed(true);
    },
    /** True for a held-down Esc, which must not count twice; other keys start over. */
    ignore(event: KeyboardEvent) {
      if (event.key !== "Escape") setArmed(false);
      else if (event.repeat) event.preventDefault();
      return event.key === "Escape" && event.repeat;
    },
    hint: armed ? (
      <p role="status" className="pointer-events-none absolute bottom-10 left-1/2 z-50 -translate-x-1/2 rounded-md bg-foreground px-3 py-1.5 text-sm text-background shadow-lg">
        Press Esc again to leave the review
      </p>
    ) : null,
  };
}

/** Scrolls a newly opened comment box, buttons included, into the diff's view. */
export function useRevealComposer(scrollRef: RefObject<HTMLDivElement | null>, target: object | null) {
  useEffect(() => {
    if (!target) return;
    const frame = requestAnimationFrame(() =>
      scrollRef.current?.querySelector<HTMLElement>("[data-diff-composer]")?.scrollIntoView?.({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [scrollRef, target]);
}

export function useReviewDialogFocus(
  rootRef: RefObject<HTMLDivElement | null>,
  resumeReview: boolean | undefined,
  setSubmitting: (open: boolean) => void,
) {
  useFocusTrap(rootRef);
  useEffect(() => {
    rootRef.current?.focus();
    if (!resumeReview) return;
    // Mount the confirmation after the diff registers its focus trap.
    const frame = window.requestAnimationFrame(() => setSubmitting(true));
    return () => window.cancelAnimationFrame(frame);
  }, [rootRef, resumeReview, setSubmitting]);
}
