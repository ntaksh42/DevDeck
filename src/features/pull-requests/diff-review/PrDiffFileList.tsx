import { useEffect, useRef, type RefObject } from "react";
import { Check, ChevronDown, ChevronRight, Folder, MessageSquare, Minus } from "lucide-react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import type { FileFilter } from "./fileFilter";
import { changeLetter, GENERATED_FOLDER, isGenerated, orderedFiles, type FileTreeRow } from "./fileTree";
import { PaneSplitter } from "./PaneSplitter";
import { PrDiffFilterBar } from "./PrDiffFilterBar";
import { TailTruncate } from "./PrDiffToolbar";
import type { DiffStats } from "./diffModel";

const LETTER_CLASS: Record<string, string> = {
  A: "text-success",
  D: "text-destructive",
  R: "text-info",
  M: "text-warning",
};

/**
 * The changed files, grouped by collapsible folder. J / K move through files,
 * and Tab reaches folder checkboxes, folder toggles and files. A folder's
 * checkbox (or V on its row) marks every listed file under it, subfolders
 * included, as Azure DevOps does.
 */
export function PrDiffFileList({
  rows,
  selectedPath,
  isViewed,
  isNew,
  commentCount,
  fileStats,
  collapsedFolders,
  onToggleFolder,
  onSelect,
  onToggleViewed,
  onSetViewed,
  emptyText,
}: {
  rows: FileTreeRow[];
  selectedPath: string | null;
  isViewed: (file: PrChangedFile) => boolean;
  isNew: (file: PrChangedFile) => boolean;
  commentCount: (file: PrChangedFile) => number;
  fileStats?: ReadonlyMap<string, DiffStats>;
  collapsedFolders?: ReadonlySet<string>;
  onToggleFolder?: (folderPath: string) => void;
  onSelect: (file: PrChangedFile) => void;
  onToggleViewed: (file: PrChangedFile) => void;
  onSetViewed: (files: PrChangedFile[], viewed: boolean) => void;
  emptyText?: string;
}) {
  if (rows.length === 0 && emptyText) return <p className="px-3 py-2 text-sm text-muted-foreground">{emptyText}</p>;
  return <PrDiffFileListBody
    rows={rows}
    selectedPath={selectedPath}
    isViewed={isViewed}
    isNew={isNew}
    commentCount={commentCount}
    fileStats={fileStats}
    collapsedFolders={collapsedFolders}
    onToggleFolder={onToggleFolder}
    onSelect={onSelect}
    onToggleViewed={onToggleViewed}
    onSetViewed={onSetViewed}
  />;
}

function PrDiffFileListBody({
  rows,
  selectedPath,
  isViewed,
  isNew,
  commentCount,
  fileStats,
  collapsedFolders,
  onToggleFolder,
  onSelect,
  onToggleViewed,
  onSetViewed,
}: Omit<Parameters<typeof PrDiffFileList>[0], "emptyText">) {
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!selectedPath) return;
    listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [selectedPath, collapsedFolders]);

  // Group rows under their folder header so collapsing hides only that folder's files.
  const folderCounts = new Map<string, { files: number; comments: number }>();
  let currentFolder = "";
  for (const row of rows) {
    if (row.kind === "folder") {
      currentFolder = row.path;
      folderCounts.set(currentFolder, { files: 0, comments: 0 });
    } else if (currentFolder) {
      const entry = folderCounts.get(currentFolder);
      if (entry) {
        entry.files += 1;
        entry.comments += commentCount(row.file);
      }
    }
  }

  let activeFolder = "";
  return (
    <ul ref={listRef} aria-label="Changed files" className="py-1 text-sm">
      {rows.map((row) => {
        if (row.kind === "folder") {
          activeFolder = row.path;
          const isCollapsed = collapsedFolders?.has(row.path) ?? false;
          const counts = folderCounts.get(row.path);
          const under = orderedFiles(rows).filter((file) =>
            row.path === GENERATED_FOLDER
              ? isGenerated(file.path)
              : !isGenerated(file.path) && file.path.replace(/^\/+/, "").startsWith(`${row.path}/`),
          );
          const viewedUnder = under.filter(isViewed).length;
          const allViewed = viewedUnder === under.length;
          const toggleViewed = () => onSetViewed(under, !allViewed);
          return (
            <li
              key={`d:${row.path}`}
              className="flex items-center pl-2 pt-1"
              onKeyDown={(event) => {
                if (event.key.toLowerCase() !== "v" || event.ctrlKey || event.metaKey || event.altKey) return;
                event.preventDefault();
                event.stopPropagation();
                toggleViewed();
              }}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={allViewed ? true : viewedUnder > 0 ? "mixed" : false}
                aria-label={`Viewed folder: ${row.path}`}
                title={`Mark all files in this folder as viewed (V) · ${viewedUnder} / ${under.length}`}
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${
                  viewedUnder > 0 ? "border-success bg-success text-primary-foreground" : "border-input bg-field"
                }`}
                onClick={toggleViewed}
              >
                {allViewed ? <Check className="h-3 w-3" aria-hidden="true" /> : viewedUnder > 0 ? <Minus className="h-3 w-3" aria-hidden="true" /> : null}
              </button>
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() => onToggleFolder?.(row.path)}
                className="flex h-6 min-w-0 flex-1 items-center gap-1 px-1.5 text-left text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                <Folder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <TailTruncate text={row.path} className="flex-1" />
                {isCollapsed && counts ? (
                  <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                    {counts.files}
                    {counts.comments > 0 ? ` · ${counts.comments}💬` : ""}
                  </span>
                ) : null}
              </button>
            </li>
          );
        }
        if (activeFolder && collapsedFolders?.has(activeFolder)) return null;
        const { file } = row;
        const selected = file.path === selectedPath;
        const viewed = isViewed(file);
        const change = changeLetter(file.changeType);
        const comments = commentCount(file);
        const stat = fileStats?.get(file.path);
        return (
          <li
            key={file.path}
            className={`flex h-[26px] items-center gap-1.5 pl-5 pr-2 ${
              selected ? "bg-primary/15 shadow-[inset_3px_0_0_hsl(var(--primary))]" : "hover:bg-accent"
            }`}
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={viewed}
              aria-label={`Viewed: ${file.path}`}
              tabIndex={-1}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                viewed ? "border-success bg-success text-primary-foreground" : "border-input bg-field"
              }`}
              onClick={() => onToggleViewed(file)}
            >
              {viewed ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
            </button>
            <button
              type="button"
              aria-current={selected ? "true" : undefined}
              data-diff-file={file.path}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
              onClick={() => onSelect(file)}
            >
              <span className={`w-3 shrink-0 text-xs font-semibold ${LETTER_CLASS[change.letter]}`} title={change.label}>
                {change.letter}
              </span>
              <span
                className={`min-w-0 flex-1 truncate font-mono text-[0.85rem] ${viewed ? "text-muted-foreground" : "text-foreground"}`}
              >
                {row.name}
              </span>
              {stat && (stat.added > 0 || stat.removed > 0) ? (
                <span className="shrink-0 font-mono text-2xs tabular-nums">
                  {stat.added > 0 ? <span className="text-success">+{stat.added}</span> : null}
                  {stat.added > 0 && stat.removed > 0 ? " " : null}
                  {stat.removed > 0 ? <span className="text-destructive">−{stat.removed}</span> : null}
                </span>
              ) : null}
              {isNew(file) ? (
                <span className="shrink-0 rounded bg-info/10 px-1 text-2xs font-medium text-info" title="Changed since your last review">
                  New
                </span>
              ) : null}
              {comments > 0 ? (
                <span className="flex shrink-0 items-center gap-0.5 text-2xs text-muted-foreground" title={`${comments} active comments`}>
                  <MessageSquare className="h-3 w-3" aria-hidden="true" />
                  {comments}
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Left changed-files pane and its keyboard/drag resize splitter. */
export function PrDiffFileSidebar({
  hidden,
  width,
  maxWidth,
  onResize,
  fileFilter,
  onFilterChange,
  filterInputRef,
  listedCount,
  totalCount,
  onFilterSubmit,
  onFilterLeave,
  hasPreviousReview,
  tree,
  selectedPath,
  isViewed,
  isNew,
  commentCount,
  fileStats,
  collapsedFolders,
  onToggleFolder,
  onSelect,
  onToggleViewed,
  onSetViewed,
}: {
  hidden: boolean;
  width: number;
  maxWidth: number;
  onResize: (width: number) => void;
  fileFilter: FileFilter;
  onFilterChange: (next: FileFilter) => void;
  filterInputRef: RefObject<HTMLInputElement | null>;
  listedCount: number;
  totalCount: number;
  onFilterSubmit: () => void;
  onFilterLeave: () => void;
  hasPreviousReview: boolean;
  tree: FileTreeRow[];
  selectedPath: string | null;
  isViewed: (file: PrChangedFile) => boolean;
  isNew: (file: PrChangedFile) => boolean;
  commentCount: (file: PrChangedFile) => number;
  fileStats: ReadonlyMap<string, DiffStats>;
  collapsedFolders: ReadonlySet<string>;
  onToggleFolder: (folderPath: string) => void;
  onSelect: (file: PrChangedFile) => void;
  onToggleViewed: (file: PrChangedFile) => void;
  onSetViewed: (files: PrChangedFile[], viewed: boolean) => void;
}) {
  return (
    <>
      <section
        aria-label="Changed files"
        style={{ width }}
        className={`${hidden ? "hidden" : "flex"} shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane`}
      >
        <PrDiffFilterBar
          filter={fileFilter}
          onChange={onFilterChange}
          inputRef={filterInputRef}
          shown={listedCount}
          total={totalCount}
          onSubmit={onFilterSubmit}
          onLeave={onFilterLeave}
          compact={width < 280}
        />
        <div className="min-h-0 flex-1 overflow-auto">
          <PrDiffFileList
            rows={tree}
            selectedPath={selectedPath}
            isViewed={isViewed}
            isNew={isNew}
            commentCount={commentCount}
            fileStats={fileStats}
            collapsedFolders={collapsedFolders}
            onToggleFolder={onToggleFolder}
            emptyText={totalCount > 0 ? "No files match the filter." : undefined}
            onSelect={onSelect}
            onToggleViewed={onToggleViewed}
            onSetViewed={onSetViewed}
          />
        </div>
        {hasPreviousReview ? (
          <p className="border-t border-border px-2.5 py-1.5 text-2xs text-muted-foreground">New = changed since your last review</p>
        ) : null}
      </section>
      {hidden ? null : <PaneSplitter width={width} max={maxWidth} onResize={onResize} />}
    </>
  );
}
