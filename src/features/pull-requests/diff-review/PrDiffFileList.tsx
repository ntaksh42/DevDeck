import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLatestRef } from "@/lib/useLatestRef";
import { scrollGridRowIntoView, useVirtualRowWindow } from "@/lib/useGridVirtualizer";
import { Check, ChevronDown, ChevronRight, File, Folder, FolderOpen, MessageSquare, Minus } from "lucide-react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { useStableHandlers } from "@/lib/useStableHandlers";
import { changeLetter, filesByFolder, folderOf, openRows, type FileTreeRow } from "./fileTree";
import { Highlighted } from "./Highlighted";
import { matchFile, parseSearch, type ParsedSearch } from "./searchQuery";

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
const INDENT = 14;
const ROW_HEIGHT = 26;
/** Marks after the name; an edited file has none, as in the web UI. */
const CHANGE_MARK: Record<string, { mark: string; tone: string }> = {
  A: { mark: "+", tone: "border-success/40 text-success" },
  D: { mark: "−", tone: "border-destructive/40 text-destructive" },
  R: { mark: "→", tone: "border-info/40 text-info" },
};

/**
 * The changed files as Azure DevOps nests them: folders, then the files. A file
 * shows how many active comments it has; Ctrl+M finds the comments themselves.
 * J / K move through files, and Tab reaches folder checkboxes, folder toggles
 * and files. A folder's checkbox (or V on its row) marks every listed file
 * under it, subfolders included.
 */
export function PrDiffFileList({
  rows,
  selectedPath,
  isViewed,
  isNew,
  commentCount,
  collapsedFolders,
  onToggleFolder,
  onSelect,
  onToggleViewed,
  onSetViewed,
  query = "",
  narrowed = query !== "",
  candidatePath,
  searchHits,
  stats,
}: {
  rows: FileTreeRow[];
  selectedPath: string | null;
  isViewed: (file: PrChangedFile) => boolean;
  isNew: (file: PrChangedFile) => boolean;
  commentCount: (file: PrChangedFile) => number;
  collapsedFolders?: ReadonlySet<string>;
  onToggleFolder?: (key: string) => void;
  onSelect: (file: PrChangedFile) => void;
  onToggleViewed: (file: PrChangedFile) => void;
  onSetViewed: (files: PrChangedFile[], viewed: boolean) => void;
  /** The text of the file filter, marked in the names. */
  query?: string;
  /** A filter leaves files out, so a folder may hold more than it lists. */
  narrowed?: boolean;
  /** The match ↑ / ↓ in the filter box points at. */
  candidatePath?: string | null;
  /** Matches of the open PR search per file. */
  searchHits?: ReadonlyMap<string, { count: number }>;
  /** Added and removed lines of the files read so far. */
  stats?: ReadonlyMap<string, { added: number; removed: number }>;
}) {
  const parsed = useMemo(() => parseSearch(query), [query]);
  const shown = useMemo(() => openRows(rows, collapsedFolders), [rows, collapsedFolders]);
  // A match on the previous name adds a second line to a renamed file.
  const virtual = shown.length > 200 && !(parsed.terms.length && shown.some(row =>
    row.kind === "file" && row.file.originalPath && matchFile(row.file, parsed)?.viaOriginal));
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const listRef = useCallback((list: HTMLUListElement | null) => setScroller(list?.parentElement ?? null), []);
  const range = useVirtualRowWindow(virtual ? scroller : null, {
    rowCount: shown.length, rowHeight: ROW_HEIGHT, overscan: 16,
  });
  const first = virtual ? Math.min(range.firstRow, Math.max(0, shown.length - range.visibleRowCount - 16)) : 0;
  const last = virtual ? range.lastRow : shown.length;
  // Folding a different folder must not pull the list back to the selection.
  const selectedShown = shown.some(row => row.kind === "file" && row.file.path === selectedPath);
  const latest = useLatestRef({ shown, virtual, viewport: range.viewport });
  const reveal = useCallback((path: string, selector: string) => {
    if (!scroller) return;
    const { shown: rows, virtual: windowed, viewport } = latest.current;
    if (!windowed) {
      scroller.querySelector<HTMLElement>(selector)?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    const index = rows.findIndex(row => row.kind === "file" && row.file.path === path);
    if (index < 0) return;
    const top = index * ROW_HEIGHT;
    // The viewport is rounded down to a row. Leave one row at both edges
    // for rounding and list padding; only read live geometry near an edge.
    if (top >= viewport.scrollTop + ROW_HEIGHT && top + 2 * ROW_HEIGHT <= viewport.scrollTop + viewport.height) return;
    scrollGridRowIntoView(scroller, index, ROW_HEIGHT, rows.length);
  }, [scroller, latest]);
  const hidden = virtual && range.width === 0;
  // Once per selection: `hidden` is also true for a moment when the list grows past the limit.
  const revealed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!selectedPath || !selectedShown) revealed.current = null;
    else if (!hidden && scroller && revealed.current !== selectedPath) {
      revealed.current = selectedPath;
      reveal(selectedPath, '[aria-current="true"]');
    }
  }, [selectedPath, selectedShown, hidden, scroller, reveal]);
  useLayoutEffect(() => {
    if (!hidden && candidatePath) reveal(candidatePath, '[data-candidate="true"]');
  }, [candidatePath, hidden, reveal]);
  // Scrolling away removes the row that has focus, and the review only hears keys pressed inside it.
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement === document.body) scroller?.closest<HTMLElement>('[role="dialog"]')?.focus();
  });
  const handlers = useStableHandlers({ onSelect, onToggleViewed });
  const byFolder = useMemo(() => filesByFolder(rows), [rows]);

  return (
    <ul ref={listRef} onFocus={(event) => { focused.current = event.target; }} aria-label="Changed files" className="py-1 text-sm"
      style={virtual ? { minHeight: range.totalHeight, overflowAnchor: "none" } : undefined}>
      {first > 0 && <li aria-hidden="true" style={{ height: first * ROW_HEIGHT }} />}
      {shown.slice(first, last).map((row) => {
        if (row.kind === "folder") {
          return (
            <FolderRow
              key={`d:${row.path}`}
              row={row}
              files={byFolder.get(row.path) ?? []}
              filtered={narrowed}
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
        return (
          <FileRow
            key={file.path}
            file={file}
            name={row.name}
            depth={row.depth}
            selected={file.path === selectedPath}
            candidate={file.path === candidatePath}
            viewed={isViewed(file)}
            isNew={isNew(file)}
            query={parsed}
            hits={searchHits?.get(file.path)?.count}
            comments={commentCount(file)}
            added={stats?.get(file.path)?.added}
            removed={stats?.get(file.path)?.removed}
            {...handlers}
          />
        );
      })}
      {last < shown.length && <li aria-hidden="true" style={{ height: (shown.length - last) * ROW_HEIGHT }} />}
    </ul>
  );
}

/** Memoized: stepping to another file redraws only the row left and the row entered. */
const FileRow = memo(function FileRow({ file, name, depth, selected, candidate, viewed, isNew, query, hits, comments, added, removed, onSelect, onToggleViewed }: {
  file: PrChangedFile;
  name: string;
  depth: number;
  selected: boolean;
  candidate: boolean;
  viewed: boolean;
  isNew: boolean;
  query: ParsedSearch;
  hits: number | undefined;
  comments: number;
  /** Not set until the file has been read. */
  added: number | undefined;
  removed: number | undefined;
  onSelect: (file: PrChangedFile) => void;
  onToggleViewed: (file: PrChangedFile) => void;
}) {
  const match = query.terms.length ? matchFile(file, query) : null;
  const change = changeLetter(file.changeType);
  const changeMark = CHANGE_MARK[change.letter];
  return (
    <li
      aria-level={depth + 1}
      data-candidate={candidate || undefined}
      className={`flex min-h-[26px] items-center gap-1.5 px-2 ${
        selected ? "bg-primary/15 shadow-[inset_3px_0_0_hsl(var(--primary))]" : "hover:bg-accent"
      } ${candidate ? "outline outline-2 -outline-offset-2 outline-ring" : ""}`}
    >
      <ViewedBox checked={viewed} label={`Viewed: ${file.path}`} tabIndex={-1} onClick={() => onToggleViewed(file)} />
      {/* The width of a folder's chevron. */}
      <span className="w-3 shrink-0" style={{ marginLeft: depth * INDENT }} />
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        data-diff-file={file.path}
        className={`flex min-w-0 flex-1 items-center gap-1.5 text-left ${FOCUS}`}
        title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
        onClick={() => onSelect(file)}
      >
        {/* As wide as the folder icon, so names line up one step inside their folder. */}
        <File className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
        <span className={`min-w-0 truncate text-[0.85rem] ${viewed ? "text-muted-foreground" : "text-foreground"}`}>
          <Highlighted text={name} ranges={match?.ranges ?? []} offset={file.path.length - name.length} />
          {match?.viaOriginal ? <span className="block truncate text-2xs text-muted-foreground">old: {file.originalPath}</span> : null}
          {depth === 0 && folderOf(file.path) ? (
            <span className="ml-1.5 text-2xs text-muted-foreground">{folderOf(file.path)}</span>
          ) : null}
        </span>
        {changeMark ? (
          <span role="img" aria-label={change.label} title={change.label}
            className={`shrink-0 rounded-full border px-1.5 text-2xs leading-4 ${changeMark.tone}`}>
            {changeMark.mark}
          </span>
        ) : null}
        <span className="ml-auto" />
        {hits ? (
          <span className="shrink-0 rounded bg-warning/35 px-1 text-2xs tabular-nums" title={`${hits} search matches`}>{hits}</span>
        ) : null}
        {isNew ? (
          <span className="shrink-0 rounded bg-info/10 px-1 text-2xs font-medium text-info" title="Changed since your last review">
            New
          </span>
        ) : null}
        {comments > 0 ? <CommentCount count={comments} /> : null}
        {added || removed ? (
          <span role="img" aria-label={`${added ?? 0} added, ${removed ?? 0} removed`} className="flex shrink-0 gap-1 text-2xs tabular-nums">
            {added ? <span className="text-success">+{added}</span> : null}
            {removed ? <span className="text-destructive">−{removed}</span> : null}
          </span>
        ) : null}
      </button>
    </li>
  );
});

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
  const FolderIcon = closed ? Folder : FolderOpen;
  const toggleViewed = () => onSetViewed(files, !allViewed);
  const comments = closed ? files.reduce((sum, file) => sum + commentCount(file), 0) : 0;
  const scope = filtered ? `the ${files.length} listed file${files.length === 1 ? "" : "s"}` : "all files";
  return (
    <li
      aria-level={row.depth + 1}
      className="flex min-h-[26px] items-center gap-1.5 px-2 hover:bg-accent"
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
        className={`flex h-6 min-w-0 flex-1 items-center gap-1.5 text-left text-[0.85rem] text-foreground ${FOCUS}`}
      >
        <Chevron open={!closed} />
        <FolderIcon className="h-3.5 w-3.5 shrink-0 fill-folder/40 text-folder" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-semibold" title={row.path}>
          <Highlighted text={row.name} ranges={ranges} offset={row.path.length - row.name.length} />
        </span>
        {closed ? <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">{files.length}</span> : null}
        {comments > 0 ? <CommentCount count={comments} /> : null}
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
  let tone = "border-input bg-field";
  // Partly viewed is only outlined, so the fill always means "done".
  if (checked === "mixed") tone = "border-success bg-field text-success";
  else if (checked) tone = "border-success bg-success text-primary-foreground";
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
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${FOCUS} ${tone}`}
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
