import { Kbd } from "./InboxPreviewPanels";
import type { InboxLink } from "./inboxPresentation";
import type { InboxReferences } from "./useInboxReferences";

/** The work items a comment names, under it: enough to answer without opening them. */
export function InboxReferenceCards({ commentId, references, links, onOpen }: {
  commentId: number;
  references: InboxReferences;
  /** The related links, whose first nine open with their number. */
  links: InboxLink[];
  onOpen: (link: InboxLink) => void;
}) {
  const ids = references.byComment.get(commentId);
  if (!ids) return null;
  return (
    <ul aria-label="Work items in this comment" className="mt-1.5 space-y-1.5 pl-7">
      {ids.map((id) => {
        const index = links.findIndex((link) => link.kind === "workItem" && link.id === id);
        const link: InboxLink = links[index] ?? { kind: "workItem", id, label: `#${id}`, origin: "comment" };
        const summary = references.byId.get(id);
        return (
          <li key={id}>
            <button
              type="button"
              onClick={() => onOpen(link)}
              title={`Open #${id} in DevDeck`}
              className="block w-full rounded border border-border bg-card px-2.5 py-1.5 text-left text-xs hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 tabular-nums text-link">#{id}</span>
                <span className="min-w-0 flex-1 truncate font-semibold text-foreground">{summary?.title}</span>
                {index >= 0 && index < 9 ? <Kbd>{String(index + 1)}</Kbd> : null}
              </span>
              <span className="block text-muted-foreground">
                {summary
                  ? [summary.workItemType, summary.state, summary.assignedTo ?? "Unassigned"].filter(Boolean).join(" · ")
                  : references.loading ? "Loading…" : "Could not read this work item."}
              </span>
              {summary?.text ? <span className="line-clamp-2 whitespace-pre-line break-words text-foreground">{summary.text}</span> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
