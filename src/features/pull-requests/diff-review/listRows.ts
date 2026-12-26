import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import type { DiffStats } from "./diffModel";
import { isThreadShown, type FileFilter } from "./fileFilter";
import { buildFileTree, orderedFiles, type FileTreeRow } from "./fileTree";
import { matchFile, parseSearch } from "./searchQuery";

/** The rows of the file list: folders and files, or a flat list in the chosen order. */
export function listRows(files: PrChangedFile[], filter: FileFilter, threads: PrThread[], stats?: ReadonlyMap<string, DiffStats>): FileTreeRow[] {
  const sort = filter.sort ?? "folder";
  if (sort === "folder" && !filter.flat) return buildFileTree(files);
  const query = parseSearch(filter.query);
  const weight = (file: PrChangedFile) => {
    if (sort === "lines") return (stats?.get(file.path)?.added ?? 0) + (stats?.get(file.path)?.removed ?? 0);
    if (sort === "comments") return threads.filter((thread) => thread.filePath === file.path && isThreadShown(thread, "active")).length;
    return query.terms.length ? (matchFile(file, query)?.score ?? 0) : 0;
  };
  return orderedFiles(buildFileTree(files))
    .map((file) => ({ file, weight: weight(file) }))
    .sort((a, b) => b.weight - a.weight)
    .map(({ file }) => ({ kind: "file", file, name: file.path.slice(file.path.lastIndexOf("/") + 1), depth: 0 }));
}
