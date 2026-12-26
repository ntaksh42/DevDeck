import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getWorkItemSummaries, type PrThread, type WorkItemPreview, type WorkItemSummary } from "@/lib/azdoCommands";
import { whenSettled } from "@/lib/settledFetch";
import { richFieldHtml } from "@/features/work-items/workItemHtml";
import { workItemQueryKeys } from "@/features/work-items/queryKeys";
import { richText } from "./inboxLinks";
import { commentReferences } from "./inboxReferences";
import type { InboxEntry } from "./inboxPresentation";

const DESCRIPTION = "System.Description";
const REPRO_STEPS = "Microsoft.VSTS.TCM.ReproSteps";

/** A work item named in a comment, with the start of what it says. */
export type InboxReference = WorkItemSummary & { text: string };

export type InboxReferences = {
  /** Ids by the comment that names them. */
  byComment: Map<number, number[]>;
  byId: Map<number, InboxReference>;
  loading: boolean;
};

/** The work items the new comments name, read together in one request. */
export function useInboxReferences(item: InboxEntry | null, thread: PrThread | null, workItem: WorkItemPreview | null): InboxReferences {
  const byComment = useMemo(
    () => (item ? commentReferences(item, thread, workItem) : new Map<number, number[]>()),
    [item, thread, workItem],
  );
  const ids = [...byComment.values()].flat();
  const { data, isLoading } = useQuery({
    queryKey: workItemQueryKeys.inboxReferences(item?.organizationId, ids),
    queryFn: async (context) => {
      await whenSettled({ list: "inbox", id: item?.id }, context);
      return getWorkItemSummaries({ organizationId: item?.organizationId, ids, extraFields: [DESCRIPTION, REPRO_STEPS] });
    },
    enabled: ids.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  const byId = useMemo(() => new Map(data?.map((summary) => {
    const field = (name: string) => richText(richFieldHtml(summary.extraFields.find((extra) => extra.referenceName === name)?.value));
    return [summary.id, { ...summary, text: field(DESCRIPTION) || field(REPRO_STEPS) }];
  })), [data]);
  return { byComment, byId, loading: isLoading };
}
