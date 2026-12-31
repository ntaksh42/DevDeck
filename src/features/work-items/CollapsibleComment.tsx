import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, Loader2, Pencil, SmilePlus, Trash2 } from "lucide-react";
import { formatDate, formatRelativeDate, isImeComposing } from "@/lib/utils";
import type { MentionCandidate, Organization } from "@/lib/azdoCommands";
import {
  usePersistedTextareaHeight,
  WORK_ITEM_COMMENT_HEIGHT_STORAGE_KEY,
} from "@/lib/usePersistedTextareaHeight";
import { commentAuthorInitials } from "@/lib/workItemHtml";
import { RichHtmlFrame } from "@/components/RichHtmlFrame";
import { markdownWithHardLineBreaks, renderAzureMentionMarkdown } from "./workItemMentions";
import { editableCommentDraft, mentionNamesFromHtml } from "./mentionEditDraft";
import {
  useWorkItemMentionPicker,
  type WorkItemMentionScope,
} from "./useWorkItemMentionPicker";
import { useCloseOnOutsidePointer } from "./PreviewEditors";
import { MentionPickerDropdown } from "@/components/MentionPickerDropdown";
import { CommentField } from "@/components/CommentField";

// Azure DevOps comment reaction types, in display order, with their emoji.
const COMMENT_REACTIONS: { type: string; emoji: string; label: string }[] = [
  { type: "like", emoji: "👍", label: "Like" },
  { type: "heart", emoji: "❤️", label: "Heart" },
  { type: "hooray", emoji: "🎉", label: "Hooray" },
  { type: "smile", emoji: "😄", label: "Smile" },
  { type: "confused", emoji: "😕", label: "Confused" },
  { type: "dislike", emoji: "👎", label: "Dislike" },
];

type CommentReaction = { reactionType: string; count: number; isMine: boolean };

const authorColors = [
  "bg-info/10 text-info",
  "bg-success/10 text-success",
  "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
];

function authorColor(name: string | null | undefined) {
  let hash = 0;
  for (const char of name ?? "") hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return authorColors[(hash >>> 4) % authorColors.length];
}

export function CollapsibleComment({
  baseUrl,
  commentHtml,
  commentText,
  commentFormat,
  commentRenderedText,
  mentionDisplayNames,
  createdBy,
  createdDate,
  deleting,
  deletePending,
  editing,
  editPending,
  editFailed = false,
  id,
  mentionScope,
  recentMentionOptions,
  mentionPriorityNames,
  selfOrg,
  onMentionApplied,
  onDelete,
  onEdit,
  onImageOpen,
  reactions,
  onToggleReaction,
  reactionPending,
  resolveImageSource,
}: {
  baseUrl?: string | null;
  commentHtml: string;
  commentText: string | null;
  commentFormat?: string | null;
  commentRenderedText?: string | null;
  mentionDisplayNames?: ReadonlyMap<string, string>;
  createdBy: string | null;
  createdDate: string | null;
  deleting: boolean;
  deletePending: boolean;
  editing: boolean;
  editPending: boolean;
  /** The last save failed; the editor stays open so the text is not lost. */
  editFailed?: boolean;
  id: number;
  mentionScope: WorkItemMentionScope;
  recentMentionOptions: MentionCandidate[];
  mentionPriorityNames: string[];
  selfOrg: Organization | undefined;
  onMentionApplied: (candidate: MentionCandidate) => void;
  onDelete: (commentId: number) => void;
  onEdit: (commentId: number, markdown: string) => void;
  onImageOpen: (src: string) => void;
  reactions: CommentReaction[];
  onToggleReaction?: (commentId: number, reactionType: string, engaged: boolean) => void;
  reactionPending: boolean;
  resolveImageSource: (url: string) => Promise<string | null>;
}) {
  // Char count is the pre-render guess (avoids a flicker before the iframe
  // reports its height); the measured height refines it so a short comment with
  // heavy markup isn't collapsed and a tall one always gets its toggle.
  const [expanded, setExpanded] = useState(commentHtml.length < 700);
  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState("");
  const [initialDraftText, setInitialDraftText] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const editTextareaRef = usePersistedTextareaHeight(
    WORK_ITEM_COMMENT_HEIGHT_STORAGE_KEY,
  );
  const reactionTriggerRef = useRef<HTMLButtonElement>(null);
  const reactionMenuRef = useRef<HTMLDivElement>(null);
  const reactionPickerRef = useCloseOnOutsidePointer<HTMLDivElement>(pickerOpen, () => setPickerOpen(false));

  // The same @mention autocomplete the composer uses, wired to the edit draft.
  // scope is null unless editing so a closed comment never runs an identity
  // search.
  const mentionPicker = useWorkItemMentionPicker({
    value: draft,
    setValue: setDraft,
    textareaRef: editTextareaRef,
    scope: editMode ? mentionScope : null,
    recentMentionOptions,
    mentionPriorityNames,
    selfOrg,
    onMentionApplied,
  });
  // Headroom over the max-h-32 (128px) clamp so a comment barely past it doesn't
  // sprout a toggle for a few pixels.
  const collapsible =
    contentHeight == null ? commentHtml.length >= 700 : contentHeight > 150;
  const reactionByType = new Map(reactions.map((reaction) => [reaction.reactionType, reaction]));
  const activeReactions = COMMENT_REACTIONS.filter(
    (reaction) => (reactionByType.get(reaction.type)?.count ?? 0) > 0,
  );

  // Once measured short, drop any pre-render collapse so the toggle disappears.
  useEffect(() => {
    if (contentHeight != null && contentHeight <= 150) setExpanded(true);
  }, [contentHeight]);

  // When the reaction picker opens, move focus into it so it is keyboard-driven
  // from the first emoji without the user having to tab through the row.
  useEffect(() => {
    if (pickerOpen) {
      reactionMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  }, [pickerOpen]);

  function closeReactionPicker() {
    setPickerOpen(false);
    reactionTriggerRef.current?.focus();
  }

  // Arrow keys roam the emoji row; Escape closes and returns focus to the
  // trigger. Navigation keys are contained here so the underlying grid does not
  // also react to them.
  function onReactionMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(
      reactionMenuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    );
    if (buttons.length === 0) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeReactionPicker();
    } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      buttons[(index + 1 + buttons.length) % buttons.length]?.focus();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      buttons[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      buttons[buttons.length - 1]?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      // Let the native button activate, but keep the key from reaching the grid.
      event.stopPropagation();
    }
  }

  // The stored text as the user should edit it: `@Name` instead of `@<guid>`,
  // and markdown instead of the HTML of a web UI rich-editor comment.
  function initialDraft() {
    const names = new Map(mentionDisplayNames ?? []);
    for (const [key, name] of mentionNamesFromHtml(commentRenderedText)) names.set(key, name);
    return editableCommentDraft(commentText, { format: commentFormat, names });
  }

  function startEdit() {
    const initial = initialDraft();
    setDraft(initial.text);
    setInitialDraftText(initial.text);
    mentionPicker.resetMentions(initial.mentions);
    setEditMode(true);
  }

  function cancelEdit() {
    setEditMode(false);
    mentionPicker.resetMentions();
  }

  function saveEdit() {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === initialDraftText.trim()) {
      cancelEdit();
      return;
    }
    // Resolve @Name tokens (existing and newly picked) to Azure DevOps'
    // @<guid> form so the edited comment keeps notifying, and keep single
    // newlines visible the same way a new comment does.
    onEdit(
      id,
      markdownWithHardLineBreaks(
        renderAzureMentionMarkdown(trimmed, mentionPicker.selectedMentions),
      ),
    );
  }

  // Leave edit mode once the in-flight save for this comment succeeds.
  useEffect(() => {
    if (!editing && !editPending && !editFailed) setEditMode(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  return (
    <article className="group min-w-0 rounded-md border border-border bg-card px-2 py-1">
      <div className="flex min-w-0 items-center gap-1.5">
        <span aria-hidden="true" className={`inline-flex h-5 w-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full text-2xs font-semibold ${authorColor(createdBy)}`}>
          {commentAuthorInitials(createdBy)}
        </span>
        <span className="min-w-0 truncate text-xs font-medium">
          {createdBy ?? "Unknown"}
        </span>
        {createdDate ? (
          <span
            className="shrink-0 text-2xs text-muted-foreground"
            title={formatDate(createdDate)}
          >
            {formatRelativeDate(createdDate)}
          </span>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {onToggleReaction && !editMode ? (
            <div ref={reactionPickerRef} className="relative">
              <button
                ref={reactionTriggerRef}
                type="button"
                aria-label="Add reaction"
                aria-expanded={pickerOpen}
                title="Add reaction"
                onClick={() => setPickerOpen((open) => !open)}
                className={`inline-flex h-6 w-6 items-center justify-center rounded border border-transparent text-muted-foreground transition-opacity hover:border-border hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60 ${
                  pickerOpen ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                }`}
              >
                <SmilePlus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {pickerOpen ? (
                <div
                  ref={reactionMenuRef}
                  role="menu"
                  aria-label="Reactions"
                  onKeyDown={onReactionMenuKeyDown}
                  className="absolute right-0 top-full z-30 mt-1 flex gap-0.5 rounded-md border border-border bg-popover p-1 shadow-lg"
                >
                  {COMMENT_REACTIONS.map((reaction) => {
                    const mine = reactionByType.get(reaction.type)?.isMine ?? false;
                    return (
                      <button
                        key={reaction.type}
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={mine}
                        title={`${reaction.label}${mine ? " (you reacted)" : ""}`}
                        // Keep the picker open after toggling so the check badge
                        // updates in place and the reaction is clearly applied.
                        onClick={() => onToggleReaction(id, reaction.type, !mine)}
                        className={`relative inline-flex h-7 w-7 items-center justify-center rounded text-base hover:bg-accent ${
                          mine ? "bg-primary/15 ring-2 ring-primary" : ""
                        }`}
                      >
                        <span aria-hidden="true">{reaction.emoji}</span>
                        {mine ? (
                          <span className="absolute -right-0.5 -top-0.5 inline-flex h-3 w-3 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <Check className="h-2 w-2" aria-hidden="true" />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
          {!editMode ? (
            <button
              type="button"
              aria-label={`Edit comment ${id}`}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-transparent text-muted-foreground opacity-0 transition-opacity hover:border-border hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 disabled:cursor-not-allowed"
              disabled={deletePending || editPending}
              title="Edit comment"
              onClick={startEdit}
            >
              <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            aria-label={`Delete comment ${id}`}
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-transparent text-muted-foreground transition-opacity hover:border-border hover:bg-accent hover:text-destructive disabled:cursor-not-allowed ${deleting ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
            disabled={deletePending || editPending}
            title="Delete comment"
            onClick={() => onDelete(id)}
          >
            {deleting ? (
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
      <div className="pl-[26px]">
        {editMode ? (
          <CommentField
            textareaRef={editTextareaRef}
            containerRef={mentionPicker.containerRef}
            aria-label={`Edit comment ${id}`}
            value={draft}
            autoFocus
            disabled={editPending}
            onChange={(event) => {
              setDraft(event.target.value);
              mentionPicker.handleTextChange(
                event.target.value,
                event.target.selectionStart,
              );
            }}
            onClick={(event) => {
              mentionPicker.handleSelectionChange(event.currentTarget.selectionStart);
            }}
            onKeyDown={(event) => {
              // Enter / Escape that confirm or cancel an IME conversion belong
              // to the IME, as in the comment composer.
              if (isImeComposing(event)) return;
              // Ctrl+Enter always saves, matching the composer, even with the
              // picker open; then the picker consumes its own keys; a second
              // Escape (picker already closed) cancels the edit.
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                saveEdit();
                return;
              }
              if (mentionPicker.handleKeyDown(event)) return;
              if (event.key === "Escape") {
                event.preventDefault();
                cancelEdit();
              }
            }}
            rows={Math.min(10, Math.max(4, draft.split("\n").length + 1))}
            className="min-h-24"
            overlay={
              <MentionPickerDropdown
                options={mentionPicker.dropdown.options}
                activeIndex={mentionPicker.dropdown.activeIndex}
                query={mentionPicker.dropdown.query}
                errorMessage={mentionPicker.dropdown.errorMessage}
                onSelect={mentionPicker.applyMention}
              />
            }
            hint="Ctrl+Enter to save · Esc to cancel"
            submitLabel="Save"
            submitDisabled={!draft.trim()}
            pending={editPending}
            onSubmit={saveEdit}
            onCancel={cancelEdit}
            cancelDisabled={editPending}
          />
        ) : (
          <>
            <div className={expanded || !collapsible ? "" : "max-h-32 overflow-hidden"}>
              <RichHtmlFrame
                baseUrl={baseUrl}
                density="comment"
                framed={false}
                html={commentHtml}
                lazy
                title={`Comment by ${createdBy ?? "Unknown"}`}
                resolveImageSource={resolveImageSource}
                onImageOpen={onImageOpen}
                onHeight={setContentHeight}
                minHeight={22}
              />
            </div>
            {collapsible ? (
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                className="mt-1 rounded border border-border bg-card px-2 py-0.5 text-2xs text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                {expanded ? "Collapse" : "Expand"}
              </button>
            ) : null}
            {onToggleReaction && activeReactions.length > 0 ? (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {activeReactions.map((reaction) => {
                  const state = reactionByType.get(reaction.type);
                  const mine = state?.isMine ?? false;
                  return (
                    <button
                      key={reaction.type}
                      type="button"
                      disabled={reactionPending}
                      onClick={() => onToggleReaction(id, reaction.type, !mine)}
                      aria-pressed={mine}
                      title={`${reaction.label}${mine ? " (you reacted)" : ""}`}
                      className={`inline-flex h-5 items-center gap-1 rounded-full border px-1.5 text-2xs tabular-nums disabled:cursor-not-allowed disabled:opacity-60 ${
                        mine
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-card text-muted-foreground hover:bg-accent"
                      }`}
                    >
                      <span aria-hidden="true">{reaction.emoji}</span>
                      {state?.count ?? 0}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        )}
      </div>
    </article>
  );
}
