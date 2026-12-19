import type { PrCommit, PrIteration } from "@/lib/azdoCommands";

export type DiffRange =
  | { kind: "all" }
  | { kind: "iteration"; iterationId: number; compareTo: number }
  | { kind: "commit"; commitId: string };

export function diffRangeKey(range: DiffRange): string {
  if (range.kind === "all") return "all";
  if (range.kind === "commit") return `commit:${range.commitId}`;
  return `iter:${range.iterationId}:${range.compareTo}`;
}

/**
 * Iteration and commit range selector matching Azure DevOps' Files tab
 * dropdown: "All changes", individual push iterations (with optional base
 * iteration compare), or a single commit.
 */
export function PrDiffRangeSelect({
  range,
  iterations,
  commits,
  onChange,
}: {
  range: DiffRange;
  iterations: PrIteration[];
  commits: PrCommit[];
  onChange: (next: DiffRange) => void;
}) {
  if (iterations.length <= 1 && commits.length <= 1) return null;

  const value =
    range.kind === "all"
      ? "all"
      : range.kind === "iteration"
        ? `iter:${range.iterationId}`
        : `commit:${range.commitId}`;

  const priorIterations =
    range.kind === "iteration"
      ? iterations.filter((it) => it.id < range.iterationId)
      : [];

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <select
        aria-label="Compare changes"
        title="Select update (iteration) or commit to compare"
        value={value}
        onChange={(event) => {
          const picked = event.target.value;
          if (picked === "all") {
            onChange({ kind: "all" });
          } else if (picked.startsWith("iter:")) {
            const id = Number(picked.slice(5));
            onChange({ kind: "iteration", iterationId: id, compareTo: 0 });
          } else if (picked.startsWith("commit:")) {
            onChange({ kind: "commit", commitId: picked.slice(7) });
          }
        }}
        className="h-7 max-w-[14rem] rounded-md border border-input bg-field px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <option value="all">All changes</option>
        {iterations.length > 0 ? (
          <optgroup label="Updates (iterations)">
            {[...iterations].reverse().map((it) => (
              <option key={it.id} value={`iter:${it.id}`}>
                Update {it.id}
                {it.description ? ` · ${it.description.slice(0, 32)}` : ""}
              </option>
            ))}
          </optgroup>
        ) : null}
        {commits.length > 0 ? (
          <optgroup label="Commits">
            {commits.map((commit) => (
              <option key={commit.commitId} value={`commit:${commit.commitId}`}>
                {commit.shortCommitId} · {commit.comment.slice(0, 32)}
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>
      {range.kind === "iteration" && priorIterations.length > 0 ? (
        <select
          aria-label="Compare against"
          title="Base update to compare against"
          value={String(range.compareTo)}
          onChange={(event) =>
            onChange({
              kind: "iteration",
              iterationId: range.iterationId,
              compareTo: Number(event.target.value),
            })
          }
          className="h-7 rounded-md border border-input bg-field px-1.5 text-xs text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="0">vs base</option>
          {[...priorIterations].reverse().map((it) => (
            <option key={it.id} value={String(it.id)}>
              vs Update {it.id}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}
