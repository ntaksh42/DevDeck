import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { CommentImageTarget } from "@/lib/commands/commentImages";
import { CommentField, commentSecondaryButtonClass } from "@/components/CommentField";
import { focusPrimaryGrid, focusPrimaryPreview, isImeComposing, revealExpandedComment } from "@/lib/utils";
import { type MentionCandidate } from "@/lib/azdoCommands";
import {
  activeMentionAt,
  isMentionResolvableId,
  mentionLabel,
  mentionsInText,
  mentionTokenDeletionStart,
  renderAzureMentionMarkdown,
  selectMention,
  type SelectedMention,
} from "@/features/work-items/workItemMentions";
import {
  INBOX_REPLY_HEIGHT_STORAGE_KEY,
  PULL_REQUEST_COMMENT_HEIGHT_STORAGE_KEY,
  usePersistedTextareaHeight,
} from "@/lib/usePersistedTextareaHeight";
import { MentionPickerDropdown } from "@/components/MentionPickerDropdown";
import { loadCommentDraft, saveCommentDraft, subscribeCommentDraft } from "./commentDrafts";
import { mergeMentionCandidates, type MentionSearch } from "./prMentionSearch";
import { useCommentTemplates } from "./useCommentTemplates";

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
  onSecondarySubmit,
  secondarySubmitLabel,
  altSubmitHint,
  onCancel,
  onEscape,
  escapeToGrid,
  onSubmitted,
  onDraftSubmitted,
  mentionSearch,
  collapsible = false,
  onCollapse,
  imageTarget,
  draftKey,
  append,
  altSubmitLabel,
  shortcutButtons = false,
  compactShortcut = false,
  idleHint,
  headerContent,
  templates = true,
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
  /** A quiet third way to post (e.g. reply without marking an Inbox item Done). */
  onSecondarySubmit?: (content: string) => Promise<void>;
  secondarySubmitLabel?: string;
  /** Hint for `onAltSubmit`, appended to the shortcut line. */
  altSubmitHint?: string;
  onCancel?: () => void;
  /** Esc in a box that always stays open: leaves it, keeping the text. */
  onEscape?: () => void;
  escapeToGrid?: boolean;
  onSubmitted?: (movedOn?: boolean) => void;
  /** Another composer sharing `draftKey` posted the comment (do not steal focus here). */
  onDraftSubmitted?: () => void;
  mentionSearch?: MentionSearch;
  /** Folds to a one-line button while empty and unfocused; Esc folds it back. */
  collapsible?: boolean;
  /** Where focus goes after Esc folds it (default: the owning preview). */
  onCollapse?: () => void;
  /** Keeps unsent text under this name until it is posted, also after Esc. */
  draftKey?: string;
  /** Text to add after what is written; a new `seq` adds it once. */
  append?: { seq: number; text: string };
  /** Shows `onAltSubmit` as a button too. */
  altSubmitLabel?: string;
  /** The Inbox reply box: compact lines, then the buttons with their keys on them. */
  shortcutButtons?: boolean;
  /** Uses short key glyphs (`⌃↵` / `⌃⇧↵`) when the pane is narrow. */
  compactShortcut?: boolean;
  /** Extra badges rendered at the right end of the collapsed one-line trigger. */
  idleHint?: ReactNode;
  /** Context bar shown directly above the textarea when expanded. */
  headerContent?: ReactNode;
  /** Typing `/` offers the texts saved in Settings, which are for pull requests. */
  templates?: boolean;
}) {
  const [draft] = useState(() => (draftKey ? loadCommentDraft(draftKey) : null));
  const [text, setText] = useState(draft?.text ?? initialValue);
  // A prefilled draft or explicit autoFocus opens straight away instead of hiding behind the fold.
  const [expanded, setExpanded] = useState(!collapsible || autoFocus || (draft?.text ?? initialValue).trim().length > 0);
  // A stored draft shows by itself (e.g. on moving to its PR), so it must not take the focus.
  const [focusOnExpand, setFocusOnExpand] = useState(autoFocus || !draft);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef({});
  const lastSyncedRef = useRef<{ text: string; mentions: SelectedMention[] } | null>(null);
  const submittingRef = useRef(false);
  const onDraftSubmittedRef = useRef(onDraftSubmitted);
  onDraftSubmittedRef.current = onDraftSubmitted;
  const [submitting, setSubmitting] = useState(false);
  // PR comment boxes stay one line, draft included, until focused (like the work item composer).
  const [focused, setFocused] = useState(false);
  const compact = !!destination && !focused;
  const textareaRef = usePersistedTextareaHeight(
    shortcutButtons ? INBOX_REPLY_HEIGHT_STORAGE_KEY : PULL_REQUEST_COMMENT_HEIGHT_STORAGE_KEY,
  );

  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  // Mentions chosen from the picker, kept so their plain "@Name" text can be
  // converted back to the "@<guid>" markdown Azure DevOps needs to create a
  // real (notifying) mention instead of leaving inert text.
  const [selectedMentions, setSelectedMentions] = useState<SelectedMention[]>(draft?.mentions ?? initialMentions);
  useEffect(() => {
    if (!draftKey) return;
    if (lastSyncedRef.current && lastSyncedRef.current.text === text && lastSyncedRef.current.mentions === selectedMentions) {
      lastSyncedRef.current = null;
      return;
    }
    lastSyncedRef.current = null;
    saveCommentDraft(draftKey, { text, mentions: selectedMentions }, instanceRef.current);
  }, [draftKey, text, selectedMentions]);
  useEffect(() => {
    if (!draftKey) return;
    return subscribeCommentDraft(draftKey, (next, source, submitted) => {
      if (source === instanceRef.current) return;
      const synced = { text: next?.text ?? "", mentions: next?.mentions ?? NO_MENTIONS };
      lastSyncedRef.current = synced;
      setText(synced.text);
      setSelectedMentions(synced.mentions);
      if (!next) setMention(null);
      if (submitted) onDraftSubmittedRef.current?.();
    });
  }, [draftKey]);

  const appended = useRef(append?.seq ?? 0);
  useEffect(() => {
    if (!append || append.seq === appended.current) return;
    appended.current = append.seq;
    setText((current) => (current.trim() ? `${current.trimEnd()}\n\n${append.text}` : append.text));
    textareaRef.current?.focus();
  }, [append, textareaRef]);

  async function submit(handler = onSubmit) {
    const trimmed = text.trim();
    if (!trimmed || submitting || busy || submittingRef.current) return;
    const content = renderAzureMentionMarkdown(trimmed, selectedMentions);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await handler(content);
      mentionSearch?.recordPosted?.(
        mentionsInText(trimmed, selectedMentions).filter((selected) => isMentionResolvableId(selected.id)),
      );
      setText("");
      setMention(null);
      template.close();
      setSelectedMentions([]);
      // The box may unmount before the effect above sees the empty text.
      if (draftKey) saveCommentDraft(draftKey, null, instanceRef.current, true);
      if (collapsible) setExpanded(false);
      // Posting can take a while: whoever moved on (another row, another field) keeps their place.
      const active = document.activeElement;
      const movedOn = active instanceof HTMLElement && active !== document.body && !rootRef.current?.contains(active);
      onSubmitted?.(movedOn);
      if (movedOn && active.isConnected) active.focus({ preventScroll: true });
    } catch {
      // Keep the draft; the caller surfaces the error.
    } finally {
      submittingRef.current = false;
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
        selectedMentions.map(mentionLabel),
      ),
    );
  }

  const template = useCommentTemplates({ enabled: templates, text, setText, textareaRef });

  const mentionQuery = mention?.query;
  useEffect(() => {
    if (mentionQuery == null || !mentionSearch) {
      setCandidates([]);
      return;
    }
    let cancelled = false;
    setActiveIndex(0);
    // Known people show at once; directory matches are added below them.
    const known = mentionSearch.instant?.(mentionQuery) ?? Promise.resolve([]);
    void known.then((list) => {
      if (!cancelled && mentionSearch.instant) setCandidates(list.slice(0, 8));
    });
    const remote = mentionSearch.instant && !mentionQuery.trim();
    const handle = remote
      ? undefined
      : window.setTimeout(() => {
          Promise.all([known, mentionSearch(mentionQuery)])
            .then(([first, found]) => {
              if (!cancelled) setCandidates(mergeMentionCandidates(first, found));
            })
            .catch(() => {
              if (!cancelled) void known.then(setCandidates);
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
    const selected = selectMention(selectedMentions, candidate);
    const inserted = `@${selected.label} `;
    setText(before + inserted + after);
    setSelectedMentions(selected.mentions);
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
        selectedMentions.map(mentionLabel),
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
      // Ctrl+Enter posts, also while the picker is open.
      if ((event.key === "Enter" && !event.ctrlKey && !event.metaKey) || event.key === "Tab") {
        event.preventDefault();
        insertMention(candidates[activeIndex]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMention(null);
        return;
      }
    }
    if (!showMentions && template.handleKey(event)) return;
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void submit(event.shiftKey && onAltSubmit ? onAltSubmit : onSubmit);
      return;
    }
    if (event.key === "Escape" && onCancel) {
      event.stopPropagation();
      if (escapeToGrid && text.trim() && focusPrimaryGrid()) return;
      onCancel();
      if (escapeToGrid) focusPrimaryGrid();
    } else if (event.key === "Escape" && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      if (collapsible && !text.trim()) setExpanded(false);
      onEscape();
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
        data-composer-trigger="true"
        onClick={() => {
          setFocusOnExpand(true);
          setExpanded(true);
        }}
        title={placeholder}
        aria-label={placeholder}
        aria-describedby={destination ? destinationId : undefined}
        className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded border border-input bg-field px-2 text-left text-xs text-muted-foreground hover:border-ring focus:outline-none focus:ring-2 focus:ring-ring"
      >
        {label}
        <span className="min-w-0 truncate">{placeholder}</span>
        {idleHint ? <span className="ml-auto flex shrink-0 items-center gap-1">{idleHint}</span> : null}
        {shortcut && <kbd aria-hidden="true" className={`${idleHint ? "" : "ml-auto "}rounded border border-border bg-muted px-1 font-mono text-2xs`}>{shortcut}</kbd>}
      </button>
    );
  }

  return (
    <div
      ref={rootRef}
      data-composer-keys={JSON.stringify([
        { keys: ["Ctrl+Enter"], label: submitLabel === "Comment" ? "Post now" : submitLabel },
        ...(onAltSubmit && altSubmitLabel ? [{ keys: ["Ctrl+Shift+Enter"], label: altSubmitLabel }] : []),
        ...(mentionSearch ? [{ keys: ["@"], label: "Mention" }] : []),
        ...(templates ? [{ keys: ["/"], label: "Template" }] : []),
        { keys: ["Esc"], label: draftKey ? "Close, keep the draft" : onCancel ? "Cancel" : "Leave the box" },
      ])}
      // A click on a disabled button (or padding) lands focus here instead of on
      // <body>, so the box does not fold; hand it straight back to the textarea.
      tabIndex={-1}
      className={`outline-none ${compact ? "flex min-w-0 items-center gap-1.5" : ""}`}
      onFocus={(event) => {
        setFocused(true);
        if (destination) revealExpandedComment(event.currentTarget);
        if (event.target === event.currentTarget) textareaRef.current?.focus();
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setFocused(false);
        template.close();
        if (collapsible && !text.trim()) setExpanded(false);
      }}
    >
      {label && <div className={compact ? "shrink-0" : "mb-1"}>{label}</div>}
      {headerContent && !compact ? <div className="mb-1">{headerContent}</div> : null}
      <div className="min-w-0 flex-1">
      <CommentField
        textareaRef={textareaRef}
        readOnly={submitting}
        autoFocus={autoFocus || (collapsible && focusOnExpand)}
        value={text}
        imageTarget={busy || submitting ? undefined : imageTarget}
        onImagePaste={(value) => {
          setText(value);
          setMention(null);
          template.close();
        }}
        onChange={(event) => {
          setText(event.target.value);
          refreshMention(event.target.value, event.target.selectionStart ?? event.target.value.length);
          template.refresh(event.target);
        }}
        onKeyUp={(event) => {
          // Releasing the Esc that closed the list must not open it again.
          if (event.key === "Escape") return;
          const target = event.currentTarget;
          refreshMention(target.value, target.selectionStart ?? target.value.length);
        }}
        onSelect={(event) => template.refresh(event.currentTarget)}
        onKeyDown={handleKeyDown}
        rows={compact ? 1 : shortcutButtons ? 3 : 4}
        className={compact ? "!h-7 !min-h-0 !resize-none" : shortcutButtons ? "min-h-[4rem]" : "min-h-24"}
        placeholder={placeholder}
        aria-describedby={destination ? destinationId : undefined}
        aria-label={placeholder}
        hint={shortcutButtons ? (compactShortcut ? "Esc 戻る" : "Esc to return to list") : `Ctrl+Enter to ${submitLabel === "Save" ? "save" : "post"}${altSubmitHint && !altSubmitLabel ? ` · ${altSubmitHint}` : ""} · Esc to ${escapeToGrid || onEscape ? "return to list" : "cancel"}`}
        overlay={
          showMentions ? (
            <MentionPickerDropdown
              options={candidates}
              activeIndex={activeIndex}
              query={mention.query}
              errorMessage={null}
              onSelect={insertMention}
            />
          ) : template.overlay
        }
        submitLabel={submitLabel}
        submitShortcut={shortcutButtons ? (compactShortcut ? "⌃↵" : "Ctrl+Enter") : undefined}
        submitDisabled={!text.trim()}
        pending={submitting || busy}
        onSubmit={() => void submit()}
        extraActions={
          (altSubmitLabel && onAltSubmit) || (secondarySubmitLabel && onSecondarySubmit) ? (
            <>
              {altSubmitLabel && onAltSubmit ? (
                <button
                  type="button"
                  disabled={!text.trim() || submitting || busy}
                  onClick={() => void submit(onAltSubmit)}
                  title={altSubmitHint}
                  className={shortcutButtons
                    ? "inline-flex shrink-0 items-center gap-1 rounded border border-border bg-card px-2 py-1 text-xs font-medium hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                    : commentSecondaryButtonClass}
                >
                  {altSubmitLabel}
                  {shortcutButtons ? <kbd aria-hidden="true" className="rounded border border-border bg-muted px-1 font-mono text-2xs">{compactShortcut ? "⌃⇧↵" : "Ctrl+Shift+Enter"}</kbd> : null}
                </button>
              ) : null}
              {secondarySubmitLabel && onSecondarySubmit ? (
                <button
                  type="button"
                  disabled={!text.trim() || submitting || busy}
                  onClick={() => void submit(onSecondarySubmit)}
                  title="Post without marking Done"
                  className="inline-flex shrink-0 items-center rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {secondarySubmitLabel}
                </button>
              ) : null}
            </>
          ) : undefined
        }
        onCancel={onCancel}
        showActions={!compact}
      />
      </div>
    </div>
  );
}
