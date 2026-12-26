import { useEffect, useState } from "react";
import type { WhitespaceMode } from "./diffModel";
import type { CommentFilter } from "./fileFilter";
import { clampSplitRatio } from "./SplitDivider";

/** View settings of the file review that carry over between PRs and app runs. */
export type ReviewPrefs = {
  fileListWidth: number;
  fileListHidden: boolean;
  fullFile: boolean;
  ignoreWhitespace: WhitespaceMode;
  wrapLines: boolean;
  /** Unified (one column) or split (old on the left, new on the right). */
  split: boolean;
  /** Share of the width the old side takes in the split view. */
  splitRatio: number;
  comments: CommentFilter;
  /** Every comment on one line, so the code reads on. */
  foldComments: boolean;
  /** Every changed file one under another instead of one at a time. */
  allFiles: boolean;
  /** Markdown files as they read, not as source. */
  renderedMarkdown: boolean;
  /** Zoom level of the diff pane (1 = 100%). */
  zoom: number;
};

export const DEFAULT_FILE_LIST_WIDTH = 288;
export const MIN_FILE_LIST_WIDTH = 240;
export const MAX_FILE_LIST_WIDTH = 720;

export const DEFAULT_DIFF_ZOOM = 1;
export const MIN_DIFF_ZOOM = 0.5;
export const MAX_DIFF_ZOOM = 2;
export const DIFF_ZOOM_STEP = 0.1;

export function clampDiffZoom(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DIFF_ZOOM;
  return Math.min(MAX_DIFF_ZOOM, Math.max(MIN_DIFF_ZOOM, Math.round(value * 100) / 100));
}

const KEY = "prDiffReviewPrefs";
/** Bumped when a default changes, so values saved under the old default do not mask it. */
const VERSION = 3;
const DEFAULTS: ReviewPrefs = {
  fileListWidth: DEFAULT_FILE_LIST_WIDTH,
  fileListHidden: false,
  fullFile: true,
  ignoreWhitespace: false,
  wrapLines: false,
  split: true,
  splitRatio: 0.5,
  comments: "all",
  foldComments: false,
  allFiles: false,
  renderedMarkdown: false,
  zoom: DEFAULT_DIFF_ZOOM,
};

/** Space the diff always keeps beside the file list. */
const MIN_DIFF_WIDTH = 640;

/** The widest the file list may be in a window this wide. */
export function maxFileListWidth(windowWidth: number): number {
  return Math.max(MIN_FILE_LIST_WIDTH, Math.min(MAX_FILE_LIST_WIDTH, windowWidth - MIN_DIFF_WIDTH));
}

export function clampFileListWidth(width: number, max = MAX_FILE_LIST_WIDTH): number {
  return Math.round(Math.min(max, Math.max(MIN_FILE_LIST_WIDTH, width)));
}

/** The window's width, kept current on resize. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

export function loadReviewPrefs(): ReviewPrefs {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<ReviewPrefs> & { version?: number };
    if (stored.version !== VERSION) {
      delete stored.wrapLines;
      if (stored.version !== 2) {
        delete stored.fullFile;
        delete stored.split;
      }
    }
    const prefs = { ...DEFAULTS, ...stored };
    const comments = ["all", "active", "resolved", "hidden"].includes(prefs.comments) ? prefs.comments : "all";
    return {
      fileListWidth: clampFileListWidth(Number(prefs.fileListWidth) || DEFAULT_FILE_LIST_WIDTH),
      fileListHidden: prefs.fileListHidden === true,
      fullFile: prefs.fullFile !== false,
      ignoreWhitespace: prefs.ignoreWhitespace === "all" ? "all" : prefs.ignoreWhitespace === true,
      wrapLines: prefs.wrapLines === true,
      split: prefs.split !== false,
      splitRatio: clampSplitRatio(Number(prefs.splitRatio) || 0.5),
      comments,
      foldComments: prefs.foldComments === true,
      allFiles: prefs.allFiles === true,
      renderedMarkdown: prefs.renderedMarkdown === true,
      zoom: clampDiffZoom(Number(prefs.zoom) || DEFAULT_DIFF_ZOOM),
    };
  } catch {
    return DEFAULTS;
  }
}

/** The review's view settings, saved to localStorage on every change. */
export function useReviewPrefs() {
  const [prefs, setPrefs] = useState(loadReviewPrefs);
  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ...prefs, version: VERSION }));
    } catch {
      // Storage full or disabled: the settings just do not carry over.
    }
  }, [prefs]);
  const update = <K extends keyof ReviewPrefs>(key: K, value: ReviewPrefs[K] | ((current: ReviewPrefs[K]) => ReviewPrefs[K])) =>
    setPrefs((current) => ({
      ...current,
      [key]: typeof value === "function" ? (value as (v: ReviewPrefs[K]) => ReviewPrefs[K])(current[key]) : value,
    }));
  return [prefs, update] as const;
}
