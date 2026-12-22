import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, Folder, MessageSquare, Minus } from "lucide-react";
import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import { CommentAvatar } from "../PrThreadCard";
import { commentLine } from "./commentRows";
import { changeLetter, folderOf, isUnder, openRows, orderedFiles, type FileTreeRow } from "./fileTree";
import { Highlighted } from "./Highlighted";
import { matchFile, parseSearch, type ParsedSearch } from "./searchQuery";

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
const INDENT = 14;
/** Marks after the name; an edited file has none, as in the web UI. */
const CHANGE_MARK: Record<string, string> = { A: "+", D: "−", R: "→" };
/** Where the open state of a file's comments is kept, beside the folders. */
const commentsKey = (path: string) => `comments:${path}`;

/**
 * The changed files as Azure DevOps shows them: nested folders, then the files,
 * with the comments of a file under it. J / K move through files, and Tab
 * reaches folder checkboxes, folder toggles, files and comments. A folder's
 * checkbox (or V on its row) marks every listed file under it, subfolders
 * included.
 */
export function PrDiffFileList({
  rows,
  selectedPath,
  isViewed,
  isNew,
  commentCount,
  threads,
  mentionNames,
  collapsedFolders,
  onToggleFolder,
  onSelect,
  onOpenThread,
  onToggleViewed,
  onSetViewed,
  query = "",
  candidatePath,
  searchHits,
}: {
  rows: FileTreeRow[];
  selectedPath: string | null;
  isViewed: (file: PrChangedFile) => boolean;
  isNew: (file: PrChangedFile) => boolean;
  commentCount: (file: PrChangedFile) => number;
  /** The threads to list under each file. */
  threads?: ReadonlyMap<string, PrThread[]>;
  mentionNames?: ReadonlyMap<string, string>;
  collapsedFolders?: ReadonlySet<string>;
  onToggleFolder?: (key: string) => void;
  onSelect: (file: PrChangedFile) => void;
  onOpenThread?: (thread: PrThread) => void;
  onToggleViewed: (file: PrChangedFile) => void;
  onSetViewed: (files: PrChangedFile[], viewed: boolean) => void;
  /** The text of the file filter, marked in the names. */
  query?: string;
  /** The match ↑ / ↓ in the filter box points at. */
  candidatePath?: string | null;
  /** Matches of the open PR search per file. */
  searchHits?: ReadonlyMap<string, { count: number }>;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const shown = openRows(rows, collapsedFolders);
  // Closing something else must not pull the list back to the open file.
  const selectedShown = shown.some((row) => row.kind === "file" && row.file.path === selectedPath);
  useEffect(() => {
    if (!selectedShown) return;
    listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [selectedPath, selectedShown]);
  useEffect(() => {
    if (candidatePath) listRef.current?.querySelector<HTMLElement>('[data-candidate="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [candidatePath]);
  const parsed = parseSearch(query);
  const files = orderedFiles(rows);

  return (
    <ul ref={listRef} aria-label="Changed files" className="py-1 text-sm">
      {shown.map((row) => {
        if (row.kind === "folder") {
          return (
            <FolderRow
              key={`d:${row.path}`}
              row={row}
              files={files.filter((file) => isUnder(file.path, row.path))}
              filtered={query !== ""}
              ranges={folderRanges(row.path, parsed)}
              closed={collapsedFolders?.has(row.path) ?? false}
              isViewed={isViewed}
              commentCount={commentCount}
              onToggle={() => onToggleFolder?.(row.path)}
              onSetViewed={onSetViewed}
            />
          );
        }
        const { file } = row;
        const match = parsed.terms.length ? matchFile(file, parsed) : null;
        const candidate = file.path === candidatePath;
        const hits = searchHits?.get(file.path)?.count;
        const selected = file.path === selectedPath;
        const viewed = isViewed(file);
        const change = changeLetter(file.changeType);
        const comments = commentCount(file);
        const listed = threads?.get(file.path) ?? [];
        const commentsOpen = listed.length > 0 && !collapsedFolders?.has(commentsKey(file.path));
        return [
          <li
            key={file.path}
            aria-level={row.depth + 1}
            data-candidate={candidate || undefined}
            className={`flex min-h-[26px] items-center gap-1.5 px-2 ${
              selected ? "bg-primary/15 shadow-[inset_3px_0_0_hsl(var(--primary))]" : "hover:bg-accent"
            } ${candidate ? "outline outline-2 -outline-offset-2 outline-ring" : ""}`}
          >
            <ViewedBox checked={viewed} label={`Viewed: ${file.path}`} tabIndex={-1} onClick={() => onToggleViewed(file)} />
            <span className="flex w-3 shrink-0" style={{ marginLeft: row.depth * INDENT }}>
              {listed.length > 0 ? (
                <button
                  type="button"
                  aria-expanded={commentsOpen}
                  aria-label={`Comments on ${file.path}`}
                  title={commentsOpen ? "Hide comments" : "Show comments"}
                  className={`text-muted-foreground hover:text-foreground ${FOCUS}`}
                  onClick={() => onToggleFolder?.(commentsKey(file.path))}
                >
                  <Chevron open={commentsOpen} />
                </button>
              ) : null}
            </span>
            <button
              type="button"
              aria-current={selected ? "true" : undefined}
              data-diff-file={file.path}
              className={`flex min-w-0 flex-1 items-center gap-1.5 text-left ${FOCUS}`}
              title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
              onClick={() => onSelect(file)}
            >
              <span className={`min-w-0 truncate text-[0.85rem] ${viewed ? "text-muted-foreground" : "text-foreground"}`}>
                <Highlighted text={row.name} ranges={match?.ranges ?? []} offset={file.path.length - row.name.length} />
                {match?.viaOriginal ? <span className="block truncate text-2xs text-muted-foreground">old: {file.originalPath}</span> : null}
                {row.depth === 0 && folderOf(file.path) ? (
                  <span className="ml-1.5 text-2xs text-muted-foreground">{folderOf(file.path)}</span>
                ) : null}
              </span>
              {CHANGE_MARK[change.letter] ? (
                <span role="img" aria-label={change.label} title={change.label}
                  className="shrink-0 rounded-full border border-input px-1.5 text-2xs leading-4 text-muted-foreground">
                  {CHANGE_MARK[change.letter]}
                </span>
              ) : null}
              <span className="ml-auto" />
              {hits ? (
                <span className="shrink-0 rounded bg-warning/35 px-1 text-2xs tabular-nums" title={`${hits} search matches`}>{hits}</span>
              ) : null}
              {isNew(file) ? (
                <span className="shrink-0 rounded bg-info/10 px-1 text-2xs font-medium text-info" title="Changed since your last review">
                  New
                </span>
              ) : null}
              {/* Also while the rows below show only resolved ones. */}
              {comments > 0 && !(commentsOpen && listed.some((thread) => !thread.isResolved)) ? <CommentCount count={comments} /> : null}
            </button>
          </li>,
          ...(commentsOpen ? listed : []).map((thread) => (
            <CommentRow key={`c:${thread.id}`} thread={thread} depth={row.depth + 1} names={mentionNames} onOpen={() => onOpenThread?.(thread)} />
          )),
        ];
      })}
    </ul>
  );
}

function FolderRow({ row, files, filtered, ranges, closed, isViewed, commentCount, onToggle, onSetViewed }: {
  row: Extract<FileTreeRow, { kind: "folder" }>;
  /** The listed files in it, at any depth. */
  files: PrChangedFile[];
  filtered: boolean;
  ranges: number[];
  closed: boolean;
  isViewed: (file: PrChangedFile) => boolean;
  commentCount: (file: PrChangedFile) => number;
  onToggle: () => void;
  onSetViewed: (files: PrChangedFile[], viewed: boolean) => void;
}) {
  const viewed = files.filter(isViewed).length;
  const allViewed = viewed === files.length;
  const toggleViewed = () => onSetViewed(files, !allViewed);
  const comments = closed ? files.reduce((sum, file) => sum + commentCount(file), 0) : 0;
  const scope = filtered ? `the ${files.length} listed file${files.length === 1 ? "" : "s"}` : "all files";
  return (
    <li
      aria-level={row.depth + 1}
      className="flex items-center gap-1.5 px-2 hover:bg-accent/60"
      onKeyDown={(event) => {
        if (event.key.toLowerCase() !== "v" || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        toggleViewed();
      }}
    >
      <ViewedBox
        checked={allViewed ? true : viewed > 0 ? "mixed" : false}
        label={`Viewed folder: ${row.path}`}
        title={`Mark ${scope} in this folder as viewed (V) · ${viewed} / ${files.length}`}
        onClick={toggleViewed}
      />
      <button
        type="button"
        aria-expanded={!closed}
        onClick={onToggle}
        style={{ marginLeft: row.depth * INDENT }}
        className={`flex h-6 min-w-0 flex-1 items-center gap-1.5 text-left text-[0.85rem] text-muted-foreground hover:text-foreground ${FOCUS}`}
      >
        <Chevron open={!closed} />
        <Folder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate" title={row.path}>
          <Highlighted text={row.name} ranges={ranges} offset={row.path.length - row.name.length} />
        </span>
        {closed ? <span className="shrink-0 text-2xs tabular-nums">{files.length}</span> : null}
        {comments > 0 ? <CommentCount count={comments} /> : null}
      </button>
    </li>
  );
}

function CommentRow({ thread, depth, names, onOpen }: {
  thread: PrThread;
  depth: number;
  names?: ReadonlyMap<string, string>;
  onOpen: () => void;
}) {
  const first = thread.comments.find((comment) => !comment.isSystem);
  const text = useMemo(() => commentLine(first?.content, names), [first?.content, names]);
  const label = `${first?.author ?? "Unknown"}: ${text}${thread.isResolved ? " (resolved)" : ""}`;
  return (
    // The 22px stand for the checkbox the other rows start with.
    <li aria-level={depth + 1} className="flex min-h-[26px] items-center px-2 hover:bg-accent">
      <button
        type="button"
        data-diff-thread={thread.id}
        aria-label={label}
        title={label}
        onClick={onOpen}
        style={{ marginLeft: 22 + depth * INDENT }}
        className={`flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs text-muted-foreground hover:text-foreground ${FOCUS}`}
      >
        <CommentAvatar name={first?.author} />
        <span className="min-w-0 truncate">{text}</span>
        {thread.isResolved ? <Check className="h-3 w-3 shrink-0 text-success" aria-hidden="true" /> : null}
      </button>
    </li>
  );
}

function ViewedBox({ checked, label, title, tabIndex, onClick }: {
  checked: boolean | "mixed";
  label: string;
  title?: string;
  tabIndex?: number;
  onClick: () => void;
}) {
  let mark: ReactNode = null;
  if (checked === "mixed") mark = <Minus className="h-3 w-3" aria-hidden="true" />;
  else if (checked) mark = <Check className="h-3 w-3" aria-hidden="true" />;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      title={title}
      tabIndex={tabIndex}
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${FOCUS} ${
        checked ? "border-success bg-success text-primary-foreground" : "border-input bg-field"
      }`}
      onClick={onClick}
    >
      {mark}
    </button>
  );
}

function Chevron({ open }: { open: boolean }) {
  const Icon = open ? ChevronDown : ChevronRight;
  return <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

function CommentCount({ count }: { count: number }) {
  return (
    <span className="flex shrink-0 items-center gap-0.5 text-2xs text-muted-foreground" title={`${count} active comment${count === 1 ? "" : "s"}`}>
      <MessageSquare className="h-3 w-3" aria-hidden="true" />
      {count}
    </span>
  );
}

function folderRanges(folder: string, query: ParsedSearch): number[] {
  const lower = folder.toLowerCase();
  return query.terms.flatMap((term) => {
    const at = lower.indexOf(term);
    return at < 0 ? [] : Array.from({ length: term.length }, (_, index) => at + index);
  });
}
