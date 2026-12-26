import type { HelpSection } from "@/lib/helpEvents";
import type { KeybindingId, KeybindingMap } from "@/lib/keybindings";

export interface HelpShortcutGroup {
  id?: HelpSection;
  title: string;
  items: ReadonlyArray<readonly [label: string, keys: string]>;
}

export function buildHelpGroups(keys: KeybindingMap): HelpShortcutGroup[] {
  const combo = (id: KeybindingId) => keys[id] || "—";
  const gotoLeader = combo("gotoLeader");
  return [
    {
      title: "Navigation",
      items: [
        ["Settings", combo("openSettings")],
        ["Focus left navigation", combo("focusNavigation")],
        ["Collapse / expand left navigation", combo("toggleSidebar")],
        ["Open / close the Agent panel", combo("toggleAgent")],
        ["Agent panel: move / fold / reply / new / close", "↑↓ · → ← · R · M · Esc"],
        ["Agent panel: show / re-attach / resolve / delete / undo", "Enter · L · X · Del · Ctrl+Z"],
        ["Move in left navigation", "↑ ↓ · Home · End"],
        ["Reorder navigation entry", "Alt+↑ / Alt+↓"],
        ["Expand / collapse section · open item · typeahead", "← → · Enter · A–Z"],
        ["Back / forward through views", "Alt+← / Alt+→"],
        ["Sync now · refresh current view", `${combo("syncNow")} · ${combo("refreshCurrentView")}`],
        ["Command palette", combo("commandPalette")],
        ["Focus grid · focus preview · views panel", `${combo("focusGrid")} · ${combo("focusPreview")} · ${combo("focusViewsPanel")}`],
        ["Next / previous visible pane (wraps around)", "Ctrl+Tab / Ctrl+Shift+Tab"],
        ["Grid → preview / back to grid", "Enter / → · Esc / ←"],
      ],
    },
    {
      title: `Go to view (${gotoLeader} then …)`,
      items: [
        ["Inbox · Cross-org summary", `${combo("gotoInbox")} · ${combo("gotoCrossOrgSummary")}`],
        ["My Reviews · My PRs · PR Search", `${combo("gotoMyReviews")} · ${combo("gotoMyPullRequests")} · ${combo("gotoPullRequestSearch")}`],
        ["My Items · Work Item Views · WI Search", `${combo("gotoMyWorkItems")} · ${combo("gotoWorkItemViews")} · ${combo("gotoWorkItemSearch")}`],
        ["Pipelines · Notifications · Settings", `${combo("gotoPipelines")} · ${combo("gotoNotifications")} · ${combo("gotoSettings")}`],
      ],
    },
    {
      id: "reviews",
      title: "My Reviews / My Pull Requests",
      items: [
        ["Focus search · open preview · open in browser", "/ · Enter / → · O / Ctrl+Enter"],
        ["Vote: Approve / Suggestions / Wait / Reject / None", "A / S / W / X / 0"],
        ["Review files (diff, Viewed, line comments)", "V"],
        ["Request agent review (selected rows)", "I"],
        ["Show drafts · group by status / repository", "D · B"],
        ["Maximize preview · snooze · mark done / restore", "\\ · Z · E"],
        ["Copy URL · Grid · Links · Markdown", "C · Ctrl+C · Ctrl+Shift+C · L"],
        ["Focus PR comment · next unresolved reply · filter comments", `${combo("focusComment")} / M · Shift+M · F`],
        ["Comment on review result (Result tab)", "R"],
        ["Move row · select multiple", "J/K ↑ ↓ · Shift+↑↓"],
        ["Next / prev PR needing action (My Pull Requests)", "N / Shift+N"],
      ],
    },
    {
      id: "file-review",
      title: "PR file review",
      items: [
        ["Definition · callers · move · close", "F12 · Shift+F12 · ↑/↓ · Esc"],
        ["Add to review · submit review", "Ctrl+Shift+Enter · Shift+S"],
        ["Submit with Approve / Suggestions / Wait / Reject / None", "Shift+S, then A / S / W / X / 0"],
        ["C# / C++ dependencies", "Shift+U"],
        ["Check line later · list · ask agent · history", "B · Shift+B · I · H"],
        ["Next / prev file · viewed · viewed and next", "J / K · V · Shift+V"],
        ["Toggle PR Overview", "Alt+O"],
        ["Next / prev change · comment · go to file", "N / P · Shift+N/P · Ctrl+P"],
        ["Find a comment", "Ctrl+M"],
        ["Line cursor · select range · copy link", "↑/↓ · Shift+↑↓ · L / Shift+L"],
        ["Scroll by page · to top / bottom", "PgDn / PgUp · Space / Shift+Space · Home / End"],
        ["Comment on line / file · reply · resolve", "C / Shift+C · R / Shift+R"],
        ["Fold comments · split · full file · whitespace", "Z · D · F · W"],
        ["Zoom diff in / out / reset", "Ctrl+Scroll · Ctrl+= / - / 0"],
        ["Show / hide closed comments · open on line", "Q · Enter"],
        ["Filter files · find in file · search PR", "/ · Ctrl+F · Ctrl+Shift+F"],
        ["Pick a filtered file · unviewed only · new only", "/ then ↑/↓ Enter · Alt+U · Alt+N"],
        ["Next / prev PR search hit · keep Go to file open", "F4 / Shift+F4 · Ctrl+Enter"],
        ["Toggle file list · leave review", "Ctrl+B · Esc ×2"],
      ],
    },
    {
      id: "pr-search",
      title: "PR Search / WI Search",
      items: [
        ["Focus search · open preview · open in browser", "/ · Enter / → · O / Ctrl+Enter"],
        ["Maximize preview · copy URL / Grid / Link / Markdown", "\\ · C · Ctrl+C · Ctrl+Shift+C · L"],
        ["Move row · select multiple", "J/K ↑ ↓ · Shift+↑↓"],
      ],
    },
    {
      id: "work-items",
      title: "Work Items & Views",
      items: [
        ["Investigate · focus search · open preview", "I · / · Enter / →"],
        ["Open in Azure DevOps · duplicate · snooze", "O / Ctrl+Enter · D · Z"],
        ["Assign · change state · priority · custom field", "A · S · P · F"],
        ["Apply / discard / undo pending changes", `${combo("applyStaged")} · Esc · U`],
        ["Focus comment · post comment", `${combo("focusComment")} / M · Ctrl+Enter`],
        ["Copy URL · Grid · Link · Markdown", "C · Ctrl+C · Ctrl+Shift+C · L"],
        ["Views: prev / next · jump 1–9 · cards/chips", "[ / ] · Ctrl+1–9 · Ctrl+B"],
        ["Views: reorder · add / edit / run / delete", "Shift+←→ · N / E / R / Del"],
        ["Result: comment · open note · next/prev note", "R / C · Enter · ] ["],
      ],
    },
    {
      id: "pipelines",
      title: "Pipelines",
      items: [
        ["Move between watched pipelines · expand · unwatch", "J/K ↑ ↓ · Enter · Del"],
        ["Queue run · watch · definition · reorder", "Q · W · D · Alt+↑↓"],
        ["Open run preview · open in browser", "Enter · Ctrl+Enter"],
        ["First failure · re-run · cancel · retry stage", "F · R · X · T"],
      ],
    },
    {
      id: "inbox",
      title: "Inbox",
      items: [
        ["Move row · open in app / web", "J/K ↑ ↓ · Shift+Enter · O"],
        ["Go into the conversation · back to the row", "Enter / → · Esc / ←"],
        ["All / Mentions / Replies / Assigned / Waiting · sort or filter a column", "Shift+Tab, then ← → or Enter"],
        ["Done / reopen · resolve + done · snooze · remind", "E · Shift+E · Z · W"],
        ["Mark row / range · undo last bulk change", "X / Shift+↑↓ · U"],
        ["Scroll conversation · toggle description · related link", "Space · D · 1–9"],
        ["Reply · reply with Claude draft · ask agent", `${combo("focusComment")} / M · Shift+R · Q`],
        ["Post reply · post & resolve", "Ctrl+Enter · Ctrl+Shift+Enter"],
      ],
    },
    {
      id: "notifications",
      title: "Notifications",
      items: [
        ["Move row", "J/K ↑ ↓ · PgUp/PgDn"],
        ["Open / jump to item (marks read)", "Enter"],
        ["Open in Azure DevOps (marks read)", "Ctrl+Enter"],
        ["Mark selected read", "R"],
      ],
    },
    {
      title: "General",
      items: [
        ["Apply pending work item changes", combo("applyStaged")],
        ["Back from Done / Snoozed list to open list", "Esc"],
        ["Show this help · close dialog", `F1 / ${combo("help")} · Esc`],
      ],
    },
  ];
}
