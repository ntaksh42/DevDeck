import { AppWindow, ExternalLink } from "lucide-react";
import {
  PREVIEW_TOOLBAR_ICON_BUTTON_CLASS,
  PreviewToolbar,
  type PreviewToolbarZoom,
} from "@/components/PreviewToolbar";

// Tab-strip controls of the Inbox conversation: the two "open" actions as icon
// buttons ahead of the shared zoom + "⋯" View options group.
export function InboxPreviewToolbar({
  zoom,
  canOpenInApp,
  canOpenInBrowser,
  canCopyLink,
  canAskAgent,
  canRemind,
  onOpenInApp,
  onOpenInBrowser,
  onCopyLink,
  onAskAgent,
  onRemind,
  onOpenThread,
}: {
  zoom: PreviewToolbarZoom;
  canOpenInApp: boolean;
  canOpenInBrowser: boolean;
  canCopyLink: boolean;
  canAskAgent: boolean;
  canRemind: boolean;
  onOpenInApp: () => void;
  onOpenInBrowser: () => void;
  onCopyLink: () => void;
  onAskAgent: () => void;
  onRemind: () => void;
  /** Set when Azure DevOps can open the pull request at this thread. */
  onOpenThread?: () => void;
}) {
  return (
    <PreviewToolbar
      zoom={zoom}
      leading={
        <>
          <button
            type="button"
            disabled={!canOpenInApp}
            onClick={onOpenInApp}
            aria-label="Open in DevDeck (Shift+Enter)"
            title="Open in DevDeck (Shift+Enter)"
            className={PREVIEW_TOOLBAR_ICON_BUTTON_CLASS}
          >
            <AppWindow className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canOpenInBrowser}
            onClick={onOpenInBrowser}
            aria-label="Open in Azure DevOps (O / Ctrl+Enter)"
            title="Open in Azure DevOps (O / Ctrl+Enter)"
            className={PREVIEW_TOOLBAR_ICON_BUTTON_CLASS}
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </>
      }
      items={[
        ...(onOpenThread ? [{ label: "Open thread in Azure DevOps", onSelect: onOpenThread }] : []),
        { label: "Copy URL", hint: "C", onSelect: onCopyLink, disabled: !canCopyLink },
        { label: "Ask the agent", hint: "Q", onSelect: onAskAgent, disabled: !canAskAgent },
        { label: "Remind if no reply…", hint: "W", onSelect: onRemind, disabled: !canRemind },
      ]}
    />
  );
}
