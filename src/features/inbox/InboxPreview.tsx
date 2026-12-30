import { useCallback, useEffect, useState, type KeyboardEvent, type RefObject } from "react";
import type { MentionSearch } from "@/features/pull-requests/prMentionSearch";
import { useScrollToStart } from "@/lib/useScrollToStart";
import { useElementWidth } from "@/lib/useElementWidth";
import { focusInboxReply } from "./inboxListKeyHandler";
import { InboxAssignee, type AssigneePickerState } from "./InboxAssignee";
import { InboxContextCode, InboxContextFacts, InboxDescription } from "./InboxContext";
import { InboxPipelinePanel } from "./InboxPipelinePanel";
import { InboxInsightPanel } from "./InboxInsightPanel";
import {
  InboxPrChangedFiles,
  InboxPrCommits,
  InboxPrOpenThreads,
  InboxPrOverview,
  InboxPrReviewers,
} from "./InboxPrDetails";
import {
  InboxWorkItemExtraFields,
  InboxWorkItemPullRequests,
  InboxWorkItemRelations,
} from "./InboxWorkItemDetails";
import {
  ACTION_BUTTON,
  Kbd,
  ReviewRequestPanel,
  StoredPanel,
  ThreadPanel,
  WorkItemPanel,
  type ReplySeed,
} from "./InboxPreviewPanels";
import {
  isPipelineItem,
  isPullRequestItem,
  isThreadItem,
  isWorkItemItem,
  type InboxEntry,
  type InboxLink,
  type InboxPaneRequest,
  type InboxTab,
} from "./inboxPresentation";
import { InboxReferenceCards } from "./InboxReferenceCards";
import { InboxRelatedLinks } from "./InboxRelatedLinks";
import type { InboxDetail } from "./useInboxDetail";

/** Preview width that leaves the conversation a readable line beside the column of facts. */
const SIDE_COLUMN_FROM = 620;

/**
 * The selected item, read top to bottom in one card: the code it is about, the
 * comments, Claude's notes, the reply box. What it belongs to sits beside it,
 * or in one line above it when the pane is narrow.
 */
export function InboxPreview({
  item,
  tab,
  zoom,
  detail,
  readOnly,
  previewRef,
  mentionSearch,
  resolveImageSource,
  onKeyDown,
  onLeave,
  onReply,
  onReplyOnly,
  onReplyAndResolve,
  onToggleStatus,
  onComment,
  onCommentOnly,
  onDone,
  onReopen,
  onSnooze,
  onOpenDiff,
  onOpenLink,
  contextExpanded,
  onToggleContext,
  draft,
  onUseDraft,
  onGenerateInsight,
  paneRequest,
  onPaneRequestHandled,
}: {
  item: InboxEntry | null;
  tab: InboxTab;
  zoom: number;
  detail: InboxDetail;
  readOnly: boolean;
  previewRef: RefObject<HTMLDivElement | null>;
  mentionSearch: MentionSearch;
  resolveImageSource: (url: string) => Promise<string | null>;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Back to the list, from the reply box. */
  onLeave: () => void;
  onReply: (content: string) => Promise<void>;
  onReplyOnly: (content: string) => Promise<void>;
  onReplyAndResolve: (content: string) => Promise<void>;
  /** Resolves the thread (which finishes the item) or reactivates it. */
  onToggleStatus: () => void;
  onComment: (markdown: string) => Promise<void>;
  onCommentOnly: (markdown: string) => Promise<void>;
  onDone: () => void;
  onReopen: () => void;
  onSnooze: (anchor: DOMRect) => void;
  onOpenDiff: () => void;
  onOpenLink: (link: InboxLink) => void;
  contextExpanded: boolean;
  onToggleContext: () => void;
  /** Claude's reply draft, once the user asked to use it. */
  draft?: ReplySeed;
  onUseDraft: (text: string) => void;
  /** Writes Claude's notes for this item now; unset when it cannot be asked. */
  onGenerateInsight?: () => void;
  /** M or A was pressed, maybe before the reply box or the assignee was there. */
  paneRequest: InboxPaneRequest | null;
  onPaneRequestHandled: () => void;
}) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const attachScroller = useCallback((element: HTMLDivElement | null) => {
    previewRef.current = element;
    setScroller(element);
  }, [previewRef]);
  const [assigneePicker, setAssigneePicker] = useState<AssigneePickerState | null>(null);
  const itemId = item?.id;
  useScrollToStart(previewRef, String(itemId));
  useEffect(() => setAssigneePicker(null), [itemId]);
  const wide = useElementWidth(scroller) >= SIDE_COLUMN_FROM * zoom;
  const { review, thread, workItem, run } = detail;
  const editable =
    !!item && !readOnly && !detail.isLoading && ((isThreadItem(item) && !!thread) || (isWorkItemItem(item) && !!workItem));
  useEffect(() => {
    if (paneRequest?.target !== "reply" || !editable) return;
    // The panel may just have been brought to the front, which moves focus too.
    const timer = window.setTimeout(() => {
      focusInboxReply(previewRef.current);
      onPaneRequestHandled();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [paneRequest, editable, previewRef, onPaneRequestHandled]);

  if (!item) {
    return <div className="flex h-full items-center justify-center bg-card text-sm text-muted-foreground">Select an item to read its conversation.</div>;
  }

  const currentTitle = isPullRequestItem(item) ? review?.title : workItem?.title;
  const canChangeThread = isThreadItem(item) && !!thread && !readOnly;
  const contextProps = { item, review, thread, workItem, run };
  const assignee = workItem && !readOnly ? (
    <InboxAssignee
      key={item.id}
      itemId={item.id}
      workItem={workItem}
      picker={assigneePicker?.itemId === item.id ? assigneePicker : null}
      onPickerChange={setAssigneePicker}
      detail={detail}
      stacked={wide}
      request={paneRequest}
      onRequestHandled={onPaneRequestHandled}
      onLeave={onLeave}
    />
  ) : undefined;
  const about = (
    <>
      <InboxContextFacts {...contextProps} assignee={assignee} stacked={wide} />
      {wide && review ? <InboxPrReviewers review={review} /> : null}
      {!detail.isLoading ? (
        <InboxRelatedLinks itemId={item.id} links={detail.links} stacked={wide} onOpen={onOpenLink} />
      ) : null}
    </>
  );
  const conversation = {
    item,
    tab,
    wide,
    loading: detail.isLoading,
    busy: detail.busy,
    readOnly,
    mentionSearch,
    resolveImageSource,
    referencesOf: (commentId: number) => (
      <InboxReferenceCards commentId={commentId} references={detail.references} links={detail.links} onOpen={onOpenLink} />
    ),
    draft,
    onLeave,
    error: detail.error ? <p role="alert" className="pb-1 text-xs text-destructive">{detail.error}</p> : null,
    notes: (
      <InboxInsightPanel itemId={item.id} insight={item.insight} onUseDraft={readOnly ? undefined : onUseDraft} onGenerate={onGenerateInsight} />
    ),
  };

  return (
    <div onKeyDown={onKeyDown} className="flex h-full min-h-0 flex-col bg-card">
      {/* As tall as the list's column header, so one line runs across both panes. */}
      <div className="flex min-h-8 shrink-0 items-center gap-2 border-b border-border px-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" title={currentTitle || item.title}>
          {isPipelineItem(item) ? (
            <>{item.title} <span className="font-normal tabular-nums text-muted-foreground">{item.snippet}</span></>
          ) : (
            <>
              <span className="font-normal tabular-nums text-muted-foreground">{isWorkItemItem(item) ? "#" : "!"}{item.subjectId}</span>{" "}
              {currentTitle || item.title}
            </>
          )}
        </h2>
        <div className="flex shrink-0 items-center gap-1">
          {isPullRequestItem(item) ? (
            <button type="button" className={ACTION_BUTTON} onClick={onOpenDiff} title="Open diff (Shift+Enter)" aria-label="Open diff">
              {wide ? <>Open diff <Kbd>Shift+Enter</Kbd></> : "Diff"}
            </button>
          ) : null}
          {tab === "open" ? (
            <>
              <button type="button" className={ACTION_BUTTON} onClick={onDone} title="Done (E)">
                Done {wide ? <Kbd>E</Kbd> : null}
              </button>
              <button
                type="button"
                className={ACTION_BUTTON}
                onClick={(event) => onSnooze(event.currentTarget.getBoundingClientRect())}
                title="Snooze (Z)"
              >
                Snooze {wide ? <Kbd>Z</Kbd> : null}
              </button>
              {canChangeThread && !thread.isResolved ? (
                <button type="button" className={ACTION_BUTTON} disabled={detail.busy} onClick={onToggleStatus} title="Resolve + Done (Shift+E)" aria-label="Resolve + Done">
                  {wide ? <>Resolve + Done <Kbd>Shift+E</Kbd></> : "Resolve"}
                </button>
              ) : null}
            </>
          ) : (
            <button type="button" className={ACTION_BUTTON} onClick={onReopen} title={tab === "snoozed" ? "Unsnooze (Z)" : "Reopen (E)"}>
              {tab === "snoozed" ? <>Unsnooze {wide ? <Kbd>Z</Kbd> : null}</> : <>Reopen {wide ? <Kbd>E</Kbd> : null}</>}
            </button>
          )}
          {canChangeThread && thread.isResolved ? (
            <button type="button" className={ACTION_BUTTON} disabled={detail.busy} onClick={onToggleStatus}>
              Reactivate thread
            </button>
          ) : null}
        </div>
      </div>
      <div
        ref={attachScroller}
        role="region"
        aria-label="Selected item"
        data-primary-preview="true"
        data-pane-editable={editable ? "true" : undefined}
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-y-auto outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
      >
        <div style={{ zoom }} className={wide ? "grid grid-cols-[minmax(0,1fr)_12.5rem] gap-4 p-3" : "flex flex-col gap-2 p-3"}>
          {wide ? null : <div className="relative flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-muted-foreground">{about}</div>}
          <div className="flex min-w-0 flex-col gap-2">
            {review ? <InboxPrOverview item={item} review={review} /> : null}
            <InboxDescription {...contextProps} expanded={contextExpanded} onToggle={onToggleContext} resolveImageSource={resolveImageSource} />
            {workItem ? (
              <InboxWorkItemExtraFields workItem={workItem} expanded={contextExpanded} resolveImageSource={resolveImageSource} />
            ) : null}
            {workItem ? <InboxWorkItemPullRequests item={item} workItem={workItem} /> : null}
            <div className="divide-y divide-border rounded border border-border">
              <InboxContextCode item={item} thread={thread} />
              {isThreadItem(item) ? (
                <ThreadPanel key={item.id} {...conversation} thread={thread} onReply={onReply} onReplyOnly={onReplyOnly} onReplyAndResolve={onReplyAndResolve} />
              ) : isWorkItemItem(item) ? (
                <WorkItemPanel key={item.id} {...conversation} workItem={workItem} onComment={onComment} onCommentOnly={onCommentOnly} />
              ) : isPipelineItem(item) ? (
                <InboxPipelinePanel key={`${item.id}:${item.commentId}`} item={item} run={run} loading={detail.isLoading} error={conversation.error} onOpen={onOpenDiff} />
              ) : item.kind === "pr_review_request" ? (
                <ReviewRequestPanel error={conversation.error} loading={detail.isLoading} review={review} />
              ) : (
                <StoredPanel key={item.id} item={item} tab={tab} error={conversation.error} notes={conversation.notes} />
              )}
            </div>
            {review ? <InboxPrOpenThreads item={item} review={review} currentThread={thread} /> : null}
            {review ? <InboxPrChangedFiles item={item} /> : null}
            {review ? <InboxPrCommits item={item} /> : null}
            {workItem ? <InboxWorkItemRelations item={item} workItem={workItem} /> : null}
          </div>
          {wide ? <aside aria-label="Details" className="space-y-2.5">{about}</aside> : null}
        </div>
      </div>
    </div>
  );
}
