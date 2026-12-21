import { useEffect, useState } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";

/** Heading over the files nobody writes by hand; they are listed last. */
export const GENERATED_FOLDER = "Generated files";

export type FileTreeRow =
  | { kind: "folder"; path: string }
  | { kind: "file"; file: PrChangedFile; name: string };

const GENERATED_NAMES = new Set([
  "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb", "packages.lock.json",
  "project.assets.json", "cargo.lock", "poetry.lock", "pdm.lock", "uv.lock", "pipfile.lock", "composer.lock", "gemfile.lock", "go.sum",
]);
const GENERATED_PATTERN =
  /\.(?:designer\.(?:cs|vb)|g(?:\.i)?\.cs|generated\.[^./]+|min\.(?:js|css)|(?:js|css)\.map|snap|pb\.go|pb\.cs)$|_pb2(?:_grpc)?\.py$|modelsnapshot\.cs$/i;

/** Lock files, build output and tool-written code. */
export function isGenerated(path: string): boolean {
  return GENERATED_NAMES.has(nameOf(path).toLowerCase()) || GENERATED_PATTERN.test(path);
}

/** The heading a file is listed under. */
export function listedFolderOf(path: string): string {
  return isGenerated(path) ? GENERATED_FOLDER : folderOf(path);
}

export function folderOf(path: string): string {
  const trimmed = path.replace(/^\/+/, "");
  const slash = trimmed.lastIndexOf("/");
  return slash < 0 ? "" : trimmed.slice(0, slash);
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function compareFiles(a: PrChangedFile, b: PrChangedFile): number {
  const generated = Number(isGenerated(a.path)) - Number(isGenerated(b.path));
  if (generated !== 0) return generated;
  const folderA = folderOf(a.path);
  const folderB = folderOf(b.path);
  if (folderA !== folderB) return folderA.localeCompare(folderB);
  return nameOf(a.path).localeCompare(nameOf(b.path));
}

/**
 * Where a file is in the ordered list. One the filters took off the list (marked
 * viewed, say) is halfway between its former neighbors, so stepping goes on from there.
 */
export function fileIndex(files: PrChangedFile[], file: PrChangedFile | null): number {
  if (!file) return -0.5;
  const index = files.findIndex((candidate) => candidate.path === file.path);
  if (index >= 0) return index;
  const after = files.findIndex((candidate) => compareFiles(candidate, file) > 0);
  return (after < 0 ? files.length : after) - 0.5;
}

/** The place `steps` files on from an index `fileIndex` gave. */
export const stepIndex = (index: number, steps: number) => (steps > 0 ? Math.floor(index) : Math.ceil(index)) + steps;

/**
 * Orders the changed files by folder, then name, and puts a folder heading
 * above each folder's files. Generated files come last, under their own heading. The file order here is also the order J / K walk.
 */
export function buildFileTree(files: PrChangedFile[]): FileTreeRow[] {
  const sorted = [...files].sort(compareFiles);
  const rows: FileTreeRow[] = [];
  let currentFolder: string | null = null;
  for (const file of sorted) {
    const folder = listedFolderOf(file.path);
    if (folder !== currentFolder) {
      if (folder) rows.push({ kind: "folder", path: folder });
      currentFolder = folder;
    }
    rows.push({ kind: "file", file, name: nameOf(file.path) });
  }
  return rows;
}

/** The files in tree order. */
export function orderedFiles(rows: FileTreeRow[]): PrChangedFile[] {
  return rows.flatMap((row) => (row.kind === "file" ? [row.file] : []));
}

/** One letter for the change type, as the web UI shows it. */
export function changeLetter(changeType: string): { letter: string; label: string } {
  // Whole words, as the backend reads them: "undelete" brings a file back.
  const types = changeType.toLowerCase().split(",").map((type) => type.trim());
  if (types.includes("rename")) return { letter: "R", label: "Renamed" };
  if (types.includes("delete")) return { letter: "D", label: "Deleted" };
  if (types.includes("add") || types.includes("undelete")) return { letter: "A", label: "Added" };
  return { letter: "M", label: "Modified" };
}

/** Shared text color classes for change letters across Preview and Diff. */
export const CHANGE_LETTER_CLASS: Record<string, string> = {
  A: "text-success",
  D: "text-destructive",
  R: "text-info",
  M: "text-warning",
};

const NONE: ReadonlySet<string> = new Set();

/**
 * Tracks collapsed folders in the file list and auto-expands the active file's
 * folder on selection. While a filter is on (`filterKey`), every folder is open
 * until the reader closes it, and the folders return when the filter goes.
 */
export function useCollapsedFolders(selectedPath: string | null | undefined, filterKey = "") {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set([GENERATED_FOLDER]));
  const [filtered, setFiltered] = useState({ key: "", folders: NONE });
  useEffect(() => {
    if (!selectedPath) return;
    const folder = listedFolderOf(selectedPath);
    if (!folder) return;
    setFiltered((prev) => {
      if (!prev.folders.has(folder)) return prev;
      const folders = new Set(prev.folders);
      folders.delete(folder);
      return { ...prev, folders };
    });
    setCollapsed((prev) => {
      if (!prev.has(folder)) return prev;
      const next = new Set(prev);
      next.delete(folder);
      return next;
    });
  }, [selectedPath]);

  const flip = (folders: ReadonlySet<string>, folderPath: string) => {
    const next = new Set(folders);
    if (next.has(folderPath)) next.delete(folderPath);
    else next.add(folderPath);
    return next;
  };
  const collapsedFolders = !filterKey ? collapsed : filtered.key === filterKey ? filtered.folders : NONE;
  const toggleFolder = (folderPath: string) => {
    if (filterKey) setFiltered({ key: filterKey, folders: flip(collapsedFolders, folderPath) });
    else setCollapsed((current) => flip(current, folderPath));
  };

  return { collapsedFolders, toggleFolder };
}
