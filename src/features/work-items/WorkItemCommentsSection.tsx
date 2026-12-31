import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog, useConfirm } from "@/components/ConfirmDialog";
import type { MentionCandidate, Organization, WorkItemPreview } from "@/lib/azdoCommands";
import { focusPrimaryPreview } from "@/lib/utils";
import { commentRichHtml } from "@/lib/workItemHtml";
import { PreviewSection } from "./PreviewSection";
import { CollapsibleComment } from "./CollapsibleComment";
import { VISIBLE_COMMENT_LIMIT } from "./workItemPreviewHelpers";

// The work item's Azure DevOps comments. Rendered inline under the description,
// or in the preview's side column when the panel is wide enough.

export type WorkItemCommentsProps = {
  preview: WorkItemPreview;
  deleteCommentError: string | null;
  editCommentError: string | null;
  deletingCommentId: number | null;
  editingCommentId: number | null;
  editPending: boolean;
  deletePending: boolean;
  mentionDisplayNames: ReadonlyMap<string, string>;
  recentMentionOptions: MentionCandidate[];
  mentionPriorityNames: string[];
  selfOrg: Organization | undefined;
  onMentionApplied: (candidate: MentionCandidate) => void;
  onDeleteComment: (commentId: number) => void;
  onEditComment: (commentId: number, markdown: string) => void;
  onToggleCommentReaction?: (commentId: number, reactionType: string, engaged: boolean) => void;
  reactionPendingCommentId?: number | null;
  resolveImageSource: (url: string) => Promise<string | null>;
  onImageOpen: (src: string) => void;
};

export function WorkItemCommentsSection({
  preview,
  deleteCommentError,
  editCommentError,
  deletingCommentId,
  editingCommentId,
  editPending,
  deletePending,
  mentionDisplayNames,
  recentMentionOptions,
  mentionPriorityNames,
  selfOrg,
  onMentionApplied,
  onDeleteComment,
  onEditComment,
  onToggleCommentReaction,
  reactionPendingCommentId,
  resolveImageSource,
  onImageOpen,
  className = "",
}: WorkItemCommentsProps & { className?: string }) {
  const [showAllComments, setShowAllComments] = useState(false);
  const { confirm, dialogProps } = useConfirm();

  useEffect(() => {
    setShowAllComments(false);
  }, [preview.id]);

  const visibleComments = showAllComments
    ? preview.comments
    : preview.comments.slice(0, VISIBLE_COMMENT_LIMIT);
  const hiddenCommentCount = preview.comments.length - visibleComments.length;

  return preview.comments.length > 0 ? (
    <PreviewSection
      className={className}
      collapseId="comments"
      title={`Comments (${preview.comments.length})`}
    >
      {deleteCommentError ? (
        <p className="mb-1 text-2xs leading-4 text-destructive">
          {deleteCommentError}
        </p>
      ) : null}
      {editCommentError ? (
        <p className="mb-1 text-2xs leading-4 text-destructive">
          {editCommentError}
        </p>
      ) : null}
      <div className="space-y-1.5 pt-1">
        {visibleComments.map((comment) => {
          const deleting = deletingCommentId === comment.id;
          const editing = editingCommentId === comment.id;
          return (
            <CollapsibleComment
              baseUrl={preview.webUrl}
              commentHtml={commentRichHtml(
                comment.renderedText,
                comment.text,
                mentionDisplayNames,
              )}
              commentText={comment.text}
              commentFormat={comment.format}
              commentRenderedText={comment.renderedText}
              mentionDisplayNames={mentionDisplayNames}
              createdBy={comment.createdBy}
              createdDate={comment.createdDate}
              deleting={deleting}
              deletePending={deletePending}
              editing={editing}
              editPending={editPending}
              editFailed={editCommentError !== null}
              id={comment.id}
              key={comment.id}
              mentionScope={{
                organizationId: preview.organizationId,
                projectId: preview.projectId,
                id: preview.id,
              }}
              recentMentionOptions={recentMentionOptions}
              mentionPriorityNames={mentionPriorityNames}
              selfOrg={selfOrg}
              onMentionApplied={onMentionApplied}
              onDelete={(commentId) =>
                confirm({
                  title: "Delete comment",
                  message: "Delete this comment?",
                  confirmLabel: "Delete",
                  destructive: true,
                  onConfirm: () => {
                    onDeleteComment(commentId);
                    // The button that opened this goes away with its comment.
                    window.setTimeout(focusPrimaryPreview, 0);
                  },
                })
              }
              onEdit={onEditComment}
              onImageOpen={onImageOpen}
              reactions={comment.reactions ?? []}
              onToggleReaction={onToggleCommentReaction}
              reactionPending={reactionPendingCommentId === comment.id}
              resolveImageSource={resolveImageSource}
            />
          );
        })}
        {hiddenCommentCount > 0 ? (
          <button
            type="button"
            onClick={() => setShowAllComments(true)}
            className="w-full rounded border border-dashed border-border px-2 py-1 text-2xs text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            Show {hiddenCommentCount} older comment{hiddenCommentCount === 1 ? "" : "s"}
          </button>
        ) : null}
      </div>
      {/* A portal, with its keys contained, so the pane and grid behind do not react. */}
      {dialogProps
        ? createPortal(
            <div onKeyDown={(event) => event.stopPropagation()}>
              <ConfirmDialog {...dialogProps} />
            </div>,
            document.body,
          )
        : null}
    </PreviewSection>
  ) : preview.commentsUnavailable ? (
    <PreviewSection
      className={className}
      collapseId="comments"
      title="Comments"
    >
      <p className="text-2xs leading-4 text-destructive">
        Comments could not be loaded. Try refreshing.
      </p>
    </PreviewSection>
  ) : null;
}
