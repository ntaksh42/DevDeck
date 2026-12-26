import { useState } from "react";
import type { InboxLink } from "./inboxPresentation";
import { INBOX_LINK_ORIGINS } from "./inboxLinks";
import { Kbd } from "./InboxPreviewPanels";

/** Links the side column lists without folding them. */
const UNFOLDED = 4;

const KIND_BADGE = { workItem: "WI", pullRequest: "PR", external: "URL" } as const;

function LinkChip({ link, number, onOpen }: { link: InboxLink; number: number; onOpen: (link: InboxLink) => void }) {
  const tooltip = [
    link.kind === "external" ? link.url : link.label,
    link.title,
    link.detail,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      onClick={() => onOpen(link)}
      title={tooltip}
      className="inline-flex min-w-0 max-w-full items-center gap-1 rounded text-link hover:underline focus:outline-none focus:ring-2 focus:ring-ring"
    >
      {number <= 9 ? <Kbd>{String(number)}</Kbd> : null}
      <span className="text-3xs font-semibold text-muted-foreground">{KIND_BADGE[link.kind]}</span>
      <span className="shrink-0">{link.label}</span>
      {link.title ? <span className="min-w-0 truncate text-foreground">{link.title}</span> : null}
      {link.detail ? <span className="shrink-0 text-2xs text-muted-foreground">({link.detail})</span> : null}
      {link.kind === "external" ? <span aria-hidden="true">↗</span> : null}
    </button>
  );
}

/**
 * Every link around the item in one place, folded to counts so the comment
 * comes first. `links` is already ordered by origin; the first nine are opened
 * with `1`-`9` from the list, all of them with Tab and Enter once open.
 */
export function InboxRelatedLinks({
  itemId,
  links,
  stacked,
  onOpen,
}: {
  /** Folding is per item: a different item starts folded again. */
  itemId: number;
  links: InboxLink[];
  /** In the side column, one link per line under a name; else part of a line of facts. */
  stacked: boolean;
  onOpen: (link: InboxLink) => void;
}) {
  const [expandedFor, setExpandedFor] = useState<number | null>(null);
  const groups = INBOX_LINK_ORIGINS
    .map(({ origin, label }) => ({ origin, label, links: links.map((link, index) => ({ link, number: index + 1 })).filter(({ link }) => link.origin === origin) }))
    .filter((group) => group.links.length > 0);
  if (groups.length === 0) return null;
  const count = links.length;
  // A few links beside the conversation cost nothing to show.
  const foldable = !stacked || count > UNFOLDED;
  const expanded = !foldable || expandedFor === itemId;
  return (
    <section aria-label="Related links" data-inbox-links="true" className={`space-y-1 text-xs ${!stacked && expanded ? "basis-full" : ""}`}>
      {foldable ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpandedFor(expanded ? null : itemId)}
          className="rounded text-left text-link hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
        >
          {groups.map((group) => `${group.label} ${group.links.length}`).join(" · ")}
        </button>
      ) : null}
      {expanded ? groups.map((group) => (
        <div key={group.origin} className={stacked ? "flex flex-col items-start gap-0.5" : "flex flex-wrap items-baseline gap-x-3 gap-y-0.5"}>
          <span className={stacked ? "text-2xs text-muted-foreground" : "w-20 shrink-0 text-2xs text-muted-foreground"}>{group.label}</span>
          {group.links.map(({ link, number }) => (
            <LinkChip
              key={link.kind === "external" ? link.url : `${link.kind}-${link.id}`}
              link={link}
              number={number}
              onOpen={onOpen}
            />
          ))}
        </div>
      )) : null}
    </section>
  );
}
