import { Check, Folder, MessageSquare } from "lucide-react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { changeLetter, type FileTreeRow } from "./fileTree";

const LETTER_CLASS: Record<string, string> = {
  A: "text-success",
  D: "text-destructive",
  R: "text-info",
  M: "text-warning",
};

/**
 * The changed files, grouped by folder. A plain list of buttons: the review's
 * J / K move through it, and Tab reaches it as well.
 */
export function PrDiffFileList({
  rows,
  selectedPath,
  isViewed,
  isNew,
  commentCount,
  onSelect,
  onToggleViewed,
  emptyText,
}: {
  rows: FileTreeRow[];
  selectedPath: string | null;
  isViewed: (file: PrChangedFile) => boolean;
  isNew: (file: PrChangedFile) => boolean;
  commentCount: (file: PrChangedFile) => number;
  onSelect: (file: PrChangedFile) => void;
  onToggleViewed: (file: PrChangedFile) => void;
  emptyText?: string;
}) {
  if (rows.length === 0 && emptyText) return <p className="px-3 py-2 text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul aria-label="Changed files" className="py-1 text-sm">
      {rows.map((row) => {
        if (row.kind === "folder") {
          return (
            <li
              key={`d:${row.path}`}
              className="flex h-7 items-center gap-1.5 truncate px-2.5 pt-1 text-xs text-muted-foreground"
              title={row.path}
            >
              <Folder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{row.path}</span>
            </li>
          );
        }
        const { file } = row;
        const selected = file.path === selectedPath;
        const viewed = isViewed(file);
        const change = changeLetter(file.changeType);
        const comments = commentCount(file);
        return (
          <li
            key={file.path}
            className={`flex h-8 items-center gap-1.5 pl-5 pr-2 ${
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
