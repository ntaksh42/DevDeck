import { isImeComposing } from "@/lib/utils";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { MessageSquare } from "lucide-react";
import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import type { DiffLine } from "./diffModel";
import { changeLetter, folderOf } from "./fileTree";
import { Highlighted } from "./Highlighted";
import { TailTruncate } from "./PrDiffToolbar";
import { quickOpenItems, type QuickOpenFacts, type QuickOpenItem } from "./quickOpenItems";

const PAGE = 10;

/**
 * Ctrl+P: type part of a file's name, ↑ / ↓ to pick, Enter to open it
 * (Ctrl+Enter keeps the box open), Escape to cancel. `name:42` opens a line,
 * `>` searches comments (Ctrl+M starts there), `#` the code and `@` the symbols of the open file.
 * Keys stay inside this box; the review gets focus back.
 */
export function PrDiffQuickOpen({
  initialQuery = "",
  organizationId,
  files,
  threads,
  lines,
  recent,
  facts,
  onPick,
  onThread,
  onSymbol,
  onSearchCode,
  onClose,
}: {
  /** `>` to start in the comments (Ctrl+M). */
  initialQuery?: string;
  organizationId: string;
  files: PrChangedFile[];
  threads: PrThread[];
  lines: DiffLine[];
  recent: string[];
  facts: (file: PrChangedFile) => QuickOpenFacts;
  onPick: (file: PrChangedFile, line: number | null, keepOpen: boolean) => void;
  onThread: (thread: PrThread) => void;
  onSymbol: (lineIndex: number) => void;
  onSearchCode: (text: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  // The order stays as it was when the box opened or the text changed, so
  // Ctrl+Enter does not move the rows under the reader.
  // Opening a file with Ctrl+Enter makes it the most recent; the rows stay put until the text changes.
  const order = useMemo(() => recent, [query]); // eslint-disable-line react-hooks/exhaustive-deps
  // Names are looked up only for the comment list.
  const inComments = query.startsWith(">");
  const texts = useMemo(
    () => (inComments ? threads.flatMap((thread) => thread.comments.filter((comment) => !comment.isSystem).map((comment) => comment.content)) : []),
    [threads, inComments],
  );
  const mentionNames = useMentionIdentityNames(organizationId, texts);
  const { items, total } = useMemo(
    () => quickOpenItems({ query, files, threads, mentionNames, lines, recent: order, isViewed: (file) => facts(file).viewed }),
    [query, files, threads, mentionNames, lines, order], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const codeQuery = query.startsWith("#") ? query.slice(1).trim() : items.length === 0 && !/^[>@]/.test(query) ? query.trim() : "";

  // Names that arrive late can add rows above; the selected comment stays selected.
  const activeKey = useRef<string>(undefined);
  useEffect(() => {
    const at = items.findIndex((item) => item.key === activeKey.current);
    if (at >= 0) setActive(at);
  }, [mentionNames]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { activeKey.current = items[active]?.key; }, [items, active]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [active, query]);

  function pick(item: QuickOpenItem, keepOpen: boolean) {
    if (item.kind === "file") onPick(item.file, item.line, keepOpen);
    else if (item.kind === "comment") onThread(item.thread);
    else onSymbol(item.index);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (isImeComposing(event)) return;
    const last = items.length - 1;
    const moves: Record<string, () => number> = {
      ArrowDown: () => (active >= last ? 0 : active + 1),
      ArrowUp: () => (active <= 0 ? last : active - 1),
      PageDown: () => Math.min(last, active + PAGE),
      PageUp: () => Math.max(0, active - PAGE),
      Home: () => 0,
      End: () => last,
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      if (items.length) setActive(move());
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (items[active]) pick(items[active], event.ctrlKey || event.metaKey);
      else if (codeQuery) onSearchCode(codeQuery);
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "m") {
      event.preventDefault();
      if (!query.startsWith(">")) setQuery(`>${query.replace(/^[@#]/, "")}`);
    } else if (event.key === "Tab" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p")) {
      event.preventDefault();
    }
  }

  return (
    <div className="absolute inset-0 z-50 flex justify-center bg-black/30 pt-24" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="Go to file"
        onKeyDown={onKeyDown}
        onMouseDown={(event) => {
          event.stopPropagation();
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
        className="flex h-fit max-h-[60vh] w-[44rem] flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane"
      >
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="pr-diff-quick-open-list"
          aria-activedescendant={items[active] ? `pr-diff-quick-open-${active}` : undefined}
          aria-label="File name"
          placeholder="Go to file…   name:42 line · > comments · # code · @ symbols"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-10 border-b border-border bg-transparent px-3 text-sm outline-none"
        />
        <ul ref={listRef} id="pr-diff-quick-open-list" role="listbox" aria-label="Matching files" className="min-h-0 overflow-auto py-1 text-sm">
          {items.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">
              <p>{query.startsWith(">") ? "No matching comments." : query.startsWith("@") ? "No matching symbols in this file."
                : query.startsWith("#") ? "Search the code of this pull request." : "No matching files."}</p>
              {codeQuery ? <p>Press Enter to search in code for "{codeQuery}".</p> : null}
            </li>
          ) : null}
          {items.map((item, index) => (
            <li
              key={item.key}
              id={`pr-diff-quick-open-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === active}
              onMouseMove={() => setActive(index)}
              onClick={(event) => pick(item, event.ctrlKey || event.metaKey)}
              className={`flex cursor-pointer items-baseline gap-2 px-3 py-1 ${index === active ? "bg-primary/15" : ""}`}
            >
              <Item item={item} facts={facts} />
            </li>
          ))}
        </ul>
        <div className="flex justify-between gap-2 border-t border-border px-3 py-1 text-2xs text-muted-foreground">
          <span className="tabular-nums">{total > items.length ? `${items.length} of ${total} shown` : `${total} found`}</span>
          <span>↑↓ select · Enter open · Ctrl+Enter keep open · Esc close</span>
        </div>
      </div>
    </div>
  );
}

function Item({ item, facts }: { item: QuickOpenItem; facts: (file: PrChangedFile) => QuickOpenFacts }) {
  if (item.kind === "comment") {
    return (
      <>
        <span className="min-w-0 flex-1 truncate">{item.text}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {item.thread.filePath!.slice(item.thread.filePath!.lastIndexOf("/") + 1)}{(item.thread.rightLine ?? item.thread.leftLine) != null ? `:${item.thread.rightLine ?? item.thread.leftLine}` : ""}
        </span>
      </>
    );
  }
  if (item.kind === "symbol") {
    return (
      <>
        <span className="min-w-0 flex-1 truncate font-code">{item.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{item.line != null ? `L${item.line}` : ""}</span>
      </>
    );
  }
  const { file, ranges } = item;
  const nameStart = file.path.lastIndexOf("/") + 1;
  const { viewed, comments, stats } = facts(file);
  return (
    <>
      <span className="w-3 shrink-0 text-xs font-semibold text-muted-foreground">{changeLetter(file.changeType).letter}</span>
      <span className="shrink-0 font-code">
        <Highlighted text={file.path.slice(nameStart)} ranges={ranges} offset={nameStart} />
      </span>
      <TailTruncate text={folderOf(file.path)} className="flex-1 text-xs text-muted-foreground" />
      {file.originalPath ? <span className="max-w-40 shrink-0 truncate text-xs text-muted-foreground">old: {file.originalPath}</span> : null}
      {comments > 0 ? (
        <span className="flex shrink-0 items-center gap-0.5 text-2xs text-muted-foreground" title={`${comments} active comment${comments === 1 ? "" : "s"}`}>
          <MessageSquare className="h-3 w-3" aria-hidden="true" />{comments}
        </span>
      ) : null}
      {stats ? (
        <span className="shrink-0 font-mono text-2xs tabular-nums">
          {stats.added > 0 ? <span className="text-success">+{stats.added}</span> : null}{" "}
          {stats.removed > 0 ? <span className="text-destructive">−{stats.removed}</span> : null}
        </span>
      ) : null}
      <span className="shrink-0 text-2xs text-muted-foreground">{viewed ? "Viewed" : "Not viewed"}</span>
    </>
  );
}
