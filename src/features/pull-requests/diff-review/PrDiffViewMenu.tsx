import { handlePreviewZoomKey } from "@/lib/usePreviewZoom";
import { toggleKeyHints, useKeyHintsEnabled } from "@/lib/keyHints";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, SlidersHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import type { WhitespaceMode } from "./diffModel";
import { COMMENT_FILTERS } from "./fileFilter";
import {
  CODE_LINE_HEIGHT_STEPS,
  DEFAULT_CODE_FONT_SIZE,
  DEFAULT_CODE_LINE_HEIGHT,
  DEFAULT_DIFF_ZOOM,
  MAX_CODE_FONT_SIZE,
  MAX_DIFF_ZOOM,
  MIN_CODE_FONT_SIZE,
  MIN_DIFF_ZOOM,
  stepCodeLineHeight,
  type ReviewPrefs,
} from "./reviewPrefs";
import { stepDiffZoom } from "./useDiffZoom";

const kbd = "ml-auto rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-muted-foreground";

const WHITESPACE_OPTIONS: { value: WhitespaceMode; label: string }[] = [
  { value: false, label: "Show all" },
  { value: true, label: "Ignore at line ends" },
  { value: "all", label: "Ignore everywhere" },
];

/** Counts how many display settings differ from the defaults so the trigger reflects active tweaks. */
export function activeViewOptionCount(prefs: ReviewPrefs): number {
  let count = 0;
  if (prefs.allFiles) count += 1;
  if (!prefs.fullFile && !prefs.allFiles) count += 1;
  if (prefs.wrapLines) count += 1;
  if (prefs.foldComments) count += 1;
  if (prefs.ignoreWhitespace !== false) count += 1;
  if (prefs.zoom !== DEFAULT_DIFF_ZOOM) count += 1;
  if (prefs.codeFontSize !== DEFAULT_CODE_FONT_SIZE) count += 1;
  if (prefs.codeLineHeight !== DEFAULT_CODE_LINE_HEIGHT) count += 1;
  return count;
}

/**
 * Display-option popover for the diff toolbar (All files, Full file, Wrap lines,
 * Fold comments, Key hints, Whitespace). Keeps the toolbar on one calm row while preserving keyboard access:
 * ArrowUp/ArrowDown/Home/End move, Enter/Space toggle, Esc/Tab return focus to View.
 */
export function PrDiffViewMenu({
  prefs,
  setPref,
  closedCount = 0,
}: {
  prefs: ReviewPrefs;
  /** Closed (resolved) threads in the pull request. */
  closedCount?: number;
  setPref: <K extends keyof ReviewPrefs>(key: K, value: ReviewPrefs[K]) => void;
}) {
  const keyHints = useKeyHintsEnabled();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeCount = activeViewOptionCount(prefs);

  const items = (root: HTMLDivElement) =>
    [...root.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]:not(:disabled), [role="menuitemradio"]:not(:disabled), [role="menuitem"]:not(:disabled)')];

  useEffect(() => {
    if (!open) return;
    items(rootRef.current!)[0]?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function closeAndFocusTrigger() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) {
      if (event.key === "ArrowDown" && event.target === triggerRef.current) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(true);
      }
      return;
    }
    event.stopPropagation();
    if (handlePreviewZoomKey(event, {
      zoomIn: () => setPref("zoom", stepDiffZoom(prefs.zoom, 1)),
      zoomOut: () => setPref("zoom", stepDiffZoom(prefs.zoom, -1)),
      resetZoom: () => setPref("zoom", DEFAULT_DIFF_ZOOM),
    })) return;
    const list = items(event.currentTarget);
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const target = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[event.key];
    if (target != null && list.length > 0) {
      event.preventDefault();
      list[(target + list.length) % list.length]?.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      closeAndFocusTrigger();
    }
  }

  const summaryParts: string[] = [];
  if (prefs.allFiles) summaryParts.push("All files");
  if (!prefs.fullFile && !prefs.allFiles) summaryParts.push("Changes only");
  if (prefs.wrapLines) summaryParts.push("Wrap lines");
  if (prefs.foldComments) summaryParts.push("Comments folded");
  if (prefs.ignoreWhitespace === true) summaryParts.push("Trim EOL whitespace");
  if (prefs.ignoreWhitespace === "all") summaryParts.push("Ignore whitespace");
  if (prefs.zoom !== DEFAULT_DIFF_ZOOM) summaryParts.push(`Zoom ${Math.round(prefs.zoom * 100)}%`);
  if (prefs.codeFontSize !== DEFAULT_CODE_FONT_SIZE) summaryParts.push(`Code ${prefs.codeFontSize}px`);
  if (prefs.codeLineHeight !== DEFAULT_CODE_LINE_HEIGHT) summaryParts.push(`Line height ${prefs.codeLineHeight}`);
  const triggerTitle = summaryParts.length
    ? `View options · ${summaryParts.join(", ")}`
    : "View options (All files, Full file, Wrap lines, Fold comments, Whitespace, Zoom)";

  const rowClass =
    "flex h-7 w-full items-center gap-2 rounded-sm px-2 text-left text-xs hover:bg-accent focus:bg-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div ref={rootRef} className="relative shrink-0" onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={triggerTitle}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm ${
          activeCount > 0
            ? "bg-primary/10 font-medium text-link hover:bg-primary/15"
            : "hover:bg-accent"
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        <span>View</span>
        {activeCount > 0 ? (
          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary/20 px-1 text-2xs font-semibold tabular-nums text-link">
            {activeCount}
          </span>
        ) : null}
        <ChevronDown className="h-3.5 w-3.5 opacity-70 max-xl:hidden" aria-hidden="true" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="View options"
          className="absolute left-0 top-full z-50 mt-1 w-64 rounded-md border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
        >
          <div className="px-2 pb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Display
          </div>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={prefs.allFiles}
            tabIndex={-1}
            title="Every changed file one under another (A)"
            onClick={() => setPref("allFiles", !prefs.allFiles)}
            className={rowClass}
          >
            <CheckMark checked={prefs.allFiles} />
            <span>All files</span>
            <kbd className={kbd}>A</kbd>
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={prefs.fullFile && !prefs.allFiles}
            disabled={prefs.allFiles}
            tabIndex={-1}
            title="Show every line of the file, not only the changes (F)"
            onClick={() => setPref("fullFile", !prefs.fullFile)}
            className={rowClass}
          >
            <CheckMark checked={prefs.fullFile && !prefs.allFiles} />
            <span>Full file</span>
            <kbd className={kbd}>F</kbd>
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={prefs.wrapLines}
            tabIndex={-1}
            title="Wrap long lines instead of scrolling sideways"
            onClick={() => setPref("wrapLines", !prefs.wrapLines)}
            className={rowClass}
          >
            <CheckMark checked={prefs.wrapLines} />
            <span>Wrap lines</span>
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={prefs.foldComments}
            tabIndex={-1}
            title="Show every comment on one line (Z)"
            onClick={() => setPref("foldComments", !prefs.foldComments)}
            className={rowClass}
          >
            <CheckMark checked={prefs.foldComments} />
            <span>Fold comments</span>
            <kbd className={kbd}>Z</kbd>
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={keyHints}
            tabIndex={-1}
            title="Show the most used keys at the bottom (?)"
            onClick={toggleKeyHints}
            className={rowClass}
          >
            <CheckMark checked={keyHints} />
            <span>Key hints</span>
            <kbd className={kbd}>?</kbd>
          </button>
          <div className="my-1 border-t border-border" />
          <div className="flex items-center px-2 pb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground" title="Show or hide closed comments (Q)">
            <span>Comments{closedCount > 0 ? ` · ${closedCount} closed` : ""}</span>
            <kbd className={kbd}>Q</kbd>
          </div>
          {COMMENT_FILTERS.map((option) => {
            const checked = prefs.comments === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                onClick={() => setPref("comments", option.value)}
                className={rowClass}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                    checked ? "border-primary bg-primary/15" : "border-input bg-field"
                  }`}
                >
                  {checked ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
                </span>
                <span>{option.label}</span>
              </button>
            );
          })}
          <div className="my-1 border-t border-border" />
          <div className="flex items-center px-2 pb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span>Whitespace</span>
            <kbd className={kbd}>W</kbd>
          </div>
          {WHITESPACE_OPTIONS.map((option) => {
            const checked = prefs.ignoreWhitespace === option.value;
            return (
              <button
                key={String(option.value)}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                onClick={() => setPref("ignoreWhitespace", option.value)}
                className={rowClass}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                    checked ? "border-primary bg-primary/15" : "border-input bg-field"
                  }`}
                >
                  {checked ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
                </span>
                <span>{option.label}</span>
              </button>
            );
          })}
          <div className="my-1 border-t border-border" />
          <div className="flex items-center px-2 pb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span>Zoom</span>
            <kbd className={kbd}>Ctrl+Scroll</kbd>
          </div>
          <div className="flex items-center gap-1 px-1 pb-0.5">
            <button
              type="button"
              role="menuitem"
              aria-disabled={prefs.zoom <= MIN_DIFF_ZOOM || undefined}
              tabIndex={-1}
              aria-label="Zoom out diff"
              title="Zoom out diff (Ctrl+-)"
              onClick={() => { if (prefs.zoom > MIN_DIFF_ZOOM) setPref("zoom", stepDiffZoom(prefs.zoom, -1)); }}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-sm hover:bg-accent focus:bg-accent focus:outline-none ${prefs.zoom <= MIN_DIFF_ZOOM ? "cursor-not-allowed opacity-40" : ""}`}
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-label="Reset diff zoom"
              title="Reset diff zoom (Ctrl+0)"
              onClick={() => setPref("zoom", DEFAULT_DIFF_ZOOM)}
              className={`inline-flex h-7 flex-1 items-center justify-center rounded-sm text-xs tabular-nums hover:bg-accent focus:bg-accent focus:outline-none ${
                prefs.zoom !== DEFAULT_DIFF_ZOOM ? "font-semibold text-link" : "text-muted-foreground"
              }`}
            >
              {Math.round(prefs.zoom * 100)}%
            </button>
            <button
              type="button"
              role="menuitem"
              aria-disabled={prefs.zoom >= MAX_DIFF_ZOOM || undefined}
              tabIndex={-1}
              aria-label="Zoom in diff"
              title="Zoom in diff (Ctrl+=)"
              onClick={() => { if (prefs.zoom < MAX_DIFF_ZOOM) setPref("zoom", stepDiffZoom(prefs.zoom, 1)); }}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-sm hover:bg-accent focus:bg-accent focus:outline-none ${prefs.zoom >= MAX_DIFF_ZOOM ? "cursor-not-allowed opacity-40" : ""}`}
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="my-1 border-t border-border" />
          <div className="px-2 pb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Code size
          </div>
          <div className="flex items-center gap-1 px-1 pb-0.5">
            <button
              type="button"
              role="menuitem"
              aria-disabled={prefs.codeFontSize <= MIN_CODE_FONT_SIZE || undefined}
              tabIndex={-1}
              aria-label="Decrease code size"
              onClick={() => { if (prefs.codeFontSize > MIN_CODE_FONT_SIZE) setPref("codeFontSize", prefs.codeFontSize - 1); }}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-sm text-sm hover:bg-accent focus:bg-accent focus:outline-none ${prefs.codeFontSize <= MIN_CODE_FONT_SIZE ? "cursor-not-allowed opacity-40" : ""}`}
            >
              −
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-label="Reset code size"
              onClick={() => setPref("codeFontSize", DEFAULT_CODE_FONT_SIZE)}
              className={`inline-flex h-7 flex-1 items-center justify-center rounded-sm text-xs tabular-nums hover:bg-accent focus:bg-accent focus:outline-none ${
                prefs.codeFontSize !== DEFAULT_CODE_FONT_SIZE ? "font-semibold text-link" : "text-muted-foreground"
              }`}
            >
              {prefs.codeFontSize}px
            </button>
            <button
              type="button"
              role="menuitem"
              aria-disabled={prefs.codeFontSize >= MAX_CODE_FONT_SIZE || undefined}
              tabIndex={-1}
              aria-label="Increase code size"
              onClick={() => { if (prefs.codeFontSize < MAX_CODE_FONT_SIZE) setPref("codeFontSize", prefs.codeFontSize + 1); }}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-sm text-sm hover:bg-accent focus:bg-accent focus:outline-none ${prefs.codeFontSize >= MAX_CODE_FONT_SIZE ? "cursor-not-allowed opacity-40" : ""}`}
            >
              +
            </button>
          </div>
          <div className="px-2 pb-1 pt-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Line height
          </div>
          <div className="flex items-center gap-1 px-1 pb-0.5">
            <button
              type="button"
              role="menuitem"
              aria-disabled={prefs.codeLineHeight <= CODE_LINE_HEIGHT_STEPS[0] || undefined}
              tabIndex={-1}
              aria-label="Decrease line height"
              onClick={() => { if (prefs.codeLineHeight > CODE_LINE_HEIGHT_STEPS[0]) setPref("codeLineHeight", stepCodeLineHeight(prefs.codeLineHeight, -1)); }}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-sm text-sm hover:bg-accent focus:bg-accent focus:outline-none ${prefs.codeLineHeight <= CODE_LINE_HEIGHT_STEPS[0] ? "cursor-not-allowed opacity-40" : ""}`}
            >
              −
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-label="Reset line height"
              onClick={() => setPref("codeLineHeight", DEFAULT_CODE_LINE_HEIGHT)}
              className={`inline-flex h-7 flex-1 items-center justify-center rounded-sm text-xs tabular-nums hover:bg-accent focus:bg-accent focus:outline-none ${
                prefs.codeLineHeight !== DEFAULT_CODE_LINE_HEIGHT ? "font-semibold text-link" : "text-muted-foreground"
              }`}
            >
              {prefs.codeLineHeight}
            </button>
            <button
              type="button"
              role="menuitem"
              aria-disabled={prefs.codeLineHeight >= CODE_LINE_HEIGHT_STEPS[CODE_LINE_HEIGHT_STEPS.length - 1] || undefined}
              tabIndex={-1}
              aria-label="Increase line height"
              onClick={() => { if (prefs.codeLineHeight < CODE_LINE_HEIGHT_STEPS[CODE_LINE_HEIGHT_STEPS.length - 1]) setPref("codeLineHeight", stepCodeLineHeight(prefs.codeLineHeight, 1)); }}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-sm text-sm hover:bg-accent focus:bg-accent focus:outline-none ${prefs.codeLineHeight >= CODE_LINE_HEIGHT_STEPS[CODE_LINE_HEIGHT_STEPS.length - 1] ? "cursor-not-allowed opacity-40" : ""}`}
            >
              +
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CheckMark({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${
        checked ? "border-primary bg-primary text-primary-foreground" : "border-input bg-field"
      }`}
    >
      {checked ? <Check className="h-2.5 w-2.5" /> : null}
    </span>
  );
}
