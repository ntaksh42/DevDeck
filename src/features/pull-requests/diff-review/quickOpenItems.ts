import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import { withMentionNames } from "@/lib/useMentionIdentityNames";
import type { DiffLine, DiffStats } from "./diffModel";
import { rankFiles } from "./fileFilter";
import { matchFile, parseSearch } from "./searchQuery";

export type QuickOpenFacts = { viewed: boolean; comments: number; stats?: DiffStats };

export type QuickOpenItem =
  | { kind: "file"; key: string; file: PrChangedFile; ranges: number[]; line: number | null }
  | { kind: "comment"; key: string; thread: PrThread; text: string }
  | { kind: "symbol"; key: string; name: string; index: number; line: number | null };

const LIMIT = 50;
const DECLARATION =
  /(?<![\p{L}\p{N}_$])(?:function\*?|class|interface|type|struct|enum|trait|const|let|var|def|fn|func)\s+([\p{L}_$][\p{L}\p{N}_$]*)/u;

/**
 * What Go to file lists. `>text` lists comments, `@text` the declarations of
 * the open file, `#text` is handed to the code search, anything else is files.
 */
export function quickOpenItems(input: {
  query: string;
  files: PrChangedFile[];
  threads: PrThread[];
  mentionNames: ReadonlyMap<string, string>;
  lines: DiffLine[];
  recent: string[];
  isViewed: (file: PrChangedFile) => boolean;
}): { items: QuickOpenItem[]; total: number } {
  const { query } = input;
  const rest = query.slice(1).trim().toLowerCase();
  let all: QuickOpenItem[] = [];
  if (query.startsWith(">")) {
    all = input.threads.flatMap((thread) => {
      const written = thread.comments.filter((comment) => !comment.isSystem).map((comment) => comment.content).join(" ");
      const text = withMentionNames(written, input.mentionNames);
      if (!thread.filePath || !text || !`${thread.filePath} ${text}`.toLowerCase().includes(rest)) return [];
      return [{ kind: "comment" as const, key: `t${thread.id}`, thread, text }];
    });
  } else if (query.startsWith("@")) {
    all = input.lines.flatMap((line, index) => {
      const name = line.kind === "del" ? undefined : DECLARATION.exec(line.text)?.[1];
      return name?.toLowerCase().includes(rest) ? [{ kind: "symbol" as const, key: `s${index}`, name, index, line: line.targetLine }] : [];
    });
  } else if (!query.startsWith("#")) {
    const parsed = parseSearch(query);
    all = rankFiles(input.files, query, { recent: input.recent, isViewed: input.isViewed }).map((file) => ({
      kind: "file", key: file.path, file, ranges: matchFile(file, parsed)!.ranges, line: parsed.line,
    }));
  }
  return { items: all.slice(0, LIMIT), total: all.length };
}
