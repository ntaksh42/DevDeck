import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { isEditableTarget, isImeComposing } from "@/lib/utils";
import { History, Users } from "lucide-react";
import type { PrThread, PullRequestReview, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { StepList } from "@/components/StepList";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { fetchWorkItemImageCached } from "@/lib/workItemImageCache";
import { VOTE_BADGE_CLASSES, voteTone } from "../voteVisual";
import { VOTES } from "./PrDiffChrome";

export function useGeneralComments(threads: PrThread[], back: () => void) {
  const [open, setOpen] = useState(false);
  const items = useMemo(() => threads.filter(thread =>
    thread.comments.some(comment => !comment.isSystem)), [threads]);
  const show = useCallback(() => setOpen(true), []);
  const exit = () => { setOpen(false); back(); };
  function shortcut(event: KeyboardEvent, blocked: boolean) {
    if (blocked || event.defaultPrevented || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.key.toLowerCase() !== "o" || isEditableTarget(event.target) || isImeComposing(event)) return false;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      if (open) exit();
      else show();
    }
    return true;
  }
  return { open, show, items, shortcut, exit, close: () => setOpen(false) };
}

function voteEvent(content: string) {
  const match = content.match(/^(.*?)\s+voted\s+(-?\d+)\s*$/i);
  const vote = match && VOTES.find(option => option.vote === Number(match[2]));
  if (match && vote) return match[1] + " · " + vote.label;
  return /\b(voted|approved|rejected|reset (?:their |his |her )?vote|waiting for (?:the )?author)\b|承認しました|投票しました|却下しました/i.test(content) ? content : null;
}

function ReviewPeople({ review }: { review: PullRequestReview }) {
  const events = review.threads.flatMap(thread => thread.comments.flatMap(comment => {
    const label = comment.isSystem && voteEvent(comment.content ?? "");
    return label ? [{ label, date: comment.publishedDate, key: thread.id + "-" + comment.id }] : [];
  })).sort((a,b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return (
    <aside className="min-w-0 space-y-4 text-xs">
      <section className="rounded-lg border border-border p-3">
        <h3 className="flex items-center gap-2 font-semibold"><Users size={15}/>Reviewers · {review.reviewers.length}</h3>
        {review.reviewers.map(person => (
          <div key={person.id} className="mt-3 flex items-center justify-between gap-2">
            <span className="min-w-0 break-words">{person.displayName}{person.isRequired && <small className="block text-muted-foreground">Required</small>}</span>
            <span className={`rounded border px-1.5 py-0.5 ${VOTE_BADGE_CLASSES[voteTone(person.vote)]}`}>{person.voteLabel}</span>
          </div>
        ))}
      </section>
      <section className="rounded-lg border border-border p-3">
        <h3 className="flex items-center gap-2 font-semibold"><History size={15}/>Vote history</h3>
        {events.map(event => <div key={event.key} className="mt-3 break-words border-l-2 border-border pl-2">
          {event.label}
          {event.date && <time className="block text-muted-foreground" dateTime={event.date}>{new Date(event.date).toLocaleString()}</time>}
        </div>)}
        {!events.length && <p className="mt-2 text-muted-foreground">No recorded votes.</p>}
      </section>
    </aside>
  );
}

/** Covers the diff, which stays laid out but hidden behind it: closing this leads back to the same place, comment drafts included. */
export function GeneralComments({ pr, review, items, render, pending, failed }: {
  pr: ReviewPullRequestSummary;
  review?: PullRequestReview;
  items: PrThread[];
  render: (thread: PrThread, onReturnFocus?: () => void) => ReactNode;
  pending: boolean;
  failed: boolean;
}) {
  const names = useMentionIdentityNames(pr.organizationId, [review?.description]);
  const resolveImage = useCallback((url: string) => fetchWorkItemImageCached({ organizationId: pr.organizationId, url }), [pr.organizationId]);
  const sectionRef = useRef<HTMLElement | null>(null);
  const focus = useCallback((node: HTMLElement | null) => { sectionRef.current = node; node?.focus(); }, []);
  const backHere = useCallback(() => void window.setTimeout(() => sectionRef.current?.focus(), 0), []);
  return (
    <section aria-label="Overview" tabIndex={0} ref={focus}
      className="absolute inset-0 [container-type:inline-size] overflow-auto rounded-lg border border-border bg-card shadow-pane outline-none focus-visible:ring-1 focus-visible:ring-ring">
      <h2 className="border-b border-border px-4 py-2 text-sm font-semibold">Overview</h2>
      {review ? <div className="grid items-start gap-4 p-4 [@container(min-width:44rem)]:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          <div className="mb-4 border-b border-border pb-4">
            <h3 className="mb-2 text-sm font-semibold">Description</h3>
            {review.description ? <MarkdownView text={review.description} className="text-xs text-foreground" resolveImageSource={resolveImage}
              baseUrl={pr.webUrl} mentionDisplayNames={names}/> : <p className="text-xs text-muted-foreground">No description.</p>}
          </div>
          {[false, true].map(file => {
            const group = items.filter(thread => !!thread.filePath === file);
            return <section key={String(file)} className="mb-4 space-y-2">
              <h3 className="text-sm font-semibold">{file ? "File comments" : "PR comments"} · {group.length}</h3>
              {!group.length && <p className="text-xs text-muted-foreground">No comments.</p>}
              <StepList items={group} noun="comments" render={thread => <div key={thread.id} className="rounded-lg border border-border">
                {thread.filePath && <div className="break-all border-b border-border bg-muted px-3 py-1 font-mono text-xs">
                  {thread.filePath}{(thread.rightLine ?? thread.leftLine) != null && ":" + (thread.rightLine ?? thread.leftLine)}
                </div>}
                {render(thread, backHere)}
              </div>}/>
            </section>;
          })}
        </div>
        <ReviewPeople review={review}/>
      </div> : <p role="status" className="p-3 text-sm text-muted-foreground">{pending ? "Loading…" : failed ? "Could not load overview." : "No review data."}</p>}
    </section>
  );
}
