import type { PreviewToolbarZoom } from "@/components/PreviewToolbar";
import { ViewOptionsMenu } from "@/components/ViewOptionsMenu";

/** The "⋯" at the end of the open row's action line: everything without a button of its own. */
export function InboxPreviewToolbar({
  zoom,
  canOpenInBrowser,
  canCopyLink,
  onOpenThread,
  onOpenInApp,
  onOpenInBrowser,
  onCopyLink,
  onAskAgent,
  onRemind,
}: {
  zoom: PreviewToolbarZoom;
  canOpenInBrowser: boolean;
  canCopyLink: boolean;
  /** Set when Azure DevOps can open the pull request at this thread. */
  onOpenThread?: () => void;
  onOpenInApp: () => void;
  onOpenInBrowser: () => void;
  onCopyLink: () => void;
  onAskAgent: () => void;
  onRemind: () => void;
}) {
  return (
    <ViewOptionsMenu
      items={[
        { label: "Open in DevDeck", hint: "Shift+Enter", onSelect: onOpenInApp },
        { label: "Open in Azure DevOps", hint: "O", onSelect: onOpenInBrowser, disabled: !canOpenInBrowser },
        ...(onOpenThread ? [{ label: "Open thread in Azure DevOps", onSelect: onOpenThread }] : []),
        { label: "Copy URL", hint: "C", onSelect: onCopyLink, disabled: !canCopyLink },
        { label: "Ask the agent", hint: "Q", onSelect: onAskAgent },
        { label: "Remind if no reply…", hint: "W", onSelect: onRemind },
        { label: "Zoom in", hint: "Ctrl++", onSelect: zoom.onZoomIn, disabled: !zoom.canZoomIn, keepOpen: true },
        { label: "Zoom out", hint: "Ctrl+-", onSelect: zoom.onZoomOut, disabled: !zoom.canZoomOut, keepOpen: true },
        { label: `Reset zoom (${Math.round(zoom.zoom * 100)}%)`, hint: "Ctrl+0", onSelect: zoom.onResetZoom, disabled: zoom.zoom === 1, keepOpen: true },
      ]}
    />
  );
}
