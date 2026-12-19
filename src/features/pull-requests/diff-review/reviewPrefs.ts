import { useEffect, useState } from "react";
import type { CommentFilter } from "./fileFilter";

/** View settings of the file review that carry over between PRs and app runs. */
export type ReviewPrefs = {
  fileListWidth: number;
  fileListHidden: boolean;
  fullFile: boolean;
  ignoreWhitespace: boolean;
  wrapLines: boolean;
  /** Unified (one column) or split (old on the left, new on the right). */
  split: boolean;
  comments: CommentFilter;
};

export const DEFAULT_FILE_LIST_WIDTH = 288;
export const MIN_FILE_LIST_WIDTH = 180;
export const MAX_FILE_LIST_WIDTH = 720;

const KEY = "prDiffReviewPrefs";
const DEFAULTS: ReviewPrefs = {
  fileListWidth: DEFAULT_FILE_LIST_WIDTH,
  fileListHidden: false,
  fullFile: false,
  ignoreWhitespace: false,
  wrapLines: true,
  split: false,
  comments: "all",
};

export function clampFileListWidth(width: number): number {
  return Math.round(Math.min(MAX_FILE_LIST_WIDTH, Math.max(MIN_FILE_LIST_WIDTH, width)));
}

export function loadReviewPrefs(): ReviewPrefs {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<ReviewPrefs>;
    const prefs = { ...DEFAULTS, ...stored };
    const comments = ["all", "active", "resolved", "hidden"].includes(prefs.comments) ? prefs.comments : "all";
    return {
      fileListWidth: clampFileListWidth(Number(prefs.fileListWidth) || DEFAULT_FILE_LIST_WIDTH),
      fileListHidden: prefs.fileListHidden === true,
      fullFile: prefs.fullFile === true,
      ignoreWhitespace: prefs.ignoreWhitespace === true,
      wrapLines: prefs.wrapLines !== false,
      split: prefs.split === true,
      comments,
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
      window.localStorage.setItem(KEY, JSON.stringify(prefs));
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
