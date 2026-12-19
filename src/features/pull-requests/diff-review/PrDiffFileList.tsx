import { Check, ChevronDown, ChevronRight, Folder, MessageSquare, Minus } from "lucide-react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { changeLetter, orderedFiles, type FileTreeRow } from "./fileTree";
import { TailTruncate } from "./PrDiffToolbar";
import type { FileDiffStat } from "./usePrDiffData";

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
  fileStats?: ReadonlyMap<string, FileDiffStat>;
  collapsedFolders?: ReadonlySet<string>;
  onToggleFolder?: (folderPath: string) => void;
  onSelect: (file: PrChangedFile) => void;
  onToggleViewed: (file: PrChangedFile) => void;
  onSetViewed: (files: PrChangedFile[], viewed: boolean) => void;
  emptyText?: string;
}) {
  if (rows.length === 0 && emptyText) return <p className="px-3 py-2 text-sm text-muted-foreground">{emptyText}</p>;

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
    <ul aria-label="Changed files" className="py-1 text-sm">
      {rows.map((row) => {
        if (row.kind === "folder") {
          activeFolder = row.path;
          const isCollapsed = collapsedFolders?.has(row.path) ?? false;
          const counts = folderCounts.get(row.path);
          const under = orderedFiles(rows).filter((file) => file.path.replace(/^\/+/, "").startsWith(`${row.path}/`));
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
