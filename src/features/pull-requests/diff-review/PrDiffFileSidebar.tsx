import { PanelsTopLeft } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { useStableHandlers } from "@/lib/useStableHandlers";
import { EMPTY_FILE_FILTER, filterConditions, type FileFilter } from "./fileFilter";
import { orderedFiles } from "./fileTree";
import { PaneSplitter } from "./PaneSplitter";
import { PrDiffFileList } from "./PrDiffFileList";
import { PrDiffFilterBar } from "./PrDiffFilterBar";

/**
 * Left changed-files pane and its keyboard/drag resize splitter. The review
 * renders on every cursor move; the pane is drawn again only when the data it
 * shows changes. What it calls while drawing (isViewed, isNew, commentCount)
 * must therefore change identity with that data.
 */
export function PrDiffFileSidebar(props: SidebarProps) {
  const { onResize, onFilterChange, onFilterSubmit, onFilterLeave, onSearchCode, onSelect, onToggleViewed, onSetViewed } = props;
  const handlers = useStableHandlers({
    onResize, onFilterChange, onFilterSubmit, onFilterLeave, onSearchCode, onSelect, onToggleViewed, onSetViewed,
    onToggleFolder: (key: string) => props.onToggleFolder?.(key),
  });
  return <SidebarPane {...props} {...handlers} />;
}

type SidebarProps = Omit<ComponentProps<typeof PrDiffFileList>, "rows" | "query" | "candidatePath"> & {
  onGeneral?: () => void;
  generalOpen?: boolean;
  generalCount?: number;
  tree: ComponentProps<typeof PrDiffFileList>["rows"];
  hidden: boolean;
  width: number;
  maxWidth: number;
  onResize: (width: number) => void;
  fileFilter: FileFilter;
  onFilterChange: (next: FileFilter) => void;
  filterInputRef: RefObject<HTMLInputElement | null>;
  listedCount: number;
  totalCount: number;
  /** Open this file and hand focus back to the review. */
  onFilterSubmit: (path: string | undefined) => void;
  onFilterLeave: () => void;
  onSearchCode: (query: string) => void;
  hasPreviousReview: boolean;
  /** Why the New filter cannot be applied, or null when it can. */
  newUnavailable: string | null;
};

const SidebarPane = memo(function SidebarPane({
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
  onSearchCode,
  hasPreviousReview,
  newUnavailable,
  onGeneral, generalOpen, generalCount,
  ...list
}: SidebarProps) {
  const { tree, ...rest } = list;
  const paneRef = useRef<HTMLElement>(null);
  // Hiding the list with the focus in it, or on its splitter, would leave the keys without a target.
  useLayoutEffect(() => {
    const focus = document.activeElement;
    if (hidden && (focus === document.body || paneRef.current?.contains(focus))) onFilterLeave();
  }, [hidden, onFilterLeave]);
  const files = orderedFiles(tree);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [fileFilter.query]);
  const candidate = files.find((file) => file.path === picked)?.path ?? null;
  const move = (step: 1 | -1) => {
    const at = files.findIndex((file) => file.path === candidate);
    const next = at < 0 ? (step === 1 ? 0 : files.length - 1) : (at + step + files.length) % files.length;
    setPicked(files[next]?.path ?? null);
  };
  const conditions = filterConditions({ ...fileFilter, newOnly: fileFilter.newOnly && !newUnavailable });
  const outside = rest.selectedPath && totalCount > 0 && !files.some((file) => file.path === rest.selectedPath)
    ? rest.selectedPath.slice(rest.selectedPath.lastIndexOf("/") + 1) : null;
  const action = "rounded border border-input bg-field px-2 py-0.5 text-xs hover:bg-accent";

  return (
    <>
      <section
        ref={paneRef}
        aria-label="Changed files"
        style={{ width }}
        className={`${hidden ? "hidden" : "flex"} shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane`}
      >
        {onGeneral && (
          <button type="button" aria-keyshortcuts="Alt+O" aria-current={generalOpen || undefined} onClick={onGeneral}
            onKeyDown={event => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
            className={`flex shrink-0 items-center justify-between border-b border-border px-3 py-1 text-sm hover:bg-accent ${generalOpen ? "bg-accent font-semibold" : ""}`}>
            <span className="flex items-center gap-2 font-semibold"><PanelsTopLeft size={15}/>Overview<kbd className="rounded border border-border px-1 text-2xs font-normal text-muted-foreground">Alt+O</kbd></span><span className="text-xs text-muted-foreground">{generalCount}</span>
          </button>
        )}
        <PrDiffFilterBar
          filter={fileFilter}
          onChange={onFilterChange}
          inputRef={filterInputRef}
          shown={listedCount}
          total={totalCount}
          onSubmit={() => onFilterSubmit(candidate ?? files[0]?.path)}
          onLeave={onFilterLeave}
          onMove={move}
        />
        <div className="min-h-0 flex-1 overflow-auto">
          {totalCount > 0 && files.length === 0 ? (
            <div role="status" aria-label="No matching files" className="space-y-2 px-3 py-2 text-sm text-muted-foreground">
              <p>No files match the filter.</p>
              <p className="text-xs">{conditions.join(" · ")} — {totalCount} files in this pull request</p>
              <div className="flex flex-wrap gap-1">
                <button type="button" className={action}
                  onClick={() => onFilterChange({ ...EMPTY_FILE_FILTER, comments: fileFilter.comments })}>Clear filters</button>
                {fileFilter.query.trim() ? (
                  <button type="button" className={`${action} text-link`} onClick={() => onSearchCode(fileFilter.query.trim())}>Search in code</button>
                ) : null}
              </div>
            </div>
          ) : (
            <PrDiffFileList {...rest} rows={tree} query={fileFilter.query.trim()} narrowed={conditions.length > 0} candidatePath={candidate} />
          )}
        </div>
        {outside ? (
          <p className="border-t border-border px-2.5 py-1.5 text-2xs text-muted-foreground">The open file {outside} is outside the filter.</p>
        ) : null}
        {fileFilter.newOnly && newUnavailable ? (
          <p role="status" className="border-t border-border px-2.5 py-1.5 text-2xs text-muted-foreground">New is not applied: {newUnavailable}.</p>
        ) : hasPreviousReview ? (
          <p className="border-t border-border px-2.5 py-1.5 text-2xs text-muted-foreground">New = changed since your last review</p>
        ) : null}
      </section>
      {hidden ? null : <PaneSplitter width={width} max={maxWidth} onResize={onResize} />}
    </>
  );
});
