import type { PrThread, WorkItemPreview } from "@/lib/azdoCommands";
import { newCommentIds } from "./InboxMessages";
import { richTextSources } from "./inboxLinks";
import { isPullRequestItem, workItemIdOfUrl, type InboxEntry } from "./inboxPresentation";

/** Cards shown in one conversation; each is a work item to read. */
export const MAX_REFERENCES = 3;

const URL_PATTERN = /https?:\/\/[^\s<>"')\]]+/gi;

/** `#123` in a pull request comment is a work item, as Azure DevOps links it. */
function idsInMarkdown(text: string, webUrl: string | null): number[] {
  const prose = text.replace(/(`{3,}|~{3,})[\s\S]*?(\1|$)/g, " ").replace(/`[^`\n]*`/g, " ");
  const found: number[] = [];
  for (const match of prose.matchAll(/https?:\/\/[^\s<>"')\]]+|(?<![\w/&#])(?:AB)?#(\d{1,9})\b/gi)) {
    const id = match[1] ? Number(match[1]) : workItemIdOfUrl(match[0], webUrl);
    if (id) found.push(id);
  }
  return found;
}

/** In a work item comment only links and `AB#123` count: a typed `#1` stays plain text there. */
function idsInHtml(html: string, webUrl: string | null): number[] {
  const found: number[] = [];
  for (const source of richTextSources(html)) {
    if (typeof source !== "string") {
      const id = workItemIdOfUrl(source.href, webUrl);
      if (id) found.push(id);
      continue;
    }
    for (const [url] of source.matchAll(URL_PATTERN)) {
      const id = workItemIdOfUrl(url, webUrl);
      if (id) found.push(id);
    }
    for (const match of source.matchAll(/\bAB#(\d{1,9})\b/gi)) found.push(Number(match[1]));
  }
  return found;
}

/**
 * The work items named in the comments that brought the item here, by comment.
 * Each is listed once, under the first of those comments that names it.
 */
export function commentReferences(item: InboxEntry, thread: PrThread | null, workItem: WorkItemPreview | null): Map<number, number[]> {
  const isPr = isPullRequestItem(item);
  const comments = isPr
    ? (thread?.comments ?? []).filter((comment) => !comment.isSystem).map(({ id, isMine, content }) => ({ id, isMine, text: content }))
    // The service lists the newest first.
    : [...(workItem?.comments ?? [])].reverse().map((comment) => ({ id: comment.id, isMine: false, text: comment.renderedText ?? comment.text }));
  // The same comments in every list: a finished item is still read with what it names.
  const fresh = newCommentIds(comments, item, "open");
  const seen = new Set<number>(isPr ? [] : [item.subjectId]);
  const references = new Map<number, number[]>();
  // On GitHub `#123` is an issue or a pull request.
  if (isPr && !item.webUrl?.includes("/_git/")) return references;
  let left = MAX_REFERENCES;
  for (const comment of comments) {
    if (!fresh.has(comment.id) || comment.isMine || !comment.text) continue;
    const ids: number[] = [];
    for (const id of isPr ? idsInMarkdown(comment.text, item.webUrl) : idsInHtml(comment.text, item.webUrl)) {
      if (left === 0 || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
      left -= 1;
    }
    if (ids.length > 0) references.set(comment.id, ids);
  }
  return references;
}
