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

/**
 * Orders the changed files by folder, then name, and puts a folder heading
 * above each folder's files. Generated files come last, under their own heading. The file order here is also the order J / K walk.
 */
export function buildFileTree(files: PrChangedFile[]): FileTreeRow[] {
  const sorted = [...files].sort((a, b) => {
    const generated = Number(isGenerated(a.path)) - Number(isGenerated(b.path));
    if (generated !== 0) return generated;
    const folderA = folderOf(a.path);
    const folderB = folderOf(b.path);
    if (folderA !== folderB) return folderA.localeCompare(folderB);
    return nameOf(a.path).localeCompare(nameOf(b.path));
  });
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
  const type = changeType.toLowerCase();
  if (type.includes("rename")) return { letter: "R", label: "Renamed" };
  if (type.includes("delete")) return { letter: "D", label: "Deleted" };
  if (type.includes("add")) return { letter: "A", label: "Added" };
  return { letter: "M", label: "Modified" };
}

/** Shared text color classes for change letters across Preview and Diff. */
export const CHANGE_LETTER_CLASS: Record<string, string> = {
  A: "text-success",
  D: "text-destructive",
  R: "text-info",
  M: "text-warning",
};

/** Tracks collapsed folders in the file list and auto-expands the active file's folder on selection. */
export function useCollapsedFolders(selectedPath: string | null | undefined) {
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(new Set([GENERATED_FOLDER]));
  useEffect(() => {
    if (!selectedPath) return;
    const folder = listedFolderOf(selectedPath);
    if (!folder) return;
    setCollapsedFolders((prev) => {
      if (!prev.has(folder)) return prev;
      const next = new Set(prev);
      next.delete(folder);
      return next;
    });
  }, [selectedPath]);

  const toggleFolder = (folderPath: string) =>
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });

  return { collapsedFolders, toggleFolder };
}
