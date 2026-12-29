import type { PrCommit, PrIteration } from "@/lib/azdoCommands";

export type DiffRange =
  | { kind: "all" }
  | { kind: "iteration"; iterationId: number; compareTo: number }
  | { kind: "commit"; commitId: string }
  /** From the commit last reviewed to the latest one. */
  | { kind: "since"; commitId: string };

export function diffRangeKey(range: DiffRange): string {
  if (range.kind === "all") return "all";
  if (range.kind === "commit" || range.kind === "since") return `${range.kind}:${range.commitId}`;
  return `iter:${range.iterationId}:${range.compareTo}`;
}

/** The toolbar's shortcut between all changes and what is new since the last review. */
export function sinceToggle(range: DiffRange, previousCommit: string | null | undefined, count: number, onChange: (next: DiffRange) => void) {
  return {
    available: !!previousCommit && (range.kind === "all" || range.kind === "since"),
    pressed: range.kind === "since",
    count,
    toggle: () => onChange(range.kind === "since" || !previousCommit ? { kind: "all" } : { kind: "since", commitId: previousCommit }),
  };
}

/** The commit before (-1) or after (1) the one on screen; from all changes, the last or the first one. */
export function stepCommit(commits: PrCommit[], range: DiffRange, direction: 1 | -1): DiffRange | null {
  // Azure DevOps lists the newest commit first; read them in the order they were made.
  const ordered = [...commits].reverse();
  const at = range.kind === "commit" ? ordered.findIndex((commit) => commit.commitId === range.commitId) : -1;
  const next = ordered[at >= 0 ? at + direction : direction === 1 ? 0 : ordered.length - 1];
  return next ? { kind: "commit", commitId: next.commitId } : null;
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
  previousCommit = null,
  onChange,
}: {
  range: DiffRange;
  iterations: PrIteration[];
  commits: PrCommit[];
  /** The commit last reviewed, when there are changes since. */
  previousCommit?: string | null;
  onChange: (next: DiffRange) => void;
}) {
  if (iterations.length <= 1 && commits.length <= 1 && !previousCommit) return null;

  const value =
    range.kind === "all" || range.kind === "since"
      ? range.kind
      : range.kind === "iteration"
        ? `iter:${range.iterationId}`
        : `commit:${range.commitId}`;

  const priorIterations =
    range.kind === "iteration"
      ? iterations.filter((it) => it.id < range.iterationId)
      : [];

  const commitIndex = range.kind === "commit" ? commits.findIndex((commit) => commit.commitId === range.commitId) : -1;
  const stepButton = (direction: 1 | -1) => {
    const next = stepCommit(commits, range, direction);
    return (
      <button
        type="button"
        disabled={!next}
        onClick={() => next && onChange(next)}
        aria-label={direction === 1 ? "Next commit" : "Previous commit"}
        title={direction === 1 ? "Next commit (.)" : "Previous commit (,)"}
        className="h-7 rounded-md border border-input bg-field px-1.5 text-xs hover:bg-accent disabled:opacity-40"
      >
        {direction === 1 ? "›" : "‹"}
      </button>
    );
  };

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
          } else if (picked === "since" && previousCommit) {
            onChange({ kind: "since", commitId: previousCommit });
          } else if (picked.startsWith("iter:")) {
            const id = Number(picked.slice(5));
            onChange({ kind: "iteration", iterationId: id, compareTo: 0 });
          } else if (picked.startsWith("commit:")) {
            onChange({ kind: "commit", commitId: picked.slice(7) });
          }
        }}
        className="h-7 max-w-44 max-xl:w-[6.5rem] rounded-md border border-input bg-field px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <option value="all">All changes</option>
        {previousCommit ? <option value="since">Since your last review</option> : null}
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
      {commits.length > 1 && range.kind === "commit" ? (
        <span className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
          {stepButton(-1)}
          {commitIndex >= 0 ? `${commits.length - commitIndex} / ${commits.length}` : null}
          {stepButton(1)}
        </span>
      ) : null}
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
