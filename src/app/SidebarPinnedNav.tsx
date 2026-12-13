import { Bot, Inbox, Sparkles } from "lucide-react";
import { NavButton, type NavBadgeTone } from "@/components/Nav";
import { useHomeNewCount } from "@/features/home/useHomeBot";
import type { View } from "./types";

/** The views pinned above the reorderable sections: Home, Inbox, Agent Work. */
export function SidebarPinnedNav({
  activeView,
  disabled,
  inboxBadge,
  agentWorkBadge,
  agentWorkBadgeTone = "neutral",
  onNavigate,
}: {
  activeView: View;
  disabled: boolean;
  inboxBadge: number | null;
  agentWorkBadge?: number | null;
  agentWorkBadgeTone?: NavBadgeTone;
  onNavigate: (view: View) => void;
}) {
  const homeBadge = useHomeNewCount(!disabled && activeView !== "home");
  return (
    <div className="mb-2 space-y-0.5 border-b border-border pb-2">
      <NavButton
        active={activeView === "home"}
        disabled={disabled}
        icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
        label="Home"
        badge={activeView === "home" ? null : homeBadge}
        badgeTone="info"
        onClick={() => onNavigate("home")}
      />
      <NavButton
        active={activeView === "inbox"}
        disabled={disabled}
        icon={<Inbox className="h-4 w-4" aria-hidden="true" />}
        label="Inbox"
        badge={inboxBadge}
        badgeTone="alert"
        onClick={() => onNavigate("inbox")}
      />
      <NavButton
        active={activeView === "autoQueue"}
        disabled={disabled}
        icon={<Bot className="h-4 w-4" aria-hidden="true" />}
        label="Agent Work"
        badge={agentWorkBadge}
        badgeTone={agentWorkBadgeTone}
        onClick={() => onNavigate("autoQueue")}
      />
    </div>
  );
}
