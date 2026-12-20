import type { ReactNode } from "react";
import { ExternalLink, FolderSearch, Link, MessageSquarePlus, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { ToggleButton } from "./PrDiffChrome";
import { CommentFilterSelect } from "./PrDiffFilterBar";
import { changeLetter } from "./fileTree";
import type { ReviewPrefs } from "./reviewPrefs";

const kbd = "rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-muted-foreground";

function Check({
  checked,
  disabled,
  onChange,
  title,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <label className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap ${disabled ? "opacity-50" : ""}`} title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      {children}
    </label>
  );
}

/** The bar under the header: view settings on the left, Viewed progress on the right. */
export function PrDiffToolbar({
  prefs,
  setPref,
  since,
  rangeSlot,
  viewedCount,
  fileCount,
  actionError,
  toolsSlot,
}: {
  prefs: ReviewPrefs;
  setPref: <K extends keyof ReviewPrefs>(key: K, value: ReviewPrefs[K]) => void;
  since: { available: boolean; pressed: boolean; count: number; toggle: () => void };
  rangeSlot?: ReactNode;
  viewedCount: number;
  fileCount: number;
  actionError: string | null;
  toolsSlot?: ReactNode;
}) {
  const percent = fileCount ? Math.round((viewedCount / fileCount) * 100) : 0;
  return (
    <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted/50 px-3 py-1 text-sm">
      {rangeSlot}
      {since.available ? (
        <ToggleButton pressed={since.pressed} onClick={since.toggle}>
          Since your last review · {since.count} {since.count === 1 ? "file" : "files"}
        </ToggleButton>
      ) : null}
      <div role="group" aria-label="Diff layout" className="flex shrink-0 overflow-hidden rounded-md border border-input">
        {[
          { split: false, label: "Unified" },
          { split: true, label: "Split" },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={prefs.split === option.split}
            title={`${option.label} view (S toggles)`}
            onClick={() => setPref("split", option.split)}
            className={`h-7 px-2.5 text-sm ${
              prefs.split === option.split ? "bg-primary/15 font-medium text-link" : "bg-field text-muted-foreground hover:bg-accent"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <Check checked={prefs.allFiles} onChange={(v) => setPref("allFiles", v)} title="Every changed file one under another (A)">
        All files <kbd className={kbd}>A</kbd>
      </Check>
      <CommentFilterSelect value={prefs.comments} onChange={(comments) => setPref("comments", comments)} />
      <Check checked={prefs.fullFile && !prefs.allFiles} disabled={prefs.allFiles} onChange={(v) => setPref("fullFile", v)} title="Show every line of the file, not only the changes (F)">
        Full file <kbd className={kbd}>F</kbd>
      </Check>
      <Check
        checked={prefs.wrapLines || prefs.split}
        disabled={prefs.split}
        onChange={(v) => setPref("wrapLines", v)}
        title={prefs.split ? "Split view always wraps long lines" : "Wrap long lines instead of scrolling sideways"}
      >
        Wrap lines
      </Check>
      <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap" title="Which whitespace changes to leave out (W switches)">
        Whitespace
        <select
          value={String(prefs.ignoreWhitespace)}
          onChange={(event) => setPref("ignoreWhitespace", event.target.value === "all" ? "all" : event.target.value === "true")}
          className="h-7 rounded-md border border-input bg-field px-1.5 text-xs"
        >
          <option value="false">Show all</option>
          <option value="true">Ignore at line ends</option>
          <option value="all">Ignore everywhere</option>
        </select>
        <kbd className={kbd}>W</kbd>
      </label>
      {toolsSlot}
      <span className="flex-1" />
      {actionError ? <span className="min-w-0 truncate text-xs text-destructive">{actionError}</span> : null}
      <span className="shrink-0 whitespace-nowrap text-muted-foreground" title={`${percent}% of files viewed`}>
        Viewed <strong className="font-semibold tabular-nums text-foreground">{viewedCount} / {fileCount}</strong>
      </span>
      <span
        role="progressbar"
        aria-label="Files viewed"
        aria-valuenow={viewedCount}
        aria-valuemin={0}
        aria-valuemax={fileCount}
        className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-border"
      >
        <span className="block h-full bg-success transition-[width]" style={{ width: `${percent}%` }} />
      </span>
    </div>
  );
}

/** Path text that, when too long, drops the start and keeps the file name in view. */
export function TailTruncate({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={`min-w-0 truncate [direction:rtl] text-left ${className}`} title={text}>
      {`\u200E${text}\u200E`}
    </span>
  );
}

/** The selected file's own bar above its diff. */
export function PrDiffFileHeader({
  file,
  stats,
  viewed,
  onToggleViewed,
  fileUrl,
  link,
  listHidden,
  onToggleList,
  changePosition,
  onCommentFile,
  onCommentSelection,
  onOpenSearch,
  onOpenGlobalSearch,
  counterpart,
  onOpenCounterpart,
  rendered = null,
  onToggleRendered,
}: {
  file: PrChangedFile;
  stats: { added: number; removed: number } | null;
  viewed: boolean;
  onToggleViewed: () => void;
  fileUrl: string | null;
  link: { message: string | null; copy: (wholeFile: boolean) => void };
  listHidden: boolean;
  onToggleList: () => void;
  changePosition: { current: number; total: number; declaration: string | null; lineNumber?: number | null } | null;
  onCommentFile?: () => void;
  onCommentSelection?: () => void;
  onOpenSearch?: () => void;
  onOpenGlobalSearch?: () => void;
  /** The file's test, or what it tests, when that is in the pull request too. */
  counterpart?: PrChangedFile | null;
  onOpenCounterpart?: () => void;
  /** Markdown files: shown as they read (true) or as source (false); null for other files. */
  rendered?: boolean | null;
  onToggleRendered?: () => void;
}) {
  const change = changeLetter(file.changeType);
  const ListIcon = listHidden ? PanelLeftOpen : PanelLeftClose;
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-2 text-sm">
      <button
        type="button"
        onClick={onToggleList}
        aria-label={listHidden ? "Show file list" : "Hide file list"}
        title={`${listHidden ? "Show" : "Hide"} file list (Ctrl+B / \\)`}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <ListIcon className="h-4 w-4" aria-hidden="true" />
      </button>
      {file.originalPath ? (
        <>
          <TailTruncate text={file.originalPath} className="shrink font-mono text-muted-foreground line-through decoration-muted-foreground/50" />
          <span className="shrink-0 text-muted-foreground" aria-label="renamed to">→</span>
        </>
      ) : null}
      <TailTruncate text={file.path} className="font-mono font-medium" />
      <span className="shrink-0 rounded bg-muted px-1.5 text-2xs font-medium text-muted-foreground">{change.label}</span>
      {stats ? (
        <span className="shrink-0 text-xs tabular-nums">
          <span className="text-success">+{stats.added}</span> <span className="text-destructive">−{stats.removed}</span>
        </span>
      ) : null}
      {changePosition ? (
        <span className="flex min-w-0 max-w-[24ch] items-center gap-1 overflow-hidden font-mono text-xs">
          <span className="truncate font-semibold" title={changePosition.declaration ?? undefined}>
            {changePosition.declaration?.match(/([\w$]+)\s*\(/)?.[1] ?? changePosition.declaration}
          </span>
          {changePosition.lineNumber && <span className="text-muted-foreground">L{changePosition.lineNumber}</span>}
        </span>
      ) : null}
      <span className="flex-1" />
      {rendered != null ? (
        <Check checked={rendered} onChange={() => onToggleRendered?.()} title="Show the Markdown as it reads (G)">
          Rendered <kbd className={kbd}>G</kbd>
        </Check>
      ) : null}
      {counterpart ? (
        <button
          type="button"
          onClick={onOpenCounterpart}
          title={`Switch to ${counterpart.path} (T)`}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-input bg-field px-2 text-xs hover:bg-accent"
        >
          Code ⇄ test <kbd className={kbd}>T</kbd>
        </button>
      ) : null}
      {onOpenSearch ? (
        <button
          type="button"
          onClick={onOpenSearch}
          title="Find in file (Ctrl+F)"
          aria-label="Find in file"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
      {onOpenGlobalSearch ? (
        <button
          type="button"
          onClick={onOpenGlobalSearch}
          title="Search across changed files (Ctrl+Shift+F)"
          aria-label="Search in PR"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
      {onCommentSelection ? (
        <button
          type="button"
          onClick={onCommentSelection}
          title="Comment on the selected text range (C)"
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-primary bg-primary/15 px-2 text-xs font-medium text-link hover:bg-primary/25"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
          Comment selection <kbd className={kbd}>C</kbd>
        </button>
      ) : null}
      {onCommentFile ? (
        <button
          type="button"
          onClick={onCommentFile}
          title="Add a comment on this file (Shift+C)"
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-input bg-field px-2 text-xs hover:bg-accent"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden xl:inline">Comment file</span>
        </button>
      ) : null}
      <label
        className="flex shrink-0 items-center gap-1.5 whitespace-nowrap"
        title="Toggle viewed (V) · Mark viewed and open next unviewed (Shift+V)"
      >
        <input type="checkbox" checked={viewed} onChange={onToggleViewed} />
        Viewed <kbd className={kbd}>V</kbd>
      </label>
      <span role="status" className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{link.message}</span>
      {fileUrl ? (
        <button
          type="button"
          onClick={(event) => link.copy(event.shiftKey)}
          title="Copy link to the selected lines (L) · to the file (Shift+L)"
          aria-label="Copy link"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Link className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
      {fileUrl ? (
        <button
          type="button"
          onClick={() => void openExternalUrl(fileUrl)}
          title="Open this file in Azure DevOps (O)"
          aria-label="Open in Azure DevOps"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
