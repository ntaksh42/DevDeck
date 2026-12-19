import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bookmark, Bot, Clock } from "lucide-react";
import { MarkdownView } from "@/lib/markdown";
import { CommentComposer } from "../CommentComposer";
import type { MentionSearch } from "../prMentionSearch";
import { PlaceLabel, ReviewSidePanel } from "./ReviewSidePanel";
import type { Finding, LaterMark, PendingComment } from "./reviewNotes";

const button = "h-7 rounded-md border border-input bg-field px-2 text-xs hover:bg-accent disabled:opacity-50";

/** Notes look unlike threads: dashed, with what they are and who sees them on top. */
function NoteCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-primary/60 bg-primary/5 px-2 py-1.5 text-xs">
      <p className="mb-1 flex items-center gap-1.5 text-2xs font-semibold text-link">
        {icon}
        {title}
      </p>
      {children}
    </div>
  );
}

/** A comment kept until the review is sent. */
export function PendingCard({
  note,
  mentionSearch,
  onEdit,
  onDelete,
  onReturnFocus,
}: {
  note: PendingComment;
  mentionSearch?: MentionSearch;
  onEdit: (content: string) => void;
  onDelete: () => void;
  onReturnFocus: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const done = () => {
    setEditing(false);
    onReturnFocus();
  };
  return (
    <NoteCard icon={<Clock className="h-3 w-3" aria-hidden="true" />} title="Pending · only you see it until you submit the review">
      {editing ? (
        <CommentComposer
          placeholder="Edit pending comment…"
          submitLabel="Save"
          initialValue={note.comment.content}
          autoFocus
          mentionSearch={mentionSearch}
          onCancel={done}
          onSubmit={async (content) => onEdit(content)}
          onSubmitted={done}
        />
      ) : (
        <>
          <MarkdownView text={note.comment.content} className="text-sm" />
          <div className="mt-1 flex gap-1.5">
            <button type="button" className={button} onClick={() => setEditing(true)}>Edit</button>
            <button type="button" className={button} onClick={() => { onDelete(); onReturnFocus(); }}>Delete</button>
          </div>
        </>
      )}
    </NoteCard>
  );
}

/** A line to come back to, with a note only this user sees. */
export function LaterCard({
  mark,
  autoFocus,
  onChange,
  onDone,
  onReturnFocus,
}: {
  mark: LaterMark;
  autoFocus: boolean;
  onChange: (note: string) => void;
  onDone: () => void;
  onReturnFocus: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);
  return (
    <NoteCard icon={<Bookmark className="h-3 w-3" aria-hidden="true" />} title="Check later · only you see this">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          defaultValue={mark.note}
          aria-label="Note to self"
          placeholder="Note to self (optional)"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
            event.preventDefault();
            onReturnFocus();
          }}
          className="h-7 min-w-0 flex-1 rounded border border-input bg-field px-2 focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <button type="button" className={button} onClick={() => { onDone(); onReturnFocus(); }}>Done</button>
      </div>
    </NoteCard>
  );
}

/** A comment the automatic review suggests, on the line it is about. */
export function FindingCard({
  finding,
  busy,
  onPost,
  onAddToReview,
  onDismiss,
  onReturnFocus,
}: {
  finding: Finding;
  busy: boolean;
  onPost: () => Promise<void>;
  onAddToReview: () => void;
  onDismiss: () => void;
  onReturnFocus: () => void;
}) {
  return (
    <NoteCard icon={<Bot className="h-3 w-3" aria-hidden="true" />} title="Automatic review · not posted">
      <MarkdownView text={finding.content} className="text-sm" />
      <div className="mt-1 flex gap-1.5">
        {/* A failure is shown in the toolbar; the card stays for another try. */}
        <button type="button" className={button} disabled={busy} onClick={() => void onPost().then(onReturnFocus, () => undefined)}>Post now</button>
        <button type="button" className={button} onClick={() => { onAddToReview(); onReturnFocus(); }}>Add to review</button>
        <button type="button" className={button} onClick={() => { onDismiss(); onReturnFocus(); }}>Dismiss</button>
      </div>
    </NoteCard>
  );
}

/** The lines marked to come back to (Shift+B). */
export function LaterPanel({
  marks,
  onOpen,
  onDone,
  onClose,
}: {
  marks: LaterMark[];
  onOpen: (mark: LaterMark) => void;
  onDone: (mark: LaterMark) => void;
  onClose: () => void;
}) {
  return (
    <ReviewSidePanel
      title="Check later"
      items={marks}
      keyOf={(mark) => mark.id}
      emptyText="Press B on a line to come back to it later."
      hint="↑ ↓ select · Enter go to line · Delete done · Esc close"
      onOpen={onOpen}
      onClose={onClose}
      onKey={(key, mark) => {
        if (key !== "delete") return false;
        onDone(mark);
        return true;
      }}
      renderRow={(mark) => (
        <>
          <PlaceLabel path={mark.filePath} line={mark.anchor.line} />
          <span className="block truncate">{mark.note || <span className="font-mono text-muted-foreground">{mark.anchor.text.trim()}</span>}</span>
        </>
      )}
    />
  );
}
