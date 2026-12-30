import { beforeEach, expect, it } from "vitest";
import { markSeen } from "./lastSeen";
import { commitReadBefore, markRead, prepareReadCommits, READ_COMMITS_LIMIT, READ_COMMITS_STORAGE_KEY } from "./readCommits";

beforeEach(() => window.localStorage.clear());

it("remembers the commit before a push, also after the push was read", () => {
  expect(commitReadBefore("pushed", "c2")).toBeNull();
  markRead("pushed", "c1");
  expect(commitReadBefore("pushed", "c1")).toBeNull();
  expect(commitReadBefore("pushed", "c2")).toBe("c1");
  markRead("pushed", "c2");
  expect(commitReadBefore("pushed", "c2")).toBe("c1");
  expect(commitReadBefore("pushed", "c3")).toBe("c2");
  expect(commitReadBefore("pushed", null)).toBeNull();
});

it("does not move when a pull request is only seen in a list", () => {
  markRead("listed", "c1");
  markSeen({ key: "listed", fingerprint: "1", commit: "c2" });
  expect(commitReadBefore("listed", "c3")).toBe("c1");
});

it("starts from the commits earlier versions recorded, once", () => {
  markSeen({ key: "old", fingerprint: "1", commit: "c1" });
  prepareReadCommits();
  markSeen({ key: "old", fingerprint: "1", commit: "c2" });
  markSeen({ key: "new", fingerprint: "1", commit: "c1" });
  expect(commitReadBefore("old", "c2")).toBe("c1");
  expect(commitReadBefore("new", "c2")).toBeNull();
});

it("keeps only the newest entries once over the limit", () => {
  const entries = Array.from({ length: READ_COMMITS_LIMIT }, (_, i) => [`k${i}`, { commit: "c", readAt: new Date(2026, 0, 1, 0, 0, i).toISOString() }]);
  window.localStorage.setItem(READ_COMMITS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  markRead("latest", "c");
  const stored = JSON.parse(window.localStorage.getItem(READ_COMMITS_STORAGE_KEY) ?? "{}");
  expect(Object.keys(stored)).toHaveLength(READ_COMMITS_LIMIT);
  expect(stored.k0).toBeUndefined();
  expect(stored.latest.commit).toBe("c");
});

it("is not taken back by a vote from a list that is behind", () => {
  markRead("behind", "c1");
  markRead("behind", "c2", "c1");
  expect(commitReadBefore("behind", "c1")).toBe("c1");
  markRead("behind", "c1");
  expect(commitReadBefore("behind", "c3")).toBe("c2");
});

it("learns that the list is behind when the same version is read again", () => {
  markRead("again", "c0");
  markRead("again", "c2");
  markRead("again", "c2", "c1");
  expect(commitReadBefore("again", "c2")).toBe("c0");
  markRead("again", "c1");
  expect(commitReadBefore("again", "c3")).toBe("c2");
});
