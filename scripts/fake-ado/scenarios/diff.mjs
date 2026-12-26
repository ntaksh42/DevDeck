// Diff scenario: one review PR whose files are the awkward cases of the file
// review. `pnpm tauri:fake -- --scenario diff`; `pnpm fake-ado:next` pushes a
// third update while the review is open.

import * as inbox from "./inbox.mjs";

export const { ME, TEAM, PROJECT, REPO } = inbox;
const TANAKA = { id: "33333333-3333-4333-8333-333333333333", displayName: "Tanaka Hiro", uniqueName: "tanaka@fake.example" };

const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const rows = (count, line) => Array.from({ length: count }, (_, index) => line(index + 1)).join("\n") + "\n";

const SERVICE = Array.from({ length: 30 }, (_, block) => [
  `export class Service${block + 1} {`,
  `  // ${block + 1} 番目のサービス`,
  `  run(input: string, retries = ${block}) {`,
  "    if (!input) {",
  "      return null;",
  "    }",
  "",
  `    return this.send(input, retries, "service-${block + 1}");`,
  "  }",
  "}",
  "",
]).flat();
const serviceAt = (edits, added = []) => {
  const lines = [...SERVICE];
  for (const [line, text] of edits) lines[line - 1] = text;
  return [...added, ...lines].join("\n") + "\n";
};
const SERVICE_EDITS = [
  [8, '    return this.send(input, retries, "service-one");'],
  [63, "    // 空白 と 全角　空白"],
  [173, "      return undefined;"],
  [305, "      return this.fallback(input);"],
];

const WIDE = rows(30, (n) => `const wide${n} = "${"とても長い行の折り返しと横スクロール ".repeat(n % 5 === 0 ? 12 : 1)}${n}";`);
const PYTHON = rows(40, (n) => (n % 4 === 1 ? `def step_${n}(value):` : `    value = value + ${n}`));
const MARKDOWN = "# 設計\n\n最初の段落です。\n\n| 項目 | 値 |\n| --- | --- |\n| 再試行 | 3 |\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n- 一つ目\n- 二つ目\n";

/** path -> contents at the base and after each push; null where the file does not exist. */
const FILES = {
  "/src/service.ts": [SERVICE.join("\n") + "\n", serviceAt(SERVICE_EDITS), serviceAt(SERVICE_EDITS, ["// 追加の先頭行", ""]), serviceAt(SERVICE_EDITS, ["// 追加の先頭行", "// もう 1 行", ""])],
  "/src/rewritten.ts": [rows(12000, (n) => `  old value number ${n};`), rows(12000, (n) => `  new value number ${n};`)],
  "/src/long.ts": [rows(3000, (n) => `const item${n} = ${n};`), rows(3000, (n) => (n % 500 === 0 ? `const item${n} = ${n} * 2;` : `const item${n} = ${n};`))],
  "/src/bundle.js": [`var a=1;${"function f(x){return x+1}".repeat(7000)}\n`, `var a=2;${"function f(x){return x+1}".repeat(7000)}var z=0;\n`],
  "/src/wide.ts": [WIDE, WIDE.replace("wide10 ", "wider10 ")],
  "/src/spaces.py": [PYTHON, PYTHON.replace(/^ {4}/gm, "        ")],
  "/src/line-ends.txt": ["one\ntwo\nthree\n", "one\r\ntwo\r\nthree\r\n"],
  "/src/no-newline.txt": ["one\ntwo\n", "one\ntwo"],
  "/src/__init__.py": [null, ""],
  "/src/added.go": [null, "package main\n\nfunc main() {\n\tprintln(\"hi\")\n}\n"],
  "/src/removed.cs": ["class Removed\n{\n}\n", null],
  "/src/new-name.ts": [null, "export const name = 2;\nexport const kept = true;\n"],
  "/src/old-name.ts": ["export const name = 1;\nexport const kept = true;\n", null],
  "/docs/設計.md": [MARKDOWN, MARKDOWN.replace("| 3 |", "| 5 |").replace("最初の段落", "最初の段落 (改訂)")],
};
const RENAMED = { "/src/new-name.ts": "/src/old-name.ts" };

const commitOf = (push) => String(push).repeat(40);
const contentAt = (path, push) => {
  const versions = FILES[path];
  return versions ? versions[Math.min(push, versions.length - 1)] : null;
};

function changeEntries(from, to) {
  const paths = Object.keys(FILES);
  return paths.flatMap((path, index) => {
    if (Object.values(RENAMED).includes(path)) return [];
    const before = contentAt(path, from);
    const after = contentAt(path, to);
    const original = from === 0 ? RENAMED[path] : undefined;
    if (before === after) return [];
    const changeType = original ? "edit, rename" : before == null ? "add" : after == null ? "delete" : "edit";
    return [{
      changeTrackingId: index + 1,
      changeType,
      item: changeType === "delete" ? {} : { path, objectId: `${index}-${Math.min(to, FILES[path].length - 1)}` },
      ...(original || changeType === "delete" ? { originalPath: original ?? path } : {}),
    }];
  });
}

let nextId = 1000;
const comment = (author, content, minutes) => ({ id: ++nextId, parentCommentId: 0, content, commentType: "text", author, publishedDate: ago(minutes), isDeleted: false });
const on = (filePath, side, first, last = first) => ({
  filePath,
  [`${side}FileStart`]: { line: first[0], offset: first[1] },
  [`${side}FileEnd`]: { line: last[0], offset: last[1] },
});
const thread = (id, status, context, comments) => ({ id, status, isDeleted: false, comments, threadContext: context });

export function createState(options = {}) {
  const pr = {
    pullRequestId: 301,
    title: "Diff の確認用: 行の多いファイルと特殊なファイル",
    description: "Fake PR for the diff scenario.",
    status: "active",
    creationDate: ago(300),
    createdBy: TANAKA,
    repository: REPO,
    sourceRefName: "refs/heads/feature/diff",
    targetRefName: "refs/heads/main",
    isDraft: false,
    mergeStatus: "succeeded",
    lastMergeSourceCommit: { commitId: commitOf(2) },
    lastMergeTargetCommit: { commitId: commitOf(0) },
    reviewers: [{ ...ME, vote: 0, isRequired: true }],
    threads: [
      thread(1, "active", on("/src/service.ts", "right", [10, 12], [10, 21]), [comment(TANAKA, "この送信は再試行されますか", 200)]),
      thread(2, "active", on("/src/service.ts", "right", [100, 1], [103, 5]), [comment(TANAKA, "変更していない行へのコメントです", 190)]),
      thread(3, "fixed", on("/src/service.ts", "right", [175, 1]), [comment(ME, "undefined で良いですか", 180), comment(TANAKA, "はい", 170)]),
      thread(4, "active", on("/src/service.ts", "left", [8, 1]), [comment(ME, "消した行へのコメントです", 160)]),
      thread(5, "active", on("/src/service.ts", "right", [10, 1]), [comment(ME, "```suggestion\n    return this.send(input, retries, \"service-1\");\n```", 150)]),
      thread(6, "active", null, [comment(TANAKA, "全体へのコメントです", 140)]),
    ],
  };
  return { stage: 0, prs: [pr], workItems: [], pushes: 2, options };
}

export function advance(state) {
  if (state.stage !== 0) return null;
  state.stage = 1;
  state.pushes = 3;
  state.prs[0].lastMergeSourceCommit = { commitId: commitOf(3) };
  return "stage 1: a third push on !301";
}

export const wiqlIds = () => ({ ids: [] });

/** What the server needs to answer the file review: updates, their files and the files' text. */
export const git = {
  iterations: (state) => Array.from({ length: state.pushes }, (_, index) => ({
    id: index + 1,
    description: `Push ${index + 1}`,
    author: TANAKA,
    createdDate: ago(280 - index * 60),
    sourceRefCommit: { commitId: commitOf(index + 1) },
    commonRefCommit: { commitId: commitOf(0) },
  })),
  changes: (_state, iteration, compareTo) => changeEntries(compareTo, iteration),
  commits: (state) => Array.from({ length: state.pushes }, (_, index) => ({
    commitId: commitOf(state.pushes - index),
    comment: `Push ${state.pushes - index}`,
    author: { name: TANAKA.displayName, email: TANAKA.uniqueName, date: ago(280 - (state.pushes - index - 1) * 60) },
  })),
  /** Null when the file is not there at that commit. */
  content: (path, commitId) => (/^(\d)\1{39}$/.test(commitId) ? contentAt(path, Number(commitId[0])) : null),
};
