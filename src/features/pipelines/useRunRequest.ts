import { useEffect } from "react";
import { revealPane } from "@/lib/utils";
import type { RunSelection } from "./PipelineRunsGrid";

/**
 * Shows a run another view asked for and puts the keyboard in it. Call it after
 * the effects that reset the view, which also run when it opens.
 */
export function useRunRequest(
  request: RunSelection | null,
  show: (run: RunSelection) => void,
  onHandled?: () => void,
): void {
  useEffect(() => {
    if (!request) return;
    show(request);
    onHandled?.();
    // Once the preview shows the run; focus on the board would put it back on the latest one.
    window.setTimeout(() => {
      revealPane("preview");
      document.querySelector<HTMLElement>("[data-primary-preview='true']")?.focus({ preventScroll: true });
    }, 0);
  }, [request]); // eslint-disable-line react-hooks/exhaustive-deps
}
