import { inboxTypeLabel, type InboxEntry } from "./inboxPresentation";

export type InboxFilterColumn = "type" | "author" | "repo";

export const INBOX_FILTER_LABELS: Record<InboxFilterColumn, string> = {
  type: "Type",
  author: "Author",
  repo: "Repo / Project",
};

/** The value each filterable column is matched on; Work Items have no repository, so they use the project. */
export const INBOX_FILTERABLE_COLUMNS: Record<InboxFilterColumn, (item: InboxEntry) => string> = {
  type: (item) => inboxTypeLabel(item),
  author: (item) => item.author ?? "",
  repo: (item) => item.repositoryName || item.projectName,
};
