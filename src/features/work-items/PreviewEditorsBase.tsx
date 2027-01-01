import { useEffect, useRef, useState } from "react";
import { useCloseOnOutsidePointer } from "@/components/useCloseOnOutsidePointer";
import { isImeComposing } from "@/lib/utils";

export { useCloseOnOutsidePointer } from "@/components/useCloseOnOutsidePointer";
export { splitMatchSegments, HighlightedText } from "@/components/HighlightedText";
export { UserAvatar as CandidateAvatar } from "@/components/UserAvatar";

// Inline editor for the work item title shown in the preview header. Click (or
// keyboard-activate) the title to swap it for a single-line input; Enter saves,
// Escape cancels, and focus returns to the title button on close.
export function TitleEditor({
  current,
  onSubmit,
  pending,
}: {
  current: string;
  onSubmit: (title: string) => Promise<boolean>;
  pending: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(current);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const retryDraft = useRef<string | null>(null);

  function open() {
    setDraft(retryDraft.current ?? current);
    setEditing(true);
  }

  function close() {
    restoreFocus.current = true;
    setEditing(false);
  }

  function save() {
    if (pending) return;
    const title = draft.trim();
    retryDraft.current = null;
    if (title && title !== current.trim()) {
      retryDraft.current = draft;
      void onSubmit(title).then((saved) => {
        if (saved) retryDraft.current = null;
      });
    }
    close();
  }

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        disabled={pending}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(event) => {
          // Keep title editing keys from reaching the grid navigation handler.
          event.stopPropagation();
          if (isImeComposing(event)) return;
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") {
            event.preventDefault();
            retryDraft.current = null;
            close();
          }
        }}
        aria-label="Edit title"
        className="mt-0.5 w-full rounded border border-input bg-field px-1 py-0.5 text-base font-semibold leading-snug text-foreground outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
      />
    );
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={open}
      aria-label="Edit title"
      title={current}
      className="mt-0.5 line-clamp-2 w-full rounded px-1 text-left text-base font-semibold leading-snug text-foreground hover:bg-secondary"
    >
      {current}
    </button>
  );
}

export function ReasonEditor({
  current,
  error,
  onOpenChange,
  onSubmit,
  open,
  pending,
  shortcut,
}: {
  current: string | null;
  error?: string | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (reason: string) => void;
  open: boolean;
  pending: boolean;
  shortcut?: string;
}) {
  const [draft, setDraft] = useState(current ?? "");
  const editorRef = useCloseOnOutsidePointer<HTMLDivElement>(open, () =>
    onOpenChange(false),
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (wasOpenRef.current && !open) triggerRef.current?.focus();
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (open) setDraft(current ?? "");
  }, [current, open]);

  function save() {
    const reason = draft.trim();
    if (!reason || reason === (current ?? "").trim() || pending) return;
    onSubmit(reason);
  }

  return (
    <div ref={editorRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Change reason"
        aria-keyshortcuts={shortcut}
        disabled={pending}
        onClick={() => onOpenChange(!open)}
        className="max-w-full truncate rounded px-1 text-left text-xs font-semibold leading-4 text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
        title={current ?? "—"}
      >
        {pending ? "Updating..." : (current ?? "—")}
      </button>
      {error && (
        <p className="mt-0.5 text-2xs text-destructive">{error}</p>
      )}
      {open ? (
        <div className="absolute left-0 top-full z-30 mt-1 w-64 rounded-md border border-border bg-popover p-2 shadow-lg">
          <input
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (isImeComposing(event)) return;
              if (event.key === "Escape") {
                event.preventDefault();
                onOpenChange(false);
              } else if (event.key === "Enter") {
                event.preventDefault();
                save();
              }
            }}
            placeholder="Reason"
            className="h-7 w-full rounded border border-input bg-field px-2 text-xs outline-none focus:ring-2 focus:ring-ring"
          />
          <div className="mt-2 flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded px-2 py-1 text-2xs text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!draft.trim() || draft.trim() === (current ?? "").trim() || pending}
              onClick={save}
              className="rounded bg-primary px-2 py-1 text-2xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Save
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
