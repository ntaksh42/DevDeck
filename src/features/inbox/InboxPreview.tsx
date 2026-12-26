import { useEffect, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { usePreviewColumns } from "@/components/usePreviewColumns";
import type { MentionSearch } from "@/features/pull-requests/prMentionSearch";
import { focusInboxReply } from "./inboxListKeyHandler";
import { InboxContextCode, InboxContextDescription, InboxContextSummary } from "./InboxContext";
import { InboxInsightPanel } from "./InboxInsightPanel";
import {
  ACTION_BUTTON,
  Kbd,
  StoredPanel,
  ThreadPanel,
  WorkItemPanel,
  type ReplySeed,
} from "./InboxPreviewPanels";
import {
  inboxRowSubject,
  isPullRequestItem,
  isThreadItem,
  isWorkItemItem,
  shortRefName,
  type InboxEntry,
  type InboxLink,
  type InboxTab,
} from "./inboxPresentation";
import { InboxRelatedLinks } from "./InboxRelatedLinks";
import type { InboxDetail } from "./useInboxDetail";

/**
 * What the open row shows below it: the code and the notes on the left, the
 * conversation with the reply box right after it on the right. In a narrow
 * list they stack as code, conversation, then the rest.
 */
export function InboxPreview({
  item,
  tab,
  zoom,
  detail,
  readOnly,
  previewRef,
  toolbar,
  mentionSearch,
  resolveImageSource,
  onKeyDown,
  onLeave,
  onClose,
  onReply,
  onReplyAndResolve,
  onToggleStatus,
  onComment,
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
  replyRequested,
  onReplyRequestHandled,
}: {
  item: InboxEntry;
  tab: InboxTab;
  zoom: number;
  detail: InboxDetail;
  readOnly: boolean;
  previewRef: RefObject<HTMLDivElement | null>;
  /** The "⋯" menu, at the end of the action row. */
  toolbar: ReactNode;
  mentionSearch: MentionSearch;
  resolveImageSource: (url: string) => Promise<string | null>;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Back to the row, from the reply box. */
  onLeave: () => void;
  onClose: () => void;
  onReply: (content: string) => Promise<void>;
  onReplyAndResolve: (content: string) => Promise<void>;
  /** Resolves the thread (which finishes the item) or reactivates it. */
  onToggleStatus: () => void;
  onComment: (markdown: string) => Promise<void>;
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
  /** M was pressed, maybe before the reply box was there. */
  replyRequested: boolean;
  onReplyRequestHandled: () => void;
}) {
  const columns = usePreviewColumns("inbox");
  const { review, thread, workItem } = detail;
  const editable =
    !readOnly && !detail.isLoading && ((isThreadItem(item) && !!thread) || (isWorkItemItem(item) && !!workItem));
  useEffect(() => {
    if (!replyRequested || !editable) return;
    focusInboxReply(previewRef.current);
    onReplyRequestHandled();
  }, [replyRequested, editable, previewRef, onReplyRequestHandled]);

  const subject = inboxRowSubject(item);
  const currentTitle = isPullRequestItem(item) ? review?.title : workItem?.title;
  const branches = review
    ? `${shortRefName(review.sourceRefName)} → ${shortRefName(review.targetRefName)}`
    : null;
  const contextProps = { item, review, thread, workItem };

  const code = <InboxContextCode item={item} thread={thread} onOpenDiff={onOpenDiff} />;
  const about = (
    <>
      <InboxInsightPanel itemId={item.id} insight={item.insight} onUseDraft={readOnly ? undefined : onUseDraft} onGenerate={onGenerateInsight} />
      {/* The row right above already shows it, unless the list is too narrow for that column. */}
      <h2 className={columns.split ? "sr-only" : "break-words text-sm font-semibold leading-snug"}>{subject}</h2>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {currentTitle && currentTitle !== item.title ? <span>Now titled: {currentTitle}</span> : null}
        <span title={item.projectName}>{item.repositoryName || item.projectName}</span>
        {branches ? <span className="break-all">{branches}</span> : null}
        <InboxContextSummary {...contextProps} />
        {!detail.isLoading ? (
          <>
            <InboxRelatedLinks itemId={item.id} links={detail.links} onOpen={onOpenLink} />
            <InboxContextDescription
              {...contextProps}
              expanded={contextExpanded}
              onToggleExpanded={onToggleContext}
              resolveImageSource={resolveImageSource}
            />
          </>
        ) : null}
      </div>
    </>
  );

  const canChangeThread = isThreadItem(item) && !!thread && !readOnly;
  const actions = (
    <div className="flex flex-wrap items-center gap-1.5 pt-2">
      {tab === "open" ? (
        <>
          <button type="button" className={ACTION_BUTTON} onClick={onDone}>
            Done <Kbd>E</Kbd>
          </button>
          <button
            type="button"
            className={ACTION_BUTTON}
            onClick={(event) => onSnooze(event.currentTarget.getBoundingClientRect())}
          >
            Snooze <Kbd>Z</Kbd>
          </button>
          {canChangeThread && !thread.isResolved ? (
            <button type="button" className={ACTION_BUTTON} disabled={detail.busy} onClick={onToggleStatus}>
              Resolve + Done <Kbd>Shift+E</Kbd>
            </button>
          ) : null}
        </>
      ) : (
        <button type="button" className={ACTION_BUTTON} onClick={onReopen}>
          {tab === "snoozed" ? <>Unsnooze <Kbd>Z</Kbd></> : <>Reopen <Kbd>E</Kbd></>}
        </button>
      )}
      {canChangeThread && thread.isResolved ? (
        <button type="button" className={ACTION_BUTTON} disabled={detail.busy} onClick={onToggleStatus}>
          Reactivate thread
        </button>
      ) : null}
      <span className="ml-auto flex items-center gap-1.5">
        <button type="button" className={ACTION_BUTTON} onClick={onClose} title="Close this row (Esc / ← on the row)">
          Close <Kbd>Esc</Kbd>
        </button>
        {toolbar}
      </span>
    </div>
  );

  const conversation = {
    item,
    tab,
    loading: detail.isLoading,
    busy: detail.busy,
    readOnly,
    mentionSearch,
    resolveImageSource,
    draft,
    onLeave,
    error: detail.error ? <p role="alert" className="pt-1 text-xs text-destructive">{detail.error}</p> : null,
    actions,
  };

  return (
    <div
      ref={previewRef}
      role="region"
      aria-label="Open item"
      data-primary-preview="true"
      data-pane-editable={editable ? "true" : undefined}
      data-pane-arrow-keys="left"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
    >
      <div className="py-3 pl-4 pr-3" style={{ zoom }}>
        <div ref={columns.ref} style={columns.style} className={`${columns.className} ${columns.split ? "" : "gap-3"}`}>
          <div className={`space-y-2.5 empty:hidden ${columns.split ? "pr-3" : ""}`}>
            {code}
            {columns.split ? about : null}
          </div>
          {columns.divider}
          <div className={`flex min-w-0 flex-col ${columns.split ? "pl-3" : ""}`}>
            {isThreadItem(item) ? (
              <ThreadPanel key={item.id} {...conversation} thread={thread} onReply={onReply} onReplyAndResolve={onReplyAndResolve} />
            ) : isWorkItemItem(item) ? (
              <WorkItemPanel key={item.id} {...conversation} workItem={workItem} onComment={onComment} />
            ) : (
              <StoredPanel key={item.id} item={item} tab={tab} error={conversation.error} actions={actions} />
            )}
          </div>
          {columns.split ? null : <div className="space-y-2.5">{about}</div>}
        </div>
      </div>
    </div>
  );
}
