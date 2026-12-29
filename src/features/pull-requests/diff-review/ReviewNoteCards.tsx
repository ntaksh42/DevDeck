import { isImeComposing } from "@/lib/utils";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bookmark, ChevronDown, ChevronRight, Clock } from "lucide-react";
import { MarkdownView } from "@/lib/markdown";
import { useAttachmentImages } from "@/lib/useAttachmentImages";
import { CommentComposer } from "../CommentComposer";
import type { MentionSearch } from "../prMentionSearch";
import { PlaceLabel, ReviewSidePanel } from "./ReviewSidePanel";
import type { LaterMark, PendingComment } from "./reviewNotes";

const button = "h-7 rounded-md border border-input bg-field px-2 text-xs hover:bg-accent disabled:opacity-50";

/** Notes look unlike threads: dashed, with what they are and who sees them on top. */
function NoteCard({ icon, title, summary, folded, children }: {
  icon: ReactNode;
  title: string;
  /** What the card says, for its one-line form. */
  summary: string;
  folded: boolean;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(folded);
  useEffect(() => setCollapsed(folded), [folded]);
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <div className="rounded-md border border-dashed border-primary/60 bg-primary/5 px-2 py-1.5 text-xs">
      <div className={`flex items-center gap-1.5 text-2xs font-semibold text-link ${collapsed ? "" : "mb-1"}`}>
        {icon}
        <span className="shrink-0">{collapsed ? title.split(" · ")[0] : title}</span>
        {collapsed ? <span className="min-w-0 flex-1 truncate text-xs font-normal text-muted-foreground">{summary}</span> : null}
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand note" : "Collapse note"}
          className="ml-auto shrink-0 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        >
          <Chevron className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
      {collapsed ? null : children}
    </div>
  );
}

/** A comment kept until the review is sent. */
export function PendingCard({
  note,
  organizationId,
  folded,
  mentionSearch,
  onEdit,
  onDelete,
  onReturnFocus,
}: {
  note: PendingComment;
  organizationId: string;
  folded: boolean;
  mentionSearch?: MentionSearch;
  onEdit: (content: string) => void;
  onDelete: () => void;
  onReturnFocus: () => void;
}) {
  const resolveImage = useAttachmentImages(organizationId);
  const [editing, setEditing] = useState(false);
  const done = () => {
    setEditing(false);
    onReturnFocus();
  };
  return (
    <NoteCard icon={<Clock className="h-3 w-3" aria-hidden="true" />} title="Pending · only you see it until you submit the review" summary={note.comment.content} folded={folded && !editing}>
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
          <MarkdownView text={note.comment.content} className="text-sm" resolveImageSource={resolveImage} />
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
  folded,
  autoFocus,
  onChange,
  onDone,
  onLeave,
  onReturnFocus,
}: {
  mark: LaterMark;
  folded: boolean;
  autoFocus: boolean;
  onChange: (note: string) => void;
  onDone: () => void;
  /** The caret left the note. */
  onLeave: () => void;
  onReturnFocus: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);
  return (
    <NoteCard icon={<Bookmark className="h-3 w-3" aria-hidden="true" />} title="Check later · only you see this" summary={mark.note} folded={folded && !autoFocus}>
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          defaultValue={mark.note}
          aria-label="Note to self"
          placeholder="Note to self (optional)"
          onChange={(event) => onChange(event.target.value)}
          onBlur={onLeave}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (isImeComposing(event) || (event.key !== "Enter" && event.key !== "Escape")) return;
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
          <span className="block truncate">{mark.note || <span className="font-code text-muted-foreground">{mark.anchor.text.trim()}</span>}</span>
        </>
      )}
    />
  );
}
