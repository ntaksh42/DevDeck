import { beforeEach, describe, expect, it } from "vitest";
import {
  LAST_SEEN_LIMIT,
  LAST_SEEN_STORAGE_KEY,
  adoptCommits,
  changedSince,
  commitSeenBefore,
  fingerprintOf,
  markSeen,
} from "./lastSeen";

describe("lastSeen", () => {
  beforeEach(() => window.localStorage.clear());

  it("does not flag items that were never viewed", () => {
    expect(changedSince([{ key: "a", fingerprint: "1" }]).size).toBe(0);
  });

  it("flags an item only after its fingerprint changes from the viewed one", () => {
    markSeen({ key: "a", fingerprint: "1" });
    expect(changedSince([{ key: "a", fingerprint: "1" }]).has("a")).toBe(false);
    expect(changedSince([{ key: "a", fingerprint: "2" }]).has("a")).toBe(true);
    markSeen({ key: "a", fingerprint: "2" });
    expect(changedSince([{ key: "a", fingerprint: "2" }]).has("a")).toBe(false);
  });

  it("flags a push even when the other fields are unchanged", () => {
    markSeen({ key: "a", fingerprint: "1", commit: "c1" });
    expect(changedSince([{ key: "a", fingerprint: "1", commit: "c1" }]).size).toBe(0);
    expect(changedSince([{ key: "a", fingerprint: "1", commit: "c2" }]).has("a")).toBe(true);
    markSeen({ key: "a", fingerprint: "1", commit: "c2" });
    expect(changedSince([{ key: "a", fingerprint: "1", commit: "c2" }]).size).toBe(0);
  });

  it("does not treat an unknown commit as a push, and keeps the known one", () => {
    markSeen({ key: "a", fingerprint: "1", commit: "c1" });
    expect(changedSince([{ key: "a", fingerprint: "1", commit: null }]).size).toBe(0);
    markSeen({ key: "a", fingerprint: "2", commit: null });
    expect(changedSince([{ key: "a", fingerprint: "2", commit: "c2" }]).has("a")).toBe(true);
  });

  it("starts tracking commits for entries recorded without one", () => {
    markSeen({ key: "a", fingerprint: "1" });
    const first = [{ key: "a", fingerprint: "1", commit: "c1" }];
    adoptCommits(first);
    expect(changedSince(first).size).toBe(0);
    const pushed = [{ key: "a", fingerprint: "1", commit: "c2" }];
    adoptCommits(pushed);
    expect(changedSince(pushed).has("a")).toBe(true);
  });

  it("builds distinct fingerprints for distinct field values", () => {
    expect(fingerprintOf("a", 1, null)).not.toBe(fingerprintOf("a", 1, "x"));
    expect(fingerprintOf("ab", "c")).not.toBe(fingerprintOf("a", "bc"));
  });

  it("keeps only the newest entries once over the limit", () => {
    for (let i = 0; i <= LAST_SEEN_LIMIT; i += 1) {
      markSeen({ key: `k${i}`, fingerprint: "f" }, new Date(2026, 0, 1, 0, 0, i));
    }
    const stored = JSON.parse(window.localStorage.getItem(LAST_SEEN_STORAGE_KEY) ?? "{}");
    expect(Object.keys(stored)).toHaveLength(LAST_SEEN_LIMIT);
    expect(stored.k0).toBeUndefined();
    expect(stored[`k${LAST_SEEN_LIMIT}`]).toBeDefined();
  });

  it("falls back to empty on corrupt storage", () => {
    window.localStorage.setItem(LAST_SEEN_STORAGE_KEY, "not json");
    expect(changedSince([{ key: "a", fingerprint: "1" }]).size).toBe(0);
  });

  it("remembers the commit before a push, also after the push was viewed", () => {
    expect(commitSeenBefore("pushed", "c2")).toBeNull();
    markSeen({ key: "pushed", fingerprint: "1", commit: "c1" });
    expect(commitSeenBefore("pushed", "c1")).toBeNull();
    expect(commitSeenBefore("pushed", "c2")).toBe("c1");
    markSeen({ key: "pushed", fingerprint: "1", commit: "c2" });
    expect(commitSeenBefore("pushed", "c2")).toBe("c1");
    expect(commitSeenBefore("pushed", "c3")).toBe("c2");
    expect(commitSeenBefore("pushed", null)).toBeNull();
  });
});
