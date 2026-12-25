import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_TRACKED_WORK_ITEMS,
  markWorkItemRead,
  reconcileUnread,
  seedDemoUnread,
  workItemUnreadKey,
} from "./workItemUnreadTracking";

afterEach(() => window.localStorage.clear());

const A = workItemUnreadKey("contoso", 1);

describe("reconcileUnread", () => {
  it("treats a newly-seen item as read (baseline), not unread", () => {
    const unread = reconcileUnread([{ key: A, changedDate: "2026-06-01T00:00:00Z" }]);
    expect(unread.has(A)).toBe(false);
  });

  it("flags an item that changed since it was first seen", () => {
    reconcileUnread([{ key: A, changedDate: "2026-06-01T00:00:00Z" }]);
    const unread = reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]);
    expect(unread.has(A)).toBe(true);
  });

  it("stays unread across reconciles until opened", () => {
    reconcileUnread([{ key: A, changedDate: "2026-06-01T00:00:00Z" }]);
    reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]);
    expect(reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]).has(A)).toBe(true);
  });

  it("ignores items without a changed date", () => {
    expect(reconcileUnread([{ key: A, changedDate: null }]).size).toBe(0);
  });

  it("keeps tracking through a list that lacks the item (loading, a filter, another view)", () => {
    reconcileUnread([{ key: A, changedDate: "2026-06-01T00:00:00Z" }]);
    reconcileUnread([]);
    reconcileUnread([{ key: workItemUnreadKey("contoso", 2), changedDate: "2026-06-05T00:00:00Z" }]);
    expect(reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]).has(A)).toBe(true);
  });

  it("drops the longest-untouched absent items once the store is full", () => {
    reconcileUnread([{ key: A, changedDate: "2026-06-01T00:00:00Z" }]);
    const many = Array.from({ length: MAX_TRACKED_WORK_ITEMS }, (_, index) => ({
      key: workItemUnreadKey("contoso", index + 10),
      changedDate: "2026-06-01T00:00:00Z",
    }));
    reconcileUnread(many);
    // A was evicted, so it starts over as read; the others are still tracked.
    expect(reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]).size).toBe(0);
    expect(reconcileUnread([{ ...many[many.length - 1], changedDate: "2026-06-05T00:00:00Z" }]).size).toBe(1);
  });
});

describe("markWorkItemRead", () => {
  it("clears unread after opening", () => {
    reconcileUnread([{ key: A, changedDate: "2026-06-01T00:00:00Z" }]);
    reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]);
    markWorkItemRead(A, "2026-06-05T00:00:00Z");
    expect(reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]).has(A)).toBe(false);
  });
});

describe("seedDemoUnread", () => {
  it("makes an item unread by seeding an older seen stamp", () => {
    seedDemoUnread(A, "2000-01-01T00:00:00Z");
    expect(reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]).has(A)).toBe(true);
  });

  it("never overrides existing tracking", () => {
    reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]); // baseline seen
    seedDemoUnread(A, "2000-01-01T00:00:00Z");
    expect(reconcileUnread([{ key: A, changedDate: "2026-06-05T00:00:00Z" }]).has(A)).toBe(false);
  });
});
