import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useState } from "react";
import type { CommentImageTarget } from "@/lib/commands/commentImages";
import { CommentField } from "@/components/CommentField";
import { FloatingOverlay } from "@/components/FloatingOverlay";
import { focusPrimaryPreview, isImeComposing } from "@/lib/utils";
import { type MentionCandidate } from "@/lib/azdoCommands";
import {
  activeMentionAt,
  addSelectedMention,
  isMentionResolvableId,
  mentionTokenDeletionStart,
  mentionTokenPattern,
  renderAzureMentionMarkdown,
  scrollMentionOptionIntoView,
  type SelectedMention,
} from "@/features/work-items/workItemMentions";
import {
  PULL_REQUEST_COMMENT_HEIGHT_STORAGE_KEY,
  usePersistedTextareaHeight,
} from "@/lib/usePersistedTextareaHeight";
import type { MentionSearch } from "./prMentionSearch";

const NO_MENTIONS: SelectedMention[] = [];

/**
 * Reusable comment editor with optional @mention autocomplete. Owns its own
 * draft so it can keep the text when a submit fails. `onSubmit` is awaited; the
 * draft is cleared only on success.
 */
export function CommentComposer({
  placeholder,
  destination,
  shortcut,
  submitLabel = "Comment",
  initialValue = "",
  initialMentions = NO_MENTIONS,
  autoFocus = false,
  busy = false,
  onSubmit,
  onAltSubmit,
  altSubmitHint,
  onCancel,
  onSubmitted,
  mentionSearch,
  collapsible = false,
  onCollapse,
  imageTarget,
}: {
  placeholder: string;
  destination?: { scope: "Reply to thread" | "Comment on PR"; detail: string };
  imageTarget?: CommentImageTarget;
  shortcut?: string;
  submitLabel?: string;
  initialValue?: string;
  /** Mentions already present in `initialValue` (e.g. a reply addressed to someone). */
  initialMentions?: SelectedMention[];
  autoFocus?: boolean;
  busy?: boolean;
  onSubmit: (content: string) => Promise<void>;
  /** A second way to post, on Ctrl+Shift+Enter (e.g. reply and resolve). */
  onAltSubmit?: (content: string) => Promise<void>;
  /** Hint for `onAltSubmit`, appended to the shortcut line. */
  altSubmitHint?: string;
  onCancel?: () => void;
  onSubmitted?: () => void;
  mentionSearch?: MentionSearch;
  /** Folds to a one-line button while empty and unfocused; Esc folds it back. */
  collapsible?: boolean;
  /** Where focus goes after Esc folds it (default: the owning preview). */
  onCollapse?: () => void;
}) {
  const [text, setText] = useState(initialValue);
  // A prefilled draft (e.g. "Use as reply") opens straight away instead of hiding behind the fold.
  const [expanded, setExpanded] = useState(!collapsible || initialValue.trim().length > 0);
  const [submitting, setSubmitting] = useState(false);
  // PR comment boxes stay one line, draft included, until focused (like the work item composer).
  const [focused, setFocused] = useState(false);
  const compact = !!destination && !focused;
  const textareaRef = usePersistedTextareaHeight(
    PULL_REQUEST_COMMENT_HEIGHT_STORAGE_KEY,
  );

  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  // Mentions chosen from the picker, kept so their plain "@Name" text can be
  // converted back to the "@<guid>" markdown Azure DevOps needs to create a
  // real (notifying) mention instead of leaving inert text.
  const [selectedMentions, setSelectedMentions] = useState<SelectedMention[]>(initialMentions);

  async function submit(handler = onSubmit) {
    const trimmed = text.trim();
    if (!trimmed || submitting) return;
    const content = renderAzureMentionMarkdown(trimmed, selectedMentions);
    setSubmitting(true);
    try {
      await handler(content);
      mentionSearch?.recordPosted?.(
        selectedMentions.filter(
          (selected) =>
            isMentionResolvableId(selected.id) &&
            mentionTokenPattern(selected.displayName).test(trimmed),
        ),
      );
      setText("");
      setMention(null);
      setSelectedMentions([]);
      if (collapsible) setExpanded(false);
      onSubmitted?.();
    } catch {
      // Keep the draft; the caller surfaces the error.
    } finally {
      setSubmitting(false);
    }
  }

  // Detect a `@token` immediately before the caret. Shared with the work item
  // composer so non-ASCII display names (e.g. Japanese names) also trigger
  // the picker.
  function refreshMention(value: string, caret: number) {
    if (!mentionSearch) return;
    setMention(
      activeMentionAt(
        value,
        caret,
        selectedMentions.map((selected) => selected.displayName),
      ),
    );
  }

  const mentionQuery = mention?.query;
  useEffect(() => {
    if (mentionQuery == null || !mentionSearch) {
      setCandidates([]);
      return;
    }
    let cancelled = false;
    const handle = window.setTimeout(() => {
      mentionSearch(mentionQuery)
        .then((list) => {
          if (!cancelled) {
            setCandidates(list.slice(0, 8));
            setActiveIndex(0);
          }
        })
        .catch(() => {
          if (!cancelled) setCandidates([]);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [mentionQuery, mentionSearch]);

  function insertMention(candidate: MentionCandidate) {
    if (!mention) return;
    const caret = textareaRef.current?.selectionStart ?? text.length;
    const before = text.slice(0, mention.start);
    const after = text.slice(caret);
    const inserted = `@${candidate.displayName} `;
    setText(before + inserted + after);
    setSelectedMentions((current) => addSelectedMention(current, candidate));
    setMention(null);
    setCandidates([]);
    const pos = before.length + inserted.length;
    window.setTimeout(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(pos, pos);
    }, 0);
  }

  const showMentions = mention != null && candidates.length > 0;

  function handleKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (isImeComposing(event)) return;
    if (
      event.key === "Backspace" &&
      event.currentTarget.selectionStart === event.currentTarget.selectionEnd
    ) {
      const textarea = event.currentTarget;
      const cursor = textarea.selectionStart;
      const start = mentionTokenDeletionStart(
        text,
        cursor,
        selectedMentions.map((selected) => selected.displayName),
      );
      if (start !== null) {
        event.preventDefault();
        const next = text.slice(0, start) + text.slice(cursor);
        setText(next);
        refreshMention(next, start);
        window.setTimeout(() => textarea.setSelectionRange(start, start), 0);
        return;
      }
    }
    if (showMentions) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % candidates.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((index) => (index - 1 + candidates.length) % candidates.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        insertMention(candidates[activeIndex]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMention(null);
        return;
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void submit(event.shiftKey && onAltSubmit ? onAltSubmit : onSubmit);
      return;
    }
    if (event.key === "Escape" && onCancel) {
      event.stopPropagation();
      onCancel();
    } else if (event.key === "Escape" && collapsible) {
      event.stopPropagation();
      // A draft stays open (and kept); focus still leaves the box for its owner.
      if (!text.trim()) setExpanded(false);
      if (onCollapse) {
        onCollapse();
        return;
      }
      // Back to this PR's own preview, not the first one on the page
      // (the linked work item preview can come earlier in the DOM).
      const preview = event.currentTarget
        .closest("aside")
        ?.querySelector<HTMLElement>("[data-primary-preview='true']");
      if (preview) preview.focus();
      else focusPrimaryPreview();
    }
  }

  const destinationId = useId();
  const label = destination && (
    <span id={destinationId} className="flex min-w-0 items-center gap-1.5 text-2xs font-semibold">
      <span className={`shrink-0 rounded px-1.5 py-px ${destination.scope === "Reply to thread"
        ? "bg-info/10 text-info"
        : "bg-primary/10 text-link"}`}>
        {destination.scope}
      </span>
      <span className="min-w-0 break-all text-foreground">{destination.detail}</span>
    </span>
  );

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        title={placeholder}
        aria-label={placeholder}
        aria-describedby={destination ? destinationId : undefined}
        className="flex h-7 w-full min-w-0 items-center rounded border border-input bg-field px-2 text-left text-xs text-muted-foreground hover:border-ring focus:outline-none focus:ring-2 focus:ring-ring"
      >
        {label}
        <span className="min-w-0 truncate pl-1.5">{placeholder}</span>
        {shortcut && <kbd aria-hidden="true" className="ml-auto pl-2 font-mono text-2xs">{shortcut}</kbd>}
      </button>
    );
  }

  return (
    <div
      // A click on a disabled button (or padding) lands focus here instead of on
      // <body>, so the box does not fold; hand it straight back to the textarea.
      tabIndex={-1}
      className={`outline-none ${compact ? "flex min-w-0 items-center gap-1.5" : ""}`}
      onFocus={(event) => {
        setFocused(true);
        if (event.target === event.currentTarget) textareaRef.current?.focus();
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setFocused(false);
        if (collapsible && !text.trim()) setExpanded(false);
      }}
    >
      {label && <div className={compact ? "shrink-0" : "mb-1"}>{label}</div>}
      <div className="min-w-0 flex-1">
      <CommentField
        textareaRef={textareaRef}
        autoFocus={autoFocus || (collapsible && expanded)}
        value={text}
        imageTarget={busy || submitting ? undefined : imageTarget}
        onImagePaste={(value) => {
          setText(value);
          setMention(null);
        }}
        onChange={(event) => {
          setText(event.target.value);
          refreshMention(event.target.value, event.target.selectionStart ?? event.target.value.length);
        }}
        onKeyUp={(event) => {
          const target = event.currentTarget;
          refreshMention(target.value, target.selectionStart ?? target.value.length);
        }}
        onKeyDown={handleKeyDown}
        rows={compact ? 1 : 4}
        className={compact ? "!h-7 !min-h-0 !resize-none" : "min-h-24"}
        placeholder={placeholder}
        aria-describedby={destination ? destinationId : undefined}
        aria-label={placeholder}
        hint={`Ctrl+Enter to ${submitLabel === "Save" ? "save" : "post"}${altSubmitHint ? ` · ${altSubmitHint}` : ""} · Esc to cancel`}
        overlay={
          showMentions ? (
            <FloatingOverlay
              preferred="below"
              maxHeight={160}
              inset={8}
              width={256}
              className="rounded-md border border-border bg-popover shadow-lg"
            >
              <ul>
                {candidates.map((candidate, index) => (
                  <li key={candidate.id}>
                    <button
                      type="button"
                      ref={index === activeIndex ? scrollMentionOptionIntoView : undefined}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        insertMention(candidate);
                      }}
                      className={`flex w-full flex-col px-2 py-1 text-left text-xs ${
                        index === activeIndex ? "bg-secondary" : "hover:bg-muted/50"
                      }`}
                    >
                      <span className="font-medium">{candidate.displayName}</span>
                      {candidate.uniqueName ? (
                        <span className="text-2xs text-muted-foreground">{candidate.uniqueName}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            </FloatingOverlay>
          ) : null
        }
        submitLabel={submitLabel}
        submitDisabled={!text.trim()}
        pending={submitting || busy}
        onSubmit={() => void submit()}
        onCancel={onCancel}
        showActions={!compact}
      />
      </div>
    </div>
  );
}
