import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MoreHorizontal, Plus } from "lucide-react";
import { commandErrorMessage, createWorkItem, type PrThread } from "@/lib/azdoCommands";
import { isEditableTarget } from "@/lib/utils";
import { fileWebUrl, linesWebUrl } from "./diff-review/openPrDiffReview";
import { threadWebUrl } from "./PrThreadCard";

export type ThreadWorkItemTarget = {
  organizationId: string;
  projectId: string;
  readOnly: boolean;
};

const WORK_ITEM_TYPES = ["Task", "Bug", "User Story"] as const;

export function defaultWorkItemTitleFromThread(thread: PrThread): string {
  const first = thread.comments.find((comment) => !comment.isSystem)?.content ?? "";
  const line = first
    .split(/\r?\n/)
    .map((part) => part.replace(/^[#>*\-\s`]+/, "").trim())
    .find(Boolean);
  if (!line) return "Follow-up from PR comment";
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

export function buildWorkItemFromThreadDescription(
  thread: PrThread,
  baseUrl: string | null | undefined,
): string {
  const comment = thread.comments.find((item) => !item.isSystem);
  const parts: string[] = [];
  if (comment?.content?.trim()) parts.push(comment.content.trim());
  const line = thread.rightLine ?? thread.leftLine;
  const lineEnd = (thread.rightLine != null ? thread.rightLineEnd : thread.leftLineEnd) ?? line;
  if (thread.filePath) {
    parts.push(`Location: ${thread.filePath}${line != null ? `:${line}` : ""}`);
  }
  const fileUrl = thread.filePath ? fileWebUrl(baseUrl ?? null, thread.filePath) : null;
  const link =
    fileUrl && line != null
      ? linesWebUrl(fileUrl, Math.min(line, lineEnd ?? line), Math.max(line, lineEnd ?? line))
      : threadWebUrl(baseUrl, thread.id) ?? fileUrl;
  if (link) parts.push(`Link: ${link}`);
  return parts.join("\n\n");
}

/** Compact `⋯` menu on a thread header for secondary actions like Create work item. */
export function ThreadMoreMenu({
  readOnly,
  onCreateWorkItem,
  onClosed,
}: {
  readOnly: boolean;
  onCreateWorkItem: () => void;
  onClosed: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    itemRef.current?.focus();
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      onClosed();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      itemRef.current?.focus();
    }
  }

  return (
    <div ref={rootRef} className="relative shrink-0" onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Thread actions"
        aria-haspopup="menu"
        aria-expanded={open}
        title="More actions"
        onClick={() => setOpen((value) => !value)}
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
      >
        <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Thread actions"
          className="absolute right-0 top-full z-50 mt-1 w-60 rounded-md border border-border bg-popover p-1 text-xs shadow-lg"
        >
          <button
            ref={itemRef}
            type="button"
            role="menuitem"
            aria-disabled={readOnly || undefined}
            title={readOnly ? "Disabled while read-only validation mode is enabled" : undefined}
            onClick={() => {
              if (readOnly) return;
              setOpen(false);
              onCreateWorkItem();
            }}
            className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-accent focus:bg-accent focus:outline-none ${
              readOnly ? "cursor-not-allowed opacity-60" : ""
            }`}
          >
            <Plus className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-medium">Create work item</span>
              {readOnly ? (
                <span className="block text-2xs text-muted-foreground">Disabled in read-only mode</span>
              ) : null}
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Inline form inside a PR thread card to create a follow-up work item and reply
 * with its AB# link. If creation succeeds and replying fails, only the reply is retried.
 */
export function CreateWorkItemFromThread({
  target,
  thread,
  baseUrl,
  onReply,
  onDone,
}: {
  target: ThreadWorkItemTarget;
  thread: PrThread;
  baseUrl: string | null | undefined;
  onReply: (content: string) => Promise<void>;
  onDone: () => void;
}) {
  const [workItemType, setWorkItemType] = useState<string>(WORK_ITEM_TYPES[0]);
  const [title, setTitle] = useState(() => defaultWorkItemTitleFromThread(thread));
  const [description, setDescription] = useState(() =>
    buildWorkItemFromThreadDescription(thread, baseUrl),
  );
  const [createdItem, setCreatedItem] = useState<{ id: number; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy || target.readOnly) return;
    const trimmedTitle = title.trim();
    if (!createdItem && !trimmedTitle) {
      setError("Title is required.");
      return;
    }
    setBusy(true);
    setError(null);
    let created = createdItem;
    if (!created) {
      try {
        const result = await createWorkItem({
          organizationId: target.organizationId,
          projectId: target.projectId,
          workItemType,
          title: trimmedTitle,
          description: description.trim() || undefined,
        });
        created = { id: result.id, title: result.title };
        setCreatedItem(created);
      } catch (failure) {
        setError(commandErrorMessage(failure));
        setBusy(false);
        return;
      }
    }
    try {
      await onReply(`Created follow-up work item AB#${created.id}: ${created.title}`);
      onDone();
    } catch (failure) {
      setError(
        `Created work item #${created.id}, but replying to the thread failed: ${commandErrorMessage(failure)}`,
      );
      setBusy(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && !busy) {
      event.preventDefault();
      event.stopPropagation();
      onDone();
      return;
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      void submit();
      return;
    }
    if (isEditableTarget(event.target) || !event.ctrlKey) event.stopPropagation();
  }

  return (
    <div
      role="region"
      aria-label="Create work item"
      onKeyDown={onKeyDown}
      className="mt-2 space-y-2 rounded-md border border-border bg-muted/40 p-2.5 text-xs"
    >
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5">
          <span className="text-muted-foreground">Type</span>
          <select
            value={workItemType}
            disabled={busy || createdItem != null}
            onChange={(event) => setWorkItemType(event.target.value)}
            className="h-7 rounded border border-input bg-field px-1.5"
          >
            {WORK_ITEM_TYPES.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
        </label>
        <input
          autoFocus
          type="text"
          value={title}
          disabled={busy || createdItem != null}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Work item title"
          aria-label="Work item title"
          className="h-7 min-w-0 flex-1 rounded border border-input bg-field px-2 outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
      </div>
      <textarea
        rows={4}
        value={description}
        disabled={busy || createdItem != null}
        onChange={(event) => setDescription(event.target.value)}
        aria-label="Work item description"
        className="w-full rounded border border-input bg-field p-2 font-code text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      <div className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={onDone}
          className="h-7 rounded border border-input bg-field px-2.5 hover:bg-accent disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || target.readOnly}
          title="Ctrl+Enter"
          onClick={() => void submit()}
          className="h-7 rounded bg-primary px-2.5 font-medium text-primary-foreground disabled:opacity-50"
        >
          {busy ? "Working…" : createdItem ? `Retry reply (#${createdItem.id})` : "Create & reply"}
        </button>
      </div>
    </div>
  );
}
