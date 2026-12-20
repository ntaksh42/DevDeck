import type { CREATED_GROUPS } from "./myPullRequestsGrouping";

/** Heading of one My Pull Requests group; as tall as a row so the grid can virtualize it. */
export function CreatedGroupHeader({
  group,
  count,
}: {
  group: (typeof CREATED_GROUPS)[number];
  count: number;
}) {
  return (
    <div
      data-created-group={group.id}
      title={group.reason}
      className={`flex h-[29px] items-center gap-1.5 border-b border-b-border border-l-4 bg-muted/60 px-2 text-xs font-semibold ${group.className}`}
    >
      <span>{group.label}</span>
      <span className="rounded-full bg-muted px-1.5 text-2xs font-medium leading-4 tabular-nums">
        <span className="sr-only">(</span>
        {count}
        <span className="sr-only">)</span>
      </span>
      <span className="min-w-0 truncate font-normal text-muted-foreground">{group.reason}</span>
    </div>
  );
}
