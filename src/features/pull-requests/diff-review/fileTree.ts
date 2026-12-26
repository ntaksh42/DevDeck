import { useEffect, useState } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";

/** One row of the tree. `depth` counts the folder rows above it that hold it. */
export type FileTreeRow =
  | { kind: "folder"; path: string; name: string; depth: number }
  | { kind: "file"; file: PrChangedFile; name: string; depth: number };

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

export function folderOf(path: string): string {
  const trimmed = path.replace(/^\/+/, "");
  const slash = trimmed.lastIndexOf("/");
  return slash < 0 ? "" : trimmed.slice(0, slash);
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

const compareNames = (a: string, b: string) => a.localeCompare(b) || (a < b ? -1 : 1);

/** Folders before files at every level, each by name, as the web UI lists them. */
function compareFiles(a: PrChangedFile, b: PrChangedFile): number {
  const partsA = a.path.replace(/^\/+/, "").split("/");
  const partsB = b.path.replace(/^\/+/, "").split("/");
  const shared = Math.min(partsA.length, partsB.length);
  for (let index = 0; index < shared; index += 1) {
    const fileA = index === partsA.length - 1;
    const fileB = index === partsB.length - 1;
    if (fileA !== fileB) return fileA ? 1 : -1;
    if (partsA[index] !== partsB[index]) return compareNames(partsA[index], partsB[index]);
  }
  return 0;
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

type FolderNode = { path: string; folders: Map<string, FolderNode>; files: PrChangedFile[] };

/**
 * The changed files as the web UI's tree: nested folders with only their own
 * name, folders before files. A folder that holds nothing but one folder shares
 * its row ("src/app"). The file order here is also the order J / K walk.
 */
export function buildFileTree(files: PrChangedFile[]): FileTreeRow[] {
  const root: FolderNode = { path: "", folders: new Map(), files: [] };
  for (const file of [...files].sort(compareFiles)) {
    let node = root;
    for (const name of folderOf(file.path).split("/").filter(Boolean)) {
      let child = node.folders.get(name);
      if (!child) {
        child = { path: node.path ? `${node.path}/${name}` : name, folders: new Map(), files: [] };
        node.folders.set(name, child);
      }
      node = child;
    }
    node.files.push(file);
  }
  const rows: FileTreeRow[] = [];
  const add = (node: FolderNode, depth: number) => {
    for (const child of node.folders.values()) {
      let shown = child;
      while (shown.files.length === 0 && shown.folders.size === 1) [shown] = shown.folders.values();
      rows.push({ kind: "folder", path: shown.path, name: node.path ? shown.path.slice(node.path.length + 1) : shown.path, depth });
      add(shown, depth + 1);
    }
    for (const file of node.files) rows.push({ kind: "file", file, name: nameOf(file.path), depth });
  };
  add(root, 0);
  return rows;
}

/** Whether a file is inside the folder, at any depth. */
export function isUnder(filePath: string, folder: string): boolean {
  return filePath.replace(/^\/+/, "").startsWith(`${folder}/`);
}

/** The rows left when the rows inside closed folders are taken out. */
export function openRows(rows: FileTreeRow[], collapsed?: ReadonlySet<string>): FileTreeRow[] {
  let closedAt = Infinity;
  return rows.filter((row) => {
    if (row.depth > closedAt) return false;
    closedAt = row.kind === "folder" && collapsed?.has(row.path) ? row.depth : Infinity;
    return true;
  });
}

/** The files in tree order. */
export function orderedFiles(rows: FileTreeRow[]): PrChangedFile[] {
  return rows.flatMap((row) => (row.kind === "file" ? [row.file] : []));
}

/** The files inside each folder row, at any depth: one walk, however many folders there are. */
export function filesByFolder(rows: FileTreeRow[]): ReadonlyMap<string, PrChangedFile[]> {
  const byFolder = new Map<string, PrChangedFile[]>();
  const around: { depth: number; files: PrChangedFile[] }[] = [];
  for (const row of rows) {
    while (around.length > 0 && around[around.length - 1].depth >= row.depth) around.pop();
    if (row.kind === "folder") {
      const files: PrChangedFile[] = [];
      byFolder.set(row.path, files);
      around.push({ depth: row.depth, files });
    } else for (const folder of around) folder.files.push(row.file);
  }
  return byFolder;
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

const NONE: ReadonlySet<string> = new Set();

/** `folders` without those the file is in; the same set when none of them is there. */
function without(folders: ReadonlySet<string>, filePath: string): ReadonlySet<string> {
  const kept = [...folders].filter((folder) => !isUnder(filePath, folder));
  return kept.length === folders.size ? folders : new Set(kept);
}

/**
 * Tracks what is closed in the file list and opens the folders around the
 * active file on selection. While a filter is on (`filterKey`), everything is open
 * until the reader closes it, and the closed rows return when the filter goes.
 */
export function useCollapsedFolders(selectedPath: string | null | undefined, filterKey = "") {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(NONE);
  const [filtered, setFiltered] = useState({ key: "", folders: NONE });
  useEffect(() => {
    if (!selectedPath) return;
    setFiltered((prev) => {
      const folders = without(prev.folders, selectedPath);
      return folders === prev.folders ? prev : { ...prev, folders };
    });
    setCollapsed((prev) => without(prev, selectedPath));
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
