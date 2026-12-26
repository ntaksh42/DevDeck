// Inbox use-case scenario with a lot of data: PRs in 4 repositories and work
// items in 3 projects, told in stages like a working day.
//   pnpm tauri:fake --scenario inbox-bulk --fresh
//
//   stage 0  what is already waiting when you open the app (12 open)
//   stage 1  morning: replies, mentions, review requests, assignments (53)
//   stage 2  afternoon: follow-ups on the same conversations; some are
//            resolved, completed, abandoned, closed or deleted meanwhile (64)
//   stage 3  incident: many short messages at once (88)
//
// At every step (and after the last one) people also answer what you posted
// from DevDeck, so a conversation you replied to comes back.
// The data is in inbox-bulk/. Sync the app between two
// steps, and let the sync finish first: one that is under way sees half a step.

import * as inbox from "./inbox.mjs";
import { MINE, REQUESTS, REVIEWS } from "./inbox-bulk/pull-requests.mjs";
import { BURST, ITEMS } from "./inbox-bulk/work-items.mjs";

export const { ME, TEAM } = inbox;
const person = (digit, displayName, account) => ({
  id: `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`,
  displayName,
  uniqueName: `${account}@fake.example`,
});
const WHO = {
  me: ME,
  team: TEAM,
  tanaka: person("3", "Tanaka Hiro", "tanaka"),
  suzuki: person("4", "Suzuki Mei", "suzuki"),
  grace: person("5", "Grace Kim", "grace"),
  sato: person("6", "佐藤 健", "sato"),
  ito: person("7", "伊藤 さくら", "ito"),
  chen: person("8", "Chen Wei", "chen"),
  priya: person("9", "Priya Nair", "priya"),
  watanabe: person("a", "渡辺 直樹", "watanabe"),
};
export const PEOPLE = Object.values(WHO);
const nameOf = (id) => Object.keys(WHO).find((who) => WHO[who].id === id);

const PROJECT_OF = {
  platform: { id: "p-platform", name: "Platform" },
  mobile: { id: "p-mobile", name: "Mobile" },
  data: { id: "p-data", name: "Data" },
};
export const PROJECTS = Object.values(PROJECT_OF);
export const PROJECT = PROJECT_OF.platform;
const repo = (id, name, project) => ({ id, name, project, defaultBranch: "refs/heads/main" });
const REPO_OF = {
  api: repo("r-api", "api-gateway", PROJECT_OF.platform),
  web: repo("r-web", "web-portal", PROJECT_OF.platform),
  mobile: repo("r-mobile", "mobile-app", PROJECT_OF.mobile),
  billing: repo("r-billing", "billing-batch", PROJECT_OF.data),
};
export const REPOS = Object.values(REPO_OF);
export const REPO = REPO_OF.api;

const LAST_STAGE = 3;
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const NAMES = new RegExp(`\\{(${Object.keys(WHO).join("|")})\\}`, "g");
const forPr = (text) => text.replace(NAMES, (_, who) => `@<${WHO[who].id}>`);
// `#5002` is a link in a work item comment, as the web UI writes it.
const forWorkItem = (text) => `<div>${text
  .replace(/#(5\d{3})\b/g, (label, id) =>
    `<a href="https://dev.azure.com/fake/_workitems/edit/${id}" data-vss-mention="version:1.0">${label}</a>`)
  .replace(NAMES, (_, who) =>
    `<a href="#" data-vss-mention="version:2.0,${WHO[who].id}">@${WHO[who].displayName}</a>`)}</div>`;

// Above every id in the conversation, including the ones the server gave to
// what you posted: a lower id would count as already read.
const nextId = (list) => Math.max(0, ...list.map((entry) => entry.id)) + 1;

function say(thread, who, text, minutes) {
  thread.comments.push({
    id: nextId(thread.comments),
    parentCommentId: thread.comments.length ? 1 : 0,
    content: forPr(text),
    commentType: "text",
    author: WHO[who],
    publishedDate: ago(minutes),
    isDeleted: false,
  });
}

function touch(item, who, minutes = 0) {
  item.fields["System.ChangedDate"] = ago(minutes);
  item.fields["System.ChangedBy"] = WHO[who];
}

function sayOnItem(item, who, text, minutes) {
  const html = forWorkItem(text);
  item.comments.push({ id: nextId(item.comments), text: html, renderedText: html, createdDate: ago(minutes), createdBy: WHO[who], reactions: [] });
  touch(item, who, minutes);
}

// --- Files -----------------------------------------------------------------

// Fixed lines around the change, so the comment has code on both sides.
const HEAD = 11;
function fileText(spec, side) {
  const mark = spec.file.endsWith(".py") ? "#" : "//";
  const name = spec.file.split("/").pop();
  const rows = (from) => Array.from({ length: HEAD }, (_, i) => (i % 4 === 3 ? "" : `${mark} ${name} ${from + i}`));
  const changed = spec.code
    .filter((line) => line[0] !== (side === "head" ? "-" : "+"))
    .map((line) => line.slice(1));
  return [...rows(1), ...changed, ...rows(100)].join("\n") + "\n";
}
const lineOfChange = (spec) => {
  const before = spec.code.slice(0, spec.code.findIndex((line) => line[0] === "+"));
  return HEAD + 1 + before.filter((line) => line[0] !== "-").length;
};
const commitOf = (id, side) => `${String(id).padStart(8, "0")}${(side === "head" ? "a" : "b").repeat(32)}`;

const SPECS = [
  ...REVIEWS,
  ...MINE.map((spec) => ({ ...spec, by: "me" })),
  ...REQUESTS.map(([id, from, repository, by, title, required, viaTeam]) => ({
    id, from, repo: repository, by, title, required, viaTeam, threads: [],
    file: "/CHANGELOG.md",
    code: [" # Changelog", " ", `+- ${title}`],
  })),
];
const specOf = (id) => SPECS.find((spec) => spec.id === id);

/** What the server needs to answer the file review. Every PR has one push. */
export const git = {
  iterations: (_state, id) => {
    const spec = specOf(id);
    return spec && [{
      id: 1,
      description: spec.title,
      author: WHO[spec.by],
      createdDate: ago(600),
      sourceRefCommit: { commitId: commitOf(id, "head") },
      commonRefCommit: { commitId: commitOf(id, "base") },
    }];
  },
  changes: (_state, _iteration, _compareTo, id) => {
    const spec = specOf(id);
    return spec && [{ changeTrackingId: 1, changeType: "edit", item: { path: spec.file, objectId: commitOf(id, "head") } }];
  },
  commits: (_state, id) => {
    const spec = specOf(id);
    return spec && [{
      commitId: commitOf(id, "head"),
      comment: spec.title,
      author: { name: WHO[spec.by].displayName, email: WHO[spec.by].uniqueName, date: ago(600) },
    }];
  },
  /** Null when the file is not there at that commit. */
  content: (path, commitId) => {
    const match = /^(\d{8})([ab])\2{31}$/.exec(commitId ?? "");
    const spec = match && specOf(Number(match[1]));
    return spec && spec.file === path ? fileText(spec, match[2] === "a" ? "head" : "base") : null;
  },
};

// --- State -----------------------------------------------------------------

function reviewersOf(spec) {
  const reviewer = (who, vote = 0, isRequired = false) => ({ ...WHO[who], vote, isRequired });
  if (spec.by === "me") {
    return [reviewer("suzuki", spec.vote, true), reviewer("tanaka", spec.changesRequested ? -5 : 0)];
  }
  const asked = spec.viaTeam ? { ...reviewer("team"), isContainer: true } : reviewer("me", spec.vote, Boolean(spec.required));
  return [asked, reviewer(spec.by === "ito" ? "chen" : "ito")];
}

function buildPr(spec, minutes) {
  const links = (spec.wi ?? []).map((id) => `AB#${id}`).join(" ");
  return {
    pullRequestId: spec.id,
    title: spec.title,
    description: `## 変更内容\n\n- ${spec.title}\n- 変更したファイル: \`${spec.file}\`\n\n## 確認したこと\n\n1. 単体テスト\n2. 手元での動作\n${links ? `\n関連: ${links}\n` : ""}`,
    status: "active",
    creationDate: ago(minutes),
    createdBy: WHO[spec.by],
    repository: REPO_OF[spec.repo],
    sourceRefName: `refs/heads/${spec.by === "me" ? "you" : spec.by}/${spec.id}`,
    targetRefName: "refs/heads/main",
    isDraft: Boolean(spec.draft),
    mergeStatus: "succeeded",
    lastMergeSourceCommit: { commitId: commitOf(spec.id, "head") },
    lastMergeTargetCommit: { commitId: commitOf(spec.id, "base") },
    reviewers: reviewersOf(spec),
    threads: [],
  };
}

function buildItem(spec, minutes) {
  const relation = (rel, name, id) => ({ rel, url: `https://dev.azure.com/fake/_apis/wit/workItems/${id}`, attributes: { name } });
  return {
    id: spec.id,
    fields: {
      "System.Id": spec.id,
      "System.Title": spec.title,
      "System.WorkItemType": spec.type,
      "System.State": "Active",
      "System.Reason": "New",
      "System.AssignedTo": WHO[spec.to],
      "System.CreatedBy": WHO.grace,
      "System.CreatedDate": ago(minutes + 3000),
      "System.ChangedDate": ago(minutes),
      "System.ChangedBy": WHO[spec.to],
      "System.TeamProject": PROJECT_OF[spec.project].name,
      "System.Tags": spec.priority === 1 ? "urgent" : "",
      "Microsoft.VSTS.Common.Priority": spec.priority,
      "System.Description": `<div>${(spec.about ?? [spec.title]).map((line) => `<p>${line}</p>`).join("")}<ul><li>影響範囲を確認する</li><li>対応後に結果をコメントへ残す</li></ul></div>`,
    },
    relations: [
      ...(spec.parent ? [relation("System.LinkTypes.Hierarchy-Reverse", "Parent", spec.parent)] : []),
      ...(spec.relates ?? []).map((id) => relation("System.LinkTypes.Related", "Related", id)),
    ],
    comments: [],
  };
}

/** Minutes ago of a scripted comment: hours for stage 0, just now afterwards. */
const minutesAt = (stage, index, count) => (stage === 0 ? 200 + (count - index) * 17 : count - index);

function openThread(pr, status, threadContext) {
  const thread = { id: nextId(pr.threads), status, isDeleted: false, comments: [], threadContext };
  pr.threads.push(thread);
  return thread;
}

function playPr(state, spec, stage) {
  if ((spec.from ?? 0) === stage) state.prs.push(buildPr(spec, stage === 0 ? 1500 + (spec.id % 100) * 45 : 30));
  const pr = state.prs.find((candidate) => candidate.pullRequestId === spec.id);
  if (!pr) return;
  for (const script of spec.threads) {
    const lines = script.talk.filter(([at]) => at === stage);
    let thread = state.threadOf.get(script);
    if (!thread && lines.length) {
      const line = lineOfChange(spec);
      thread = openThread(pr, script.status ?? "active", script.on
        ? { filePath: spec.file, rightFileStart: { line, offset: 1 }, rightFileEnd: { line, offset: 2 } }
        : null);
      state.threadOf.set(script, thread);
    }
    lines.forEach(([, who, text], n) => say(thread, who, text, minutesAt(stage, n, lines.length)));
    if (script.resolve === stage) thread.status = "fixed";
    if (script.delete === stage) thread.comments[0].isDeleted = true;
  }
  if (spec.close?.[0] === stage) {
    pr.status = spec.close[1];
    pr.closedDate = ago(1);
  }
}

function playItem(state, spec, stage) {
  if ((spec.from ?? 0) === stage) state.workItems.push(buildItem(spec, 600));
  const item = state.workItems.find((candidate) => candidate.id === spec.id);
  if (!item) return;
  const lines = (spec.talk ?? []).filter(([at]) => at === stage);
  lines.forEach(([, who, text], n) => sayOnItem(item, who, text, minutesAt(stage, n, lines.length)));
  if (spec.assign?.[0] === stage) {
    item.fields["System.AssignedTo"] = ME;
    touch(item, spec.assign[1]);
  }
  if (spec.unassign === stage) {
    item.fields["System.AssignedTo"] = WHO.ito;
    touch(item, "ito");
  }
  if (spec.close?.[0] === stage) {
    item.fields["System.State"] = spec.close[1];
    touch(item, "grace");
  }
}

function play(state, stage) {
  for (const spec of SPECS) playPr(state, spec, stage);
  for (const spec of ITEMS) playItem(state, spec, stage);
  if (stage === LAST_STAGE) {
    for (const [id, who, text] of BURST) {
      say(openThread(state.prs.find((pr) => pr.pullRequestId === id), "active", null), who, text, 1);
    }
  }
  // Tells your scripted comments apart from the ones you post in the app.
  for (const { comments } of [...state.prs.flatMap((pr) => pr.threads), ...state.workItems]) {
    comments.forEach((comment) => state.scripted.add(comment));
  }
}

const ANSWERS = [
  "ありがとうございます。その方針で進めます",
  "確認しました。1 点だけ、テストも必要でしょうか？",
  "{me} 直しました。もう一度見てもらえますか",
];

/** Someone answers every conversation whose last comment you posted from DevDeck. */
function answerYou(state) {
  const posted = (comment) => comment && (comment.author ?? comment.createdBy).id === ME.id && !state.scripted.has(comment);
  const lastOther = (authors) => nameOf(authors.findLast((author) => author.id !== ME.id)?.id);
  let count = 0;
  const answer = () => ANSWERS[count++ % ANSWERS.length];
  for (const pr of state.prs.filter((candidate) => candidate.status === "active")) {
    for (const thread of pr.threads.filter((candidate) => candidate.status === "active")) {
      if (!posted(thread.comments.at(-1))) continue;
      const author = nameOf(pr.createdBy.id);
      const who = lastOther(thread.comments.map((comment) => comment.author)) ?? (author === "me" ? "suzuki" : author);
      say(thread, who, answer(), 0);
    }
  }
  for (const item of state.workItems) {
    if (!posted(item.comments.at(-1))) continue;
    sayOnItem(item, lastOther(item.comments.map((comment) => comment.createdBy)) ?? "tanaka", answer(), 0);
  }
  return count;
}

export function createState(options = {}) {
  const state = { stage: 0, prs: [], workItems: [], options, threadOf: new Map(), scripted: new WeakSet() };
  play(state, 0);
  return state;
}

export function advance(state) {
  const answered = answerYou(state);
  const moved = state.stage < LAST_STAGE;
  if (!moved && !answered) return null;
  if (moved) {
    state.stage += 1;
    play(state, state.stage);
  }
  const what = moved ? ["", "morning", "afternoon", "incident"][state.stage] : "no new stage";
  return `stage ${state.stage}: ${what}; ${answered} answer(s) to what you posted`;
}

/** Ids a WIQL query returns, within `project` when the query is scoped to one. */
export function wiqlIds(state, query, project) {
  const q = query.toLowerCase();
  const scope = PROJECTS.find(({ id, name }) => [id, name.toLowerCase()].includes(project));
  const ids = (matches) => ({
    ids: state.workItems
      .filter((item) => (!scope || item.fields["System.TeamProject"] === scope.name) && matches(item))
      .sort((a, b) => b.fields["System.ChangedDate"].localeCompare(a.fields["System.ChangedDate"]))
      .map((item) => item.id),
  });
  if (q.includes("@recentmentions")) {
    if (state.options.rejectRecentMentions) return { error: "TF51005: The query references a field that does not exist. (@RecentMentions)" };
    return ids((item) => item.comments.some((comment) => comment.text.includes(ME.id)));
  }
  if (q.includes("ever @me")) return ids((item) => item.comments.some((comment) => comment.createdBy.id === ME.id));
  if (q.includes("[system.assignedto] = @me")) {
    return ids((item) => item.fields["System.AssignedTo"]?.id === ME.id && item.fields["System.State"] !== "Closed");
  }
  return ids(() => true);
}
