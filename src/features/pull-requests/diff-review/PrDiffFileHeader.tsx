import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ExternalLink, FolderSearch, Link, MessageSquarePlus, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { PrDiffNextFile } from "./PrDiffNextFile";
import { TailTruncate } from "./PrDiffToolbar";
import { changeLetter } from "./fileTree";
import { ReviewToolsMenu, type ReviewTool } from "./ReviewToolsMenu";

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

/** Width of everything in the bar but the path, with all buttons out. */
const BUTTONS_WIDTH = 960;
/** Width of one character of the path. */
const CHAR_WIDTH = 8;
/** Below this even the change type and the key hints give way to the path. */
const TIGHT_WIDTH = 760;

/**
 * How much the bar must give up so the path stays
 * readable: `compact` moves buttons into the ⋯ menu, `tight` drops labels too.
 */
function useBarSpace(pathLength: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    setWidth(bar.clientWidth);
    const observer = new ResizeObserver(() => setWidth(bar.clientWidth));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  return {
    ref,
    compact: width > 0 && width < BUTTONS_WIDTH + pathLength * CHAR_WIDTH,
    tight: width > 0 && width < TIGHT_WIDTH,
  };
}

/** The selected file's own bar above its diff. */
export function PrDiffFileHeader({
  file,
  stats,
  viewed,
  nextAction,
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
  svgMode = null,
  onSvgModeChange,
  titleBelow = false,
  onMenuClosed,
}: {
  file: PrChangedFile;
  stats: { added: number; removed: number } | null;
  viewed: boolean;
  nextAction: Omit<React.ComponentProps<typeof PrDiffNextFile>, "file" | "tight"> | null;
  onToggleViewed: () => void;
  fileUrl: string | null;
  link: { message: string | null; copy: (wholeFile: boolean) => void };
  listHidden: boolean;
  onToggleList: () => void;
  /** Where the cursor is among the changes; kept on the header for tests, not shown. */
  changePosition: { current: number; total: number; lineNumber?: number | null } | null;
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
  /** Textual SVG files: compared as images ("image") or XML lines ("source"); null otherwise. */
  svgMode?: "image" | "source" | null;
  onSvgModeChange?: (mode: "image" | "source") => void;
  /** All files: each file has its own heading below, so this bar leaves the name to it. */
  titleBelow?: boolean;
  /** The ⋯ menu closed without another place taking the focus. */
  onMenuClosed: () => void;
}) {
  const { ref, compact, tight } = useBarSpace(titleBelow ? 0 : file.path.length + (file.originalPath?.length ?? 0));
  const inMenu: (ReviewTool | false | null | undefined)[] = compact
    ? [
        !!counterpart && !!onOpenCounterpart && { label: "Switch between code and test", keys: "T", run: onOpenCounterpart },
        !!onOpenSearch && { label: "Find in file", keys: "Ctrl+F", run: onOpenSearch },
        !!onOpenGlobalSearch && { label: "Search in PR", keys: "Ctrl+Shift+F", run: onOpenGlobalSearch },
        !!onCommentFile && { label: "Comment file", keys: "Shift+C", run: onCommentFile },
        !!fileUrl && { label: "Copy link", keys: "L", run: () => link.copy(false) },
        !!fileUrl && { label: "Open in Azure DevOps", keys: "O", run: () => void openExternalUrl(fileUrl) },
      ]
    : [];
  const menu = inMenu.filter((tool): tool is ReviewTool => !!tool);
  const change = changeLetter(file.changeType);
  const position = changePosition
    ? `${changePosition.current} / ${changePosition.total}${changePosition.lineNumber ? ` · L${changePosition.lineNumber}` : ""}`
    : undefined;
  const ListIcon = listHidden ? PanelLeftOpen : PanelLeftClose;
  return (
    <div ref={ref} data-change-label={position} className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-2 text-sm">
      <button
        type="button"
        onClick={onToggleList}
        aria-label={listHidden ? "Show file list" : "Hide file list"}
        title={`${listHidden ? "Show" : "Hide"} file list (Ctrl+B)`}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <ListIcon className="h-4 w-4" aria-hidden="true" />
      </button>
      {titleBelow ? null : (
        <>
      {file.originalPath ? (
        <>
          <TailTruncate text={file.originalPath} className="shrink font-code text-muted-foreground line-through decoration-muted-foreground/50" />
          <span className="shrink-0 text-muted-foreground" aria-label="renamed to">→</span>
        </>
      ) : null}
      <TailTruncate text={file.path} className="min-w-[8ch] font-code font-medium" />
      {tight ? null : <span className="shrink-0 rounded bg-muted px-1.5 text-2xs font-medium text-muted-foreground">{change.label}</span>}
      {stats ? (
        <span className="shrink-0 text-xs tabular-nums">
          <span className="text-success">+{stats.added}</span> <span className="text-destructive">−{stats.removed}</span>
        </span>
      ) : null}
        </>
      )}
      <span className="flex-1" />
      {rendered != null ? (
        <Check checked={rendered} onChange={() => onToggleRendered?.()} title="Show the Markdown as it reads (G)">
          Rendered {tight ? null : <kbd className={kbd}>G</kbd>}
        </Check>
      ) : null}
      {svgMode != null ? (
        <div role="group" aria-label="SVG diff mode" className="inline-flex shrink-0 overflow-hidden rounded-md border border-input">
          {(["image", "source"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={svgMode === mode}
              onClick={() => onSvgModeChange?.(mode)}
              className={`h-7 px-2 text-xs ${
                svgMode === mode
                  ? "bg-primary/15 font-medium text-link"
                  : "bg-field text-muted-foreground hover:bg-accent"
              }`}
            >
              {mode === "image" ? "Image" : "Source"}
            </button>
          ))}
        </div>
      ) : null}
      {counterpart && !compact ? (
        <button
          type="button"
          onClick={onOpenCounterpart}
          title={`Switch to ${counterpart.path} (T)`}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-input bg-field px-2 text-xs hover:bg-accent"
        >
          Code ⇄ test <kbd className={kbd}>T</kbd>
        </button>
      ) : null}
      {onOpenSearch && !compact ? (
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
      {onOpenGlobalSearch && !compact ? (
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
      {onCommentFile && !compact ? (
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
        Viewed {tight ? null : <kbd className={kbd}>V</kbd>}
      </label>
      {nextAction && <PrDiffNextFile file={file} tight={tight} {...nextAction} />}
      <span role="status" className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{link.message}</span>
      {fileUrl && !compact ? (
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
      {fileUrl && !compact ? (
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
      {menu.length > 0 ? <ReviewToolsMenu more tools={menu} onClosed={onMenuClosed} /> : null}
    </div>
  );
}
