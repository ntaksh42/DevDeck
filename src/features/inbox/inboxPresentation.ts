import type { InboxItem } from "@/lib/azdoCommands";
import type { AgentSubject, OpenAgentPanelDetail } from "@/components/agent/agentSubject";

export type InboxTab = "open" | "snoozed" | "done";
/** What a key asked to open in the conversation, and what had focus then. */
export type InboxPaneRequest = { target: "reply" | "assignee"; from: Element | null };
/** The list's quick filter. */
export type InboxGroup = "all" | "mentions" | "replies" | "assigned" | "waiting";

const KIND_GROUPS: Record<string, InboxGroup> = {
  pr_mention: "mentions",
  pr_group_mention: "mentions",
  wi_mention: "mentions",
  pr_reply: "replies",
  wi_reply: "replies",
  pr_review_request: "assigned",
  wi_assigned: "assigned",
  // A reminder the user set: nobody has answered yet.
  pr_waiting: "waiting",
  wi_waiting: "waiting",
};

/** Failed pipelines, and kinds no longer created (still in the Done list), only show under All. */
export function matchesInboxGroup(item: Pick<InboxItem, "kind">, group: InboxGroup): boolean {
  return group === "all" || KIND_GROUPS[item.kind] === group;
}

/** A row of the Inbox: a comment addressed to the user, a new assignment or a failed run of a watched pipeline. */
export type InboxEntry = InboxItem;

/** How Q opens the Agent panel for an entry: on its pull request (with the thread) or work item. */
export function agentRequestOf(entry: InboxEntry): OpenAgentPanelDetail {
  const base = {
    id: entry.subjectId,
    title: entry.title,
    organizationId: entry.organizationId,
    projectId: entry.projectId,
    webUrl: entry.webUrl,
  };
  if (isPullRequestItem(entry)) {
    return {
      subject: {
        kind: "pull-request",
        ...base,
        repositoryId: entry.repositoryId,
        repositoryName: entry.repositoryName,
        // A mention / reply is about its thread; the material puts it first.
        ...(isThreadItem(entry) && entry.threadId > 0 ? { threadId: entry.threadId } : {}),
      },
    };
  }
  if (isWorkItemItem(entry)) return { subject: { kind: "work-item", ...base } };
  if (isPipelineItem(entry)) {
    return { subject: { kind: "pipeline-run", ...base, id: entry.commentId, title: `${entry.title} ${entry.snippet ?? ""}` } };
  }
  return { subject: null };
}

/** What the Agent panel follows while this entry is selected: its pull request (with the thread) or work item. */
export function inboxAgentSubject(entry: InboxEntry): AgentSubject | null {
  return agentRequestOf(entry).subject ?? null;
}

// Returned is no longer created, but its finished rows stay in the Done list
// for up to 30 days.
const KIND_LABELS: Record<string, string> = {
  pr_mention: "Mention",
  pr_group_mention: "Team",
  pr_reply: "Reply",
  pr_review_request: "Review",
  pr_returned: "Returned",
  pr_waiting: "Waiting",
  wi_mention: "WI mention",
  wi_reply: "WI reply",
  wi_waiting: "Waiting",
  wi_assigned: "Assigned",
  pipeline_failed: "Failed",
};

const KIND_CLASSES: Record<string, string> = {
  pr_mention: "text-amber-800 dark:text-amber-300",
  pr_group_mention: "text-orange-700 dark:text-orange-300",
  pr_reply: "text-sky-700 dark:text-sky-300",
  pr_review_request: "text-blue-700 dark:text-blue-300",
  pr_returned: "text-violet-700 dark:text-violet-300",
  wi_mention: "text-emerald-700 dark:text-emerald-300",
  wi_reply: "text-teal-700 dark:text-teal-300",
  pr_waiting: "text-rose-700 dark:text-rose-300",
  wi_waiting: "text-rose-700 dark:text-rose-300",
  wi_assigned: "text-emerald-700 dark:text-emerald-300",
  pipeline_failed: "text-destructive",
};

const KIND_BADGE_CLASSES: Record<string, string> = {
  pr_mention: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  pr_group_mention: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  pr_reply: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  pr_review_request: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200",
  pr_returned: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
  wi_mention: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  wi_reply: "bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200",
  pr_waiting: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
  wi_waiting: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
  wi_assigned: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  pipeline_failed: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
};

export function inboxKindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

export function inboxKindClass(kind: string): string {
  return KIND_CLASSES[kind] ?? "text-muted-foreground";
}

export function inboxKindBadgeClass(kind: string): string {
  return KIND_BADGE_CLASSES[kind] ?? "bg-muted text-muted-foreground";
}

/** Whether the item belongs to a pull request (so PR commands apply). */
export function isPullRequestItem(item: Pick<InboxItem, "kind">): boolean {
  return item.kind.startsWith("pr_");
}

/** A comment on a pull request thread the user can answer in place. */
export function isThreadItem(item: Pick<InboxItem, "kind">): boolean {
  return ["pr_mention", "pr_group_mention", "pr_reply", "pr_waiting"].includes(item.kind);
}

/** A work item newly assigned to the user, or a pull request that asks for their review. */
export function isAssignmentItem(item: Pick<InboxItem, "kind">): boolean {
  return KIND_GROUPS[item.kind] === "assigned";
}

/** Whether there are comments someone could answer: a review request is about the whole pull request. */
export function hasConversation(item: Pick<InboxItem, "kind">): boolean {
  return isThreadItem(item) || isWorkItemItem(item);
}

export function isWorkItemItem(item: Pick<InboxItem, "kind">): boolean {
  return item.kind.startsWith("wi_");
}

/** A watched pipeline whose newest finished run failed: `subjectId` is the pipeline, `commentId` the run. */
export function isPipelineItem(item: Pick<InboxItem, "kind">): boolean {
  return item.kind === "pipeline_failed";
}

/** The Type column: what the item is about. */
export function inboxTypeLabel(item: Pick<InboxItem, "kind">): string {
  return isPipelineItem(item) ? "Pipeline" : isWorkItemItem(item) ? "WIT" : "PR";
}

/** `!42 api-gateway` / `#3120 Platform` — what the item is about, in one token. */
export function inboxSubjectLabel(item: InboxEntry): string {
  if (isPullRequestItem(item)) return `!${item.subjectId} ${item.repositoryName}`;
  if (isWorkItemItem(item)) return `#${item.subjectId} ${item.projectName}`;
  return item.projectName ? `${item.projectName}` : item.title;
}

/**
 * What a row is about: `!42 PR title` / `#123 work item title`, so the comment
 * next to it needs no guessing. The repository / project moves to the tooltip.
 */
export function inboxRowSubject(item: InboxEntry): string {
  if (!item.title) return inboxSubjectLabel(item);
  if (isPullRequestItem(item)) return `!${item.subjectId} ${item.title}`;
  if (isWorkItemItem(item)) return `#${item.subjectId} ${item.title}`;
  return inboxSubjectLabel(item);
}

/** `refs/heads/feature/x` → `feature/x`. */
export function shortRefName(ref: string): string {
  return ref.replace(/^refs\/heads\//, "");
}

export function matchesInboxFilter(item: InboxItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  // The id as the row shows it: `!42` for a pull request, `#42` for a work item.
  const id = isPipelineItem(item) ? "" : `${isPullRequestItem(item) ? "!" : "#"}${item.subjectId}`;
  return [item.title, item.author, item.snippet, item.repositoryName, item.projectName, id]
    .some((value) => value?.toLowerCase().includes(needle));
}

/** Where a link was found; the preview groups the links by it, in this order. */
export type InboxLinkOrigin = "linked" | "description" | "comment" | "attachment";

type InboxLinkBase = {
  origin: InboxLinkOrigin;
  label: string;
  /** What the link points at (a work item / pull request title), when known. */
  title?: string | null;
  /** Short extra context such as a state, a relation type or a PR status. */
  detail?: string | null;
};

export type InboxLink =
  | (InboxLinkBase & { kind: "workItem"; id: number })
  | (InboxLinkBase & { kind: "pullRequest"; id: number; repositoryId?: string | null })
  | (InboxLinkBase & { kind: "external"; url: string });

/** Full-width punctuation and brackets, which Japanese text puts right after a URL without a space. */
const FULL_WIDTH_PUNCTUATION = "、。，．！？：；…「」『』（）［］｛｝【】〔〕〈〉《》“”‘’";

/** Encodes that punctuation in a known link target, so it is not taken for the end of the URL. */
export function encodeFullWidthPunctuation(url: string): string {
  return url.replace(new RegExp(`[${FULL_WIDTH_PUNCTUATION}]`, "g"), encodeURIComponent);
}

/** Ends a URL at the first `)` that closes nothing inside the URL itself. */
function sliceBalancedParens(raw: string): string {
  let depth = 0;
  for (let index = 0; index < raw.length; index++) {
    const ch = raw[index];
    if (ch === "(") depth++;
    else if (ch === ")") {
      if (depth === 0) return raw.slice(0, index);
      depth--;
    }
  }
  return raw;
}

/** Encodes full-width punctuation inside markdown `](url)` targets while keeping balanced parens. */
function encodeMarkdownTargets(text: string): string {
  const opener = /\]\(https?:\/\//gi;
  let out = "";
  let cursor = 0;
  for (const match of text.matchAll(opener)) {
    const start = match.index! + 2;
    if (start < cursor) continue;
    let depth = 0;
    let end = start;
    while (end < text.length) {
      const ch = text[end];
      if (/\s/.test(ch)) break;
      if (ch === "(") depth++;
      else if (ch === ")") {
        if (depth === 0) break;
        depth--;
      }
      end++;
    }
    out += text.slice(cursor, start) + encodeFullWidthPunctuation(text.slice(start, end));
    cursor = end;
  }
  return out + text.slice(cursor);
}

const LINK_PATTERN = new RegExp(
  `https?://(?:\\[[a-f0-9:.]+\\]|[^\\s<>"'\\]${FULL_WIDTH_PUNCTUATION}])[^\\s<>"'\\]${FULL_WIDTH_PUNCTUATION}]*|\\bAB#\\d+|(?<![\\w/])!\\d+\\b`,
  "gi",
);

function trimUrl(url: string): string {
  return url.replace(/[.,;:!?]+$/, "");
}

export function shortUrlLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    const label = `${parsed.host}${path}`;
    return label.length > 48 ? `${label.slice(0, 47)}…` : label;
  } catch {
    return url;
  }
}

/** The id of the work item `url` shows, when it is in the organization of `webUrl`. */
export function workItemIdOfUrl(url: string, webUrl: string | null): number | null {
  const parseLink = (value: string) => {
    try {
      const { host, pathname } = new URL(value);
      const name = host.toLowerCase();
      // On dev.azure.com the organization is the first part of the path; older links name it in the host.
      const legacy = /^([^.]+)\.visualstudio\.com$/.exec(name);
      const organization = legacy ? `dev.azure.com/${legacy[1]}`
        : name === "dev.azure.com" ? `${name}/${pathname.split("/")[1]?.toLowerCase()}` : name;
      return { organization, pathname };
    } catch {
      return null;
    }
  };
  const target = parseLink(url);
  if (!target?.organization || !webUrl || target.organization !== parseLink(webUrl)?.organization) return null;
  const id = Number(/\/_workitems\/edit\/(\d{1,9})(?![\d])/i.exec(target.pathname)?.[1]);
  return id || null;
}

export type InboxLinkSource = string | { href: string };

/**
 * Links found in texts, in order of appearance and without duplicates:
 * `AB#123` (work item), `!45` (pull request) and http(s) URLs.
 */
export function extractInboxLinks(
  texts: (InboxLinkSource | null | undefined)[],
  origin: InboxLinkOrigin = "comment",
): InboxLink[] {
  const links: InboxLink[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    if (typeof text !== "string") {
      const url = text.href;
      if (!seen.has(url)) links.push({ kind: "external", url, label: shortUrlLabel(url), origin });
      seen.add(url);
      continue;
    }
    const source = encodeMarkdownTargets(text);
    for (const match of source.matchAll(LINK_PATTERN)) {
      const raw = match[0];
      let link: InboxLink;
      if (/^AB#/i.test(raw)) {
        const id = Number(raw.slice(3));
        link = { kind: "workItem", id, label: `AB#${id}`, origin };
      } else if (raw.startsWith("!")) {
        const id = Number(raw.slice(1));
        link = { kind: "pullRequest", id, label: `!${id}`, origin };
      } else {
        const url = trimUrl(sliceBalancedParens(raw));
        link = { kind: "external", url, label: shortUrlLabel(url), origin };
      }
      const key =
        link.kind === "external" ? link.url : `${link.kind}:${link.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push(link);
    }
  }
  return links;
}

const snoozeFormatter = new Intl.DateTimeFormat(undefined, {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** `Mon 9:00`-style label for a snooze deadline. */
export function formatSnoozeUntil(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return snoozeFormatter.format(date);
}
