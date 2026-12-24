import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CommentField } from "@/components/CommentField";
import {
  addWorkItemComment,
  commandErrorMessage,
  recordMentionInteraction,
  type MentionCandidate,
  type Organization,
  type WorkItemSummary,
} from "@/lib/azdoCommands";
import {
  usePersistedTextareaHeight,
  WORK_ITEM_COMMENT_HEIGHT_STORAGE_KEY,
} from "@/lib/usePersistedTextareaHeight";
import { workItemQueryKeys } from "./queryKeys";
import { workItemSummaryKey } from "./workItemsGridHelpers";
import {
  isMentionResolvableId,
  markdownWithHardLineBreaks,
  mentionTokenPattern,
  renderAzureMentionMarkdown,
} from "./workItemMentions";
import { useWorkItemMentionPicker } from "./useWorkItemMentionPicker";
import { MentionPickerDropdown } from "./MentionPickerDropdown";
import { isImeComposing, revealExpandedComment } from "@/lib/utils";
import { useLatestRef } from "@/lib/useLatestRef";

type CommentSubmission = {
  input: Parameters<typeof addWorkItemComment>[0];
  mentions: Parameters<typeof recordMentionInteraction>[0][];
  scopeKey: string;
  draftRevision: number;
};

// Owns the comment draft and drives the shared mention picker so typing
// re-renders only this subtree, not the whole preview panel with its comment
// iframes.
export function CommentComposer({
  focusCommentRequest,
  hasStagedChanges,
  mentionPriorityNames,
  onApplyStaged,
  onEscapeToPanel,
  onMentionApplied,
  recentMentionOptions,
  selectedItem,
  selfOrg,
}: {
  focusCommentRequest?: number;
  hasStagedChanges: boolean;
  mentionPriorityNames: string[];
  onApplyStaged: () => void;
  onEscapeToPanel: () => void;
  onMentionApplied: (candidate: MentionCandidate) => void;
  recentMentionOptions: MentionCandidate[];
  selectedItem: WorkItemSummary | null;
  selfOrg: Organization | undefined;
}) {
  const queryClient = useQueryClient();
  const [commentText, setCommentText] = useState("");
  const draftRevision = useRef(0);
  const scopeKey = selectedItem ? workItemSummaryKey(selectedItem) : null;
  const currentScopeKey = useLatestRef(scopeKey);
  // Folded to one line while empty and unfocused; the textarea stays mounted
  // so `m` / Ctrl+M and the focus-comment event still find and focus it.
  const [focused, setFocused] = useState(false);
  const active = focused || commentText.trim() !== "";
  const textareaRef = usePersistedTextareaHeight(
    WORK_ITEM_COMMENT_HEIGHT_STORAGE_KEY,
  );
  const handledFocusCommentRequest = useRef(0);

  function updateCommentText(value: string) {
    draftRevision.current += 1;
    setCommentText(value);
  }

  const mentionPicker = useWorkItemMentionPicker({
    value: commentText,
    setValue: updateCommentText,
    textareaRef,
    scope: selectedItem,
    recentMentionOptions,
    mentionPriorityNames,
    selfOrg,
    onMentionApplied,
  });

  const commentMutation = useMutation({
    mutationFn: ({ input }: CommentSubmission) => addWorkItemComment(input),
    onSuccess: (_data, submission) => {
      for (const mention of submission.mentions) {
        void recordMentionInteraction(mention);
      }
      if (currentScopeKey.current === submission.scopeKey && draftRevision.current === submission.draftRevision) {
        setCommentText("");
        mentionPicker.resetMentions();
      }
      void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.previewRoot() });
      // A new comment is a new revision, so the History section must refetch too.
      void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.updatesRoot() });
    },
  });

  // Switching work items clears the unsent draft and the last post's status.
  useEffect(() => {
    updateCommentText("");
    mentionPicker.resetMentions();
    if (!commentMutation.isIdle) commentMutation.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);

  useEffect(() => {
    if (
      !focusCommentRequest ||
      handledFocusCommentRequest.current === focusCommentRequest
    ) {
      return;
    }
    handledFocusCommentRequest.current = focusCommentRequest;
    if (!selectedItem) return;
    textareaRef.current?.focus();
  }, [focusCommentRequest, selectedItem]);

  useEffect(() => {
    function focusComment() {
      if (!selectedItem) return;
      textareaRef.current?.focus();
    }
    function submitCurrentComment() {
      if (!textareaRef.current?.readOnly) postComment();
    }
    window.addEventListener("azdodeck:work-items:focus-comment", focusComment);
    window.addEventListener("azdodeck:work-items:post-comment", submitCurrentComment);
    return () => {
      window.removeEventListener("azdodeck:work-items:focus-comment", focusComment);
      window.removeEventListener("azdodeck:work-items:post-comment", submitCurrentComment);
    };
  });

  function postComment(): boolean {
    if (!selectedItem || !scopeKey || !commentText.trim() || commentMutation.isPending) return false;
    const mentions = mentionPicker.selectedMentions
      .filter(
        (m) =>
          m.uniqueName &&
          isMentionResolvableId(m.id) &&
          mentionTokenPattern(m.displayName).test(commentText),
      )
      .map((m) => ({
        userId: m.id,
        displayName: m.displayName,
        uniqueName: m.uniqueName!,
        organizationId: selectedItem.organizationId,
      }));
    commentMutation.mutate({
      input: {
        organizationId: selectedItem.organizationId,
        projectId: selectedItem.projectId,
        workItemId: selectedItem.id,
        markdown: markdownWithHardLineBreaks(
          renderAzureMentionMarkdown(commentText, mentionPicker.selectedMentions),
        ),
      },
      mentions,
      scopeKey,
      draftRevision: draftRevision.current,
    });
    return true;
  }

  function handleCommentKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (isImeComposing(event)) return;
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      const posted = postComment();
      // One keystroke finishes the "comment + property change" flow, like
      // Azure DevOps' save-with-comment.
      if (hasStagedChanges) onApplyStaged();
      // Submitting ends the editing session: hand focus back to the panel so
      // its single-key shortcuts and row navigation resume immediately.
      if (posted || hasStagedChanges) onEscapeToPanel();
      return;
    }

    // The mention picker consumes its own navigation/close keys; anything it
    // does not handle (a second Escape included) falls through to the panel.
    if (mentionPicker.handleKeyDown(event)) return;

    if (event.key === "Escape") {
      event.preventDefault();
      onEscapeToPanel();
    }
  }

  return (
    <div
      className={`bg-muted/70 ${active ? "p-2" : "px-2 py-1"}`}
      onFocus={(event) => {
        setFocused(true);
        revealExpandedComment(event.currentTarget);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <CommentField
        key={scopeKey}
        textareaRef={textareaRef}
        containerRef={mentionPicker.containerRef}
        data-work-item-comment-input="true"
        value={commentText}
        imageTarget={commentMutation.isPending || !selectedItem ? undefined : {
          organizationId: selectedItem.organizationId,
          projectId: selectedItem.projectId,
        }}
        onImagePaste={(value, caret) => {
          updateCommentText(value);
          mentionPicker.handleTextChange(value, caret);
        }}
        onChange={(event) => {
          updateCommentText(event.target.value);
          mentionPicker.handleTextChange(event.target.value, event.target.selectionStart);
        }}
        onClick={(event) => {
          mentionPicker.handleSelectionChange(event.currentTarget.selectionStart);
        }}
        onKeyDown={handleCommentKeyDown}
        aria-label="Comment"
        aria-keyshortcuts="M Control+M Control+Enter Meta+Enter"
        placeholder="Add a comment… (m)"
        rows={active ? 4 : 1}
        className={active ? "min-h-24" : "!h-7 !min-h-0 !resize-none"}
        overlay={
          <MentionPickerDropdown
            options={mentionPicker.dropdown.options}
            activeIndex={mentionPicker.dropdown.activeIndex}
            query={mentionPicker.dropdown.query}
            errorMessage={mentionPicker.dropdown.errorMessage}
            onSelect={mentionPicker.applyMention}
          />
        }
        error={commentMutation.isError ? commandErrorMessage(commentMutation.error) : null}
        showActions={active}
        status={
          commentMutation.isSuccess ? (
            <span className="text-2xs text-muted-foreground">Comment posted</span>
          ) : null
        }
        submitLabel="Comment"
        submitAriaLabel="Post comment"
        submitDisabled={!commentText.trim()}
        pending={commentMutation.isPending}
        onSubmit={() => {
          postComment();
        }}
      />
    </div>
  );
}
