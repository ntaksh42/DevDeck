// A fake Azure DevOps REST server for trying DevDeck's desktop app with
// scenario data. It answers the requests the background sync and the Inbox
// make; anything else gets an empty list so the app keeps working, and is
// logged so missing routes are easy to spot.
//
// Control routes (not part of Azure DevOps):
//   POST /_fake/next   move the scenario to its next stage
//   GET  /_fake/state  the current stage

import http from "node:http";
import { applyWorkItemPatch, findPeople } from "./work-item-updates.mjs";

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
};

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const withoutThreads = ({ threads, ...pr }) => pr;
const withoutComments = ({ comments, updates, ...item }) => ({ rev: 1, ...item });

/**
 * Starts the server for `scenario` (a module exporting createState / advance /
 * wiqlIds / ME / TEAM / PROJECT / REPO, `git` when its PRs have files, and
 * PROJECTS / REPOS / PEOPLE when it has more than one of them).
 * Resolves with the http.Server.
 */
export function startFakeAdo({ scenario, org, port, options, log = console.log }) {
  const state = scenario.createState(options);
  const { ME, TEAM, PROJECT, REPO, PROJECTS = [PROJECT], REPOS = [REPO], PEOPLE = [ME], git } = scenario;
  // A path segment is an id or a name, already in lower case.
  const isNamed = (thing, segment) => [thing.id, thing.name].some((value) => value.toLowerCase() === decodeURIComponent(segment));
  const list = (value = []) => ({ count: value.length, value });
  const itemOf = (id) => state.workItems.find((w) => w.id === Number(id));
  const users = PEOPLE.filter((person) => person.uniqueName);
  let commentSeq = 900_000;
  // Above the ids a scenario added after your last post, too.
  const nextCommentId = (comments) => (commentSeq = Math.max(commentSeq, ...comments.map((comment) => comment.id)) + 1);

  const routes = [
    ["GET", /^\/_apis\/connectiondata$/, () => ({
      authenticatedUser: {
        id: ME.id,
        providerDisplayName: ME.displayName,
        descriptor: "aad.fake-me",
        properties: { Account: { $value: ME.uniqueName } },
      },
    })],
    ["GET", /^\/_apis\/projects$/, () => list(PROJECTS)],
    ["GET", /^\/_apis\/identities$/, (_m, url) => {
      const ids = url.searchParams.get("identityIds")?.toLowerCase().split(",");
      if (ids) {
        return list(PEOPLE.filter((person) => ids.includes(person.id)).map(({ id, displayName }) => ({
          id, displayName, ...(id === ME.id ? { memberOf: [TEAM.descriptor] } : {}),
        })));
      }
      if (url.searchParams.get("descriptors")) {
        return { count: 1, value: [{ id: TEAM.id, displayName: TEAM.displayName, descriptor: TEAM.descriptor }] };
      }
      return list(findPeople(users, url.searchParams.get("filterValue")));
    }],
    // The people an assignee or a mention is picked from.
    ["POST", /^\/_apis\/identitypicker\/identities$/, (_m, _url, body) => ({
      results: [{
        queryToken: body.query ?? "",
        identities: findPeople(users, body.query).map(({ id, displayName, uniqueName }) => ({
          entityId: `vss.ds.v1.ims.user.${id}`, entityType: "User", localId: id, displayName, mail: uniqueName, signInAddress: uniqueName, active: true,
        })),
      }],
    })],
    ["GET", /^\/([^/]+)\/_apis\/git\/repositories$/, (m) => list(REPOS.filter((repo) => isNamed(repo.project, m[1])))],
    ["GET", /^\/([^/]+)\/_apis\/git\/(?:repositories\/([^/]+)\/)?pullrequests$/, (m, url) => {
      const reviewer = url.searchParams.get("searchCriteria.reviewerId");
      const creator = url.searchParams.get("searchCriteria.creatorId");
      const status = url.searchParams.get("searchCriteria.status") ?? "active";
      const matching = state.prs
        .filter((pr) => isNamed(pr.repository.project, m[1]) && (!m[2] || isNamed(pr.repository, m[2])))
        .filter((pr) => status === "all" || pr.status === status)
        .filter((pr) => !reviewer || pr.reviewers.some((r) => r.id === reviewer))
        .filter((pr) => !creator || pr.createdBy.id === creator)
        .map(withoutThreads);
      const skip = Number(url.searchParams.get('$skip') ?? 0);
      const top = Number(url.searchParams.get('$top') ?? matching.length);
      const value = matching.slice(skip, skip + top);
      return { count: value.length, value };
    }],
    ["GET", /^\/(?:[^/]+\/)?_apis\/git\/(?:repositories\/[^/]+\/)?pullrequests\/(\d+)$/, (m) => {
      const pr = state.prs.find((p) => p.pullRequestId === Number(m[1]));
      return pr ? withoutThreads(pr) : null;
    }],
    ["GET", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/threads$/, (m) => {
      const pr = state.prs.find((p) => p.pullRequestId === Number(m[1]));
      return { count: pr?.threads.length ?? 0, value: pr?.threads ?? [] };
    }],
    ["POST", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/threads$/, (m, _url, body) => {
      const pr = state.prs.find((p) => p.pullRequestId === Number(m[1]));
      if (!pr) return null;
      const added = {
        id: Math.max(0, ...pr.threads.map((thread) => thread.id)) + 1,
        status: 'active',
        isDeleted: false,
        threadContext: body.threadContext ?? null,
        comments: (body.comments ?? []).map((comment) => ({
          id: ++commentSeq,
          parentCommentId: comment.parentCommentId ?? 0,
          content: comment.content ?? '',
          commentType: 'text',
          author: ME,
          publishedDate: new Date().toISOString(),
          isDeleted: false,
        })),
      };
      pr.threads.push(added);
      return added;
    }],
    ["POST", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/threads\/(\d+)\/comments$/, (m, _url, body) => {
      const thread = state.prs.find((p) => p.pullRequestId === Number(m[1]))?.threads.find((t) => t.id === Number(m[2]));
      if (!thread) return null;
      const added = {
        id: nextCommentId(thread.comments),
        parentCommentId: body.parentCommentId ?? 0,
        content: body.content ?? "",
        commentType: "text",
        author: ME,
        publishedDate: new Date().toISOString(),
        isDeleted: false,
      };
      thread.comments.push(added);
      return added;
    }],
    // Read before a reply is posted, to find the comment it answers.
    ["GET", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/threads\/(\d+)$/, (m) =>
      state.prs.find((p) => p.pullRequestId === Number(m[1]))?.threads.find((t) => t.id === Number(m[2])) ?? null],
    ["PUT", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/reviewers\/([^/]+)$/, (m, _url, body) => {
      const pr = state.prs.find((p) => p.pullRequestId === Number(m[1]));
      if (!pr) return null;
      let reviewer = pr.reviewers.find((r) => r.id === m[2]);
      if (!reviewer) {
        reviewer = { ...(PEOPLE.find((person) => person.id === m[2]) ?? { id: m[2] }), vote: 0, isRequired: false };
        pr.reviewers.push(reviewer);
      }
      reviewer.vote = body.vote ?? 0;
      reviewer.isRequired = body.isRequired ?? reviewer.isRequired;
      return reviewer;
    }],
    ["PATCH", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/threads\/(\d+)$/, (m, _url, body) => {
      const thread = state.prs.find((p) => p.pullRequestId === Number(m[1]))?.threads.find((t) => t.id === Number(m[2]));
      if (!thread) return null;
      if (body.status) thread.status = body.status;
      return thread;
    }],
    // Only scenarios with files (`git`) answer the file review.
    ["GET", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/iterations$/, (m) => list(git?.iterations(state, Number(m[1])))],
    ["GET", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/iterations\/(\d+)\/changes$/, (m, url) => ({
      changeEntries: git?.changes(state, Number(m[2]), Number(url.searchParams.get("$compareTo") ?? 0), Number(m[1])) ?? [],
    })],
    ["GET", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullrequests\/(\d+)\/commits$/, (m) => list(git?.commits(state, Number(m[1])))],
    ["GET", /^\/[^/]+\/_apis\/git\/repositories\/[^/]+\/items$/, (_m, url) => {
      const content = git?.content(url.searchParams.get("path"), url.searchParams.get("versionDescriptor.version"));
      return content == null ? null : { path: url.searchParams.get("path"), content, contentMetadata: { isBinary: false } };
    }],
    ["POST", /^(?:\/([^/]+))?\/_apis\/wit\/wiql$/, (m, _url, body) => {
      const result = scenario.wiqlIds(state, body.query ?? "", m[1] && decodeURIComponent(m[1]));
      if (result.error) return { status: 400, body: { message: result.error, typeKey: "WorkItemTrackingQueryException" } };
      return { workItems: result.ids.map((id) => ({ id })) };
    }],
    ["POST", /^(?:\/[^/]+)?\/_apis\/wit\/workitemsbatch$/, (_m, _url, body) => {
      const ids = new Set(body.ids ?? []);
      const value = state.workItems.filter((w) => ids.has(w.id)).map(withoutComments);
      return { count: value.length, value };
    }],
    ["GET", /^\/[^/]+\/_apis\/wit\/workitems\/(\d+)$/, (m) => {
      const item = itemOf(m[1]);
      return item ? withoutComments(item) : null;
    }],
    ["PATCH", /^\/[^/]+\/_apis\/wit\/workitems\/(\d+)$/, (m, _url, body) => {
      const item = itemOf(m[1]);
      if (!item) return null;
      const refused = applyWorkItemPatch(item, body, { me: ME, users });
      return refused ?? withoutComments(item);
    }],
    ["GET", /^\/[^/]+\/_apis\/wit\/workitems\/(\d+)\/updates$/, (m, url) => {
      const skip = Number(url.searchParams.get("$skip") ?? 0);
      return list((itemOf(m[1])?.updates ?? []).slice(skip, skip + Number(url.searchParams.get("$top") ?? 200)));
    }],
    ["GET", /^(?:\/[^/]+)*\/_apis\/wit\/workitemtypes\/[^/]+\/states$/, () => ({ count: 4, value: ["New", "Active", "Resolved", "Closed"].map((name) => ({ name })) })],
    ["GET", /^\/[^/]+\/_apis\/wit\/workitems\/(\d+)\/comments$/, (m, url) => {
      const comments = state.workItems.find((w) => w.id === Number(m[1]))?.comments ?? [];
      // Azure DevOps lists comments newest first.
      // Links to other work items lead to this server, as its other URLs do.
      const here = (html) => html.replaceAll("https://dev.azure.com/fake/", `${url.origin}/${org}/`);
      const ordered = [...comments].sort((a, b) => b.id - a.id)
        .map((comment) => ({ ...comment, text: here(comment.text), renderedText: here(comment.renderedText) }));
      return { totalCount: ordered.length, count: ordered.length, comments: ordered };
    }],
    ["POST", /^\/[^/]+\/_apis\/wit\/workitems\/(\d+)\/comments$/, (m, _url, body) => {
      const item = state.workItems.find((w) => w.id === Number(m[1]));
      if (!item) return null;
      const added = { id: nextCommentId(item.comments), text: body.text ?? "", renderedText: body.text ?? "", createdDate: new Date().toISOString(), createdBy: ME, reactions: [] };
      item.comments.push(added);
      item.fields["System.ChangedDate"] = added.createdDate;
      return added;
    }],
  ];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === "/_fake/next" && req.method === "POST") {
      const step = scenario.advance(state);
      log(step ? `[fake-ado] ${step}` : "[fake-ado] already at the last stage");
      return json(res, 200, { stage: state.stage, changed: step });
    }
    if (url.pathname === "/_fake/state") return json(res, 200, { stage: state.stage });

    const prefix = `/${org.toLowerCase()}`;
    const lower = url.pathname.toLowerCase().replace(/\/+$/, "");
    if (!lower.startsWith(prefix)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(`<p>DevDeck fake Azure DevOps (${req.method} ${url.pathname})</p>`);
    }
    // Paths are matched in lower case: Azure DevOps routes are case-insensitive
    // and the client mixes `pullRequests` / `pullrequests`, `workItems` / `workitems`.
    const path = lower.slice(prefix.length) || "/";
    const body = ["POST", "PATCH", "PUT"].includes(req.method) ? await readBody(req) : {};
    for (const [method, pattern, handler] of routes) {
      const match = method === req.method && path.match(pattern);
      if (!match) continue;
      const result = handler(match, url, body);
      if (result === null) return json(res, 404, { message: `not found: ${url.pathname}` });
      if (result?.status && result?.body) return json(res, result.status, result.body);
      return json(res, 200, result);
    }
    log(`[fake-ado] unhandled ${req.method} ${url.pathname}${url.search} -> empty list`);
    return json(res, 200, { count: 0, value: [] });
  });

  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
