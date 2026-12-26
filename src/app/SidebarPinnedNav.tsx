import { Inbox, Search } from "lucide-react";
import { NavButton } from "@/components/Nav";
import type { View } from "./types";

/** Views pinned above the reorderable sections: Inbox and Search. */
export function SidebarPinnedNav({
  activeView,
  disabled,
  inboxBadge,
  onNavigate,
}: {
  activeView: View;
  disabled: boolean;
  inboxBadge: number | null;
  onNavigate: (view: View) => void;
}) {
  return (
    <div className="mb-2 space-y-0.5 border-b border-border pb-2">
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
        active={activeView === "search"}
        disabled={disabled}
        icon={<Search className="h-4 w-4" aria-hidden="true" />}
        label="Search"
        shortcut="Ctrl+Shift+F"
        onClick={() => onNavigate("search")}
      />
    </div>
  );
}
