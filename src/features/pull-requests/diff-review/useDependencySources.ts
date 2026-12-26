import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listPrDependencyPaths, prLocator, type PullRequestChanges, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { DiffCorpusState } from "./useDiffCorpus";
import { fileAtCommitQuery } from "./fileDiffQuery";
import { isCpp } from "./cppSource";
import type { DiffLine } from "./diffModel";

const batch = 60, maxSize = 5_000_000;
type DependencyFiles = { files: Map<string, DiffLine[]>; failed: number; full: boolean };

export function useDependencySources(pr: ReviewPullRequestSummary, changes: PullRequestChanges | undefined, corpus: DiffCorpusState) {
  const client = useQueryClient();
  const commit = changes?.targetCommitId;
  const locator = prLocator(pr);
  const [limit, setLimit] = useState(batch);
  const paths = useQuery({
    queryKey: ["prDependencyPaths", locator, commit],
    enabled: !!commit,
    queryFn: () => listPrDependencyPaths(locator, commit!),
    staleTime: Infinity, retry: false,
  });
  const extra = useMemo(() => {
    const changed = new Set(changes?.files.map(file => file.path));
    const dirs = new Set([...changed].map(path => path.slice(0, path.lastIndexOf("/"))));
    // A C++ class and its members are often in folders of their own, so the other half of a changed file comes first.
    const stem = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, "").toLowerCase();
    const stems = new Set([...changed].filter(isCpp).map(stem));
    const rank = (path: string) => !/\.cs$/i.test(path) && !isCpp(path) ? 0 : isCpp(path) && stems.has(stem(path)) ? 1
      : dirs.has(path.slice(0, path.lastIndexOf("/"))) ? 2 : 3;
    return (paths.data ?? []).filter(path => !changed.has(path)).sort((a, b) => rank(a) - rank(b));
  }, [paths.data, changes]);
  const sources = useQuery<DependencyFiles>({
    queryKey: ["prDependencyFiles", locator, commit, changes?.baseCommitId, limit],
    enabled: !!commit && !!paths.data && corpus.done,
    staleTime: Infinity, retry: false,
    // Loading more adds to the diagram instead of emptying it first.
    placeholderData: (previous, query) => query?.queryKey[2] === commit ? previous : undefined,
    queryFn: async ({ signal }) => {
      const files = new Map<string, DiffLine[]>();
      let failed = 0, size = 0, full = false;
      const queue = extra.slice(0, limit);
      async function read() {
        for (let path = queue.shift(); path && !signal.aborted && !full; path = queue.shift()) {
          try {
            const { targetContent: text } = await client.fetchQuery(fileAtCommitQuery(pr, commit!, path));
            if (text == null || text.length > 750_000) { failed++; continue; }
            if (size + text.length > maxSize) { full = true; return; }
            size += text.length;
            files.set(path, text.split(/\r?\n/).map((text, i) => ({
              kind: "context", baseLine: i + 1, targetLine: i + 1, text,
            })));
          } catch { failed++; }
        }
      }
      await Promise.all([read(), read(), read()]);
      return { files, failed, full };
    },
  });
  const lines = useMemo(() => {
    const result = new Map<string, DiffLine[]>();
    if (corpus.done) {
      for (const [path, rows] of corpus.lines) {
        if (isCpp(path) || /\.(cs|csproj|vcxproj|props)$|(?:^|\/)packages\.config$/i.test(path)) result.set(path, rows);
      }
      for (const [path, rows] of sources.data?.files ?? []) result.set(path, rows);
    }
    return result;
  }, [corpus.lines, corpus.done, sources.data]);
  return {
    lines, loading: paths.isFetching || sources.isFetching,
    error: !commit || paths.isError || sources.isError, failed: sources.data?.failed ?? 0,
    count: sources.data?.files.size ?? 0, full: sources.data?.full ?? false,
    remaining: sources.data?.full ? 0 : Math.max(0, extra.length - limit),
    loadMore: () => setLimit(value => value + batch),
  };
}
