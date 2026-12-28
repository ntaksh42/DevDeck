// Huge scenario: one review PR of 600 rewritten source files, just under 60,000
// characters each (both sides together). `pnpm tauri:fake -- --scenario huge`.
// Every file repeats a few dozen statements in another order, as generated
// code and resource files do: the slowest kind of file to compare.

import * as diff from "./diff.mjs";

export const { ME, TEAM, PROJECT, REPO, advance, wiqlIds } = diff;

const AREAS = ["Billing", "Catalog", "Gateway", "Identity", "Orders", "Reports"];
const FILES = Array.from({ length: 600 }, (_, index) => {
  const area = AREAS[index % AREAS.length];
  return `/src/${area}/Generated/${area}Mapping${String(index).padStart(3, "0")}.cs`;
});
const FIELDS = ["Id", "Name", "Status", "Amount", "Region", "Owner", "Created", "Updated"];
const STATEMENTS = FIELDS.flatMap((field) => [
  `    row.${field} = src.${field};`,
  `    Check(row.${field});`,
  `    if (src.${field} == null)`,
  `    log.Add("${field}");`,
  `    Map(${field});`,
]);

/** Always the same file for the same path and commit. */
function source(path, commit) {
  let seed = [...(path + commit[0])].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  const lines = Array.from({ length: 1150 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return STATEMENTS[(seed >>> 8) % STATEMENTS.length];
  });
  return ["public static class Mapping", "{", ...lines, "}", ""].join("\n");
}

export function createState(options) {
  const state = diff.createState(options);
  state.prs[0].title = "超巨大 PR: 生成コード 600 ファイルの書き換え";
  state.prs[0].threads = [];
  return state;
}

export const git = {
  ...diff.git,
  changes: () => FILES.map((path, index) => ({ changeTrackingId: index + 1, changeType: "edit", item: { path, objectId: `huge-${index}` } })),
  content: (path, commit) => (FILES.includes(path) ? source(path, commit) : null),
};
