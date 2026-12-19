import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { listPullRequestChanges, prLocator, searchPrCallerFiles, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { fileAtCommitQuery } from "./fileDiffQuery";
import { callerLines, definitionLines, unchangedPaths } from "./callers";

type Pr = ReviewPullRequestSummary;
type Hit = ReturnType<typeof callerLines>[number] & { path: string };
export type SymbolSearch = "callers" | "definition";

async function scan(client: QueryClient, pr: Pr, commit: string | null, paths: string[], name: string, find: SymbolSearch, signal: AbortSignal) {
  const hits: Hit[] = [];
  let partial = paths.length > 50;
  if (!commit) return { hits, partial: true };
  for (let i = 0; i < Math.min(paths.length, 50); i += 4) {
    signal.throwIfAborted();
    const batch = await Promise.all(paths.slice(i, Math.min(i + 4, 50)).map(async path => {
      try {
        const { targetContent } = await client.fetchQuery(fileAtCommitQuery(pr, commit, path));
        if (targetContent == null) partial = true;
        return (find === "callers" ? callerLines : definitionLines)(targetContent ?? "", name).map(hit => ({ ...hit, path }));
      } catch {
        partial = true;
        return [];
      }
    }));
    hits.push(...batch.flat());
    if (hits.length > 50) return { hits: hits.slice(0, 50), partial: true };
  }
  return { hits, partial };
}

type Props = { pr: Pr; find?: SymbolSearch; name: string; names: string[]; onChange: (name: string) => void; close: () => void };

export function PrCallers({ pr, find = "callers", name, names, onChange, close }: Props) {
  const client = useQueryClient();
  const locator = prLocator(pr);
  const changes = useQuery({
    queryKey: ["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: () => listPullRequestChanges(locator), staleTime: Infinity, retry: false,
  });
  const data = changes.data;
  const key = ["prCallers", locator, data?.baseCommitId, data?.targetCommitId, name, find];
  const local = useQuery({
    queryKey: [...key, "pr"], enabled: !!data, retry: false,
    queryFn: ({ signal }) => scan(client, pr, data!.targetCommitId,
      data!.files.filter(f => !/\bdelete\b/i.test(f.changeType)).map(f => f.path), name, find, signal),
  });
  const remote = useQuery({
    queryKey: [...key, "branch"], enabled: !!data, retry: false,
    queryFn: async ({ signal }) => {
      const result = await searchPrCallerFiles(locator, name);
      const found = await scan(client, pr, result.commit, unchangedPaths(data!.files, result.paths), name, find, signal);
      return { ...found, branch: result.branch, partial: found.partial || result.partial };
    },
  });
  const hits = [
    ...(local.data?.hits ?? []).map(hit => ({ ...hit, source: "PR" })),
    ...(remote.data?.hits ?? []).map(hit => ({ ...hit, source: remote.data!.branch })),
  ];
  const [selected, setSelected] = useState("");
  const id = (hit: Hit) => hit.path + ":" + hit.line;
  const index = Math.max(0, hits.findIndex(h => id(h) === selected));
  const active = hits[index];
  const panel = useRef<HTMLElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  useEffect(() => { current.current?.scrollIntoView?.({ block: "nearest" }); }, [index, hits.length]);
  const title = find === "callers" ? "呼び出し元候補" : "定義候補";
  const loading = changes.isFetching || local.isFetching || remote.isFetching;
  return (
    <aside aria-label={title} ref={panel} tabIndex={-1}
      className="ml-2 flex w-[40%] flex-col overflow-hidden rounded-lg border bg-card text-xs focus-visible:ring-1 focus-visible:ring-primary"
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === "F12" && e.shiftKey === (find === "callers") && names.length) {
          e.preventDefault();
          onChange(names[(names.indexOf(name) + 1) % names.length]);
        }
        if (e.key === "Escape") { e.preventDefault(); close(); }
        if (hits.length && ["ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault();
          setSelected(id(hits[(index + (e.key === "ArrowUp" ? -1 : 1) + hits.length) % hits.length]));
          panel.current?.focus();
        }
      }}>
      <div className="flex items-center gap-2 border-b bg-muted/50 p-2">
        <strong className="truncate">{title} · {name}{find === "callers" ? "()" : ""}</strong>
        <span>{hits.length}</span>
        <button className="ml-auto px-2 hover:bg-muted" onClick={close}>閉じる Esc</button>
      </div>
      <div className="max-h-[42%] overflow-auto">
        {hits.map((hit, i) => (
          <button key={id(hit)} tabIndex={i === index ? 0 : -1} ref={i === index ? current : undefined} aria-pressed={i === index}
            className="flex w-full gap-2 border-b p-2 text-left hover:bg-muted aria-pressed:bg-primary/15"
            onClick={() => setSelected(id(hit))}>
            <span className="max-w-[35%] truncate font-semibold text-primary">{hit.source}</span>
            <span className="truncate" title={hit.path}>{id(hit)}</span>
          </button>
        ))}
      </div>
      <div role="status" className="p-2 text-muted-foreground">
        {names.length > 1 && <div>{find === "callers" ? "Shift+F12 で同じ行の次の関数へ" : "F12 で同じ行の次の名前へ"}</div>}
        {loading ? "検索中… " : !hits.length && !changes.isError && !local.isError ? "候補なし " : ""}
        {changes.isError || local.isError ? "PR の取得に失敗しました。 " : ""}
        {remote.isError && "Code Search を利用できません。 "}
        {(local.data?.partial || remote.data?.partial) && "一部のみ表示（各50ファイル・50件まで、取得不可を除外）"}
      </div>
      {active && <div key={id(active)} className="min-h-0 flex-1 overflow-auto border-t">
        <div className="break-all bg-muted/50 p-2">{active.source} · {id(active)}</div>
        <pre className="whitespace-pre-wrap break-all py-2 leading-6">{active.snippet.map((text, i) => {
          const line = active.start + i;
          return <div key={line} className={line === active.line ? "bg-primary/15" : ""}>
            <span className="inline-block w-12 select-none pr-2 text-right text-muted-foreground">{line}</span>
            {line === active.line ? <>{text.slice(0, active.offset)}<mark>{name}</mark>{text.slice(active.offset + name.length)}</> : text}
          </div>;
        })}</pre>
      </div>}
      <div className="mt-auto border-t p-2 text-muted-foreground">↑ ↓ で移動 · 最新PR＋既定ブランチの名前検索。同名の別の{find === "callers" ? "関数" : "定義"}も含みます。</div>
    </aside>
  );
}
