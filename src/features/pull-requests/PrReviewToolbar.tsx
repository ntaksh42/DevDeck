import { RefreshCw } from "lucide-react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { openMailtoUrl } from "@/lib/openExternal";
import { PreviewToolbar } from "@/components/PreviewToolbar";
import { buildPullRequestEmailLink } from "./prEmailLink";

// View controls for the PR review tabs. Rendered in the dock tab strip (the
// panels' `headerActions`) rather than in the PR header, so the title can sit
// at the top of the pane instead of under a row of icons.
export function PrReviewToolbar({
  selectedPr,
  title,
  maximized,
  onToggleMaximize,
  onOpenLinkedWorkItems,
  refreshing = false,
  onRefresh,
  zoom,
  canZoomIn,
  canZoomOut,
  onZoomIn,
  onZoomOut,
  onResetZoom,
}: {
  selectedPr: ReviewPullRequestSummary | null;
  title: string | null;
  maximized: boolean;
  onToggleMaximize?: () => void;
  onOpenLinkedWorkItems?: () => void;
  refreshing?: boolean;
  onRefresh?: () => void;
  zoom: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
}) {
  function emailLink() {
    if (!selectedPr) return;
    void openMailtoUrl(
      buildPullRequestEmailLink({
        pullRequestId: selectedPr.pullRequestId,
        title: title ?? selectedPr.title,
        webUrl: selectedPr.webUrl,
      }),
    );
  }

  return (
    <div className="flex items-center gap-0.5">
      {selectedPr && onRefresh ? (
        <button
          type="button"
          disabled={refreshing}
          onClick={onRefresh}
          title="Refresh pull request preview"
          aria-label="Refresh pull request preview"
          className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      ) : null}
      <PreviewToolbar
        zoom={{ zoom, canZoomIn, canZoomOut, onZoomIn, onZoomOut, onResetZoom }}
        maximize={
          onToggleMaximize
            ? { maximized, onToggle: onToggleMaximize, label: "Maximize review panel" }
            : undefined
        }
        items={[
          ...(selectedPr ? [{ label: "Email a link", onSelect: emailLink }] : []),
          ...(selectedPr && onOpenLinkedWorkItems
            ? [{ label: "Preview linked work items", onSelect: onOpenLinkedWorkItems, hint: "T" }]
            : []),
        ]}
      />
    </div>
  );
}
