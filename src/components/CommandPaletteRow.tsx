import type { ReactNode } from "react";
import { workItemTypeColor } from "@/lib/workItemColors";
import type { CommandPaletteItem } from "./CommandPalette";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `text` with every searched word marked. */
function Marked({ text, terms }: { text: string; terms: string[] }): ReactNode {
  if (terms.length === 0) return text;
  // The capture group keeps the matches, at the odd places.
  return text
    .split(new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi"))
    .map((part, index) => index % 2 === 1
      ? <mark key={index} className="rounded-xs bg-warning/35 text-foreground">{part}</mark>
      : part);
}

/** One work item or pull request, in columns that line up from row to row. */
export function PaletteItemColumns({ item, detail, terms }: {
  item: CommandPaletteItem;
  detail?: string;
  terms: string[];
}) {
  const isWorkItem = item.kind === "workItems";
  return (
    <span className="grid min-w-0 flex-1 grid-cols-[0.75rem_3.5rem_minmax(0,1fr)_5rem] items-center gap-2 md:grid-cols-[0.75rem_3.5rem_minmax(0,1fr)_11rem_5rem]">
      <span
        aria-hidden="true"
        title={isWorkItem ? item.workItemType || "Work item" : "Pull request"}
        className={isWorkItem ? "h-2.5 w-2.5 rounded-[2px]" : "h-2.5 w-2.5 rounded-full border-2 border-primary"}
        style={isWorkItem ? { backgroundColor: workItemTypeColor(item.workItemType) } : undefined}
      />
      <span className="truncate font-mono text-xs text-link">{item.number}</span>
      <span className="truncate" title={item.title}><Marked text={item.title} terms={terms} /></span>
      <span className="hidden truncate text-xs text-muted-foreground md:block" title={detail}>
        <Marked text={detail ?? ""} terms={terms} />
      </span>
      <span className="truncate text-xs text-muted-foreground">{item.state}</span>
    </span>
  );
}

const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded bg-muted px-1 font-mono">{children}</kbd>
);

/** What the search understands, opened with `?` on an empty box or from the footer. */
export function PaletteSearchTips() {
  const tips: [ReactNode, string][] = [
    [<Key key="k">login sato</Key>, "Every word, in the title, assignee, author, repository, tag or branch of synced items"],
    [<Key key="k">123</Key>, "The work item or pull request with this ID, closed ones included"],
    [<><Key>wi:</Key> <Key>pr:</Key></>, "Only work items, or only pull requests with Approve and Reject"],
    [<Key key="k">inbox:</Key>, "Mark Inbox items done, or snooze them"],
    [<Key key="k">unsent:</Key>, "Resume a review with unsent comments"],
    [<Key key="k">wiki:</Key>, "Wiki pages"],
    [<Key key="k">&gt;</Key>, "Commands for this screen and app only"],
    ["Azure DevOps link", "Paste it to open the item"],
  ];
  return (
    <dl id="command-palette-tips" className="grid max-h-[45vh] min-h-0 shrink grid-cols-[9rem_minmax(0,1fr)] gap-x-3 gap-y-1 overflow-y-auto border-t border-border px-3 py-2 text-xs">
      {tips.map(([key, text]) => (
        <div key={text} className="contents">
          <dt>{key}</dt>
          <dd className="text-muted-foreground">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PaletteFooter({ tipsOpen, onToggleTips }: { tipsOpen: boolean; onToggleTips: () => void }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">
      <span><Key>Enter</Key> Open</span>
      <span><Key>Ctrl+Enter</Key> Browser</span>
      <span><Key>&gt;</Key> Commands</span>
      <button
        type="button"
        aria-label="Search tips"
        aria-keyshortcuts="?"
        aria-expanded={tipsOpen}
        aria-controls="command-palette-tips"
        onKeyDown={(event) => { if (event.key === "Enter") event.stopPropagation(); }}
        onClick={onToggleTips}
        className="rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Key>?</Key> Search tips
      </button>
    </div>
  );
}
