import { expect, it, vi } from "vitest";
import { createHomeDraft } from "./homeDraft";

it("retains edits during a send and clears only the submitted revision", () => {
  const store = createHomeDraft();
  const notify = vi.fn();
  const unsubscribe = store.subscribe(notify);
  const sent = { ...store.get(), text: "sent", target: "pr:1", targetLabel: "PR 1" };
  store.set(sent);
  const edited = { ...sent, text: "next" };
  store.set(edited);
  store.clearIfUnchanged(sent);
  expect(store.get()).toBe(edited);
  expect(notify).toHaveBeenCalledTimes(2);
  store.clearIfUnchanged(edited);
  expect(store.get()).toEqual({ key: 1, text: "", target: null, targetLabel: null, suggestionId: null });
  expect(notify).toHaveBeenCalledTimes(3);
  unsubscribe();
  store.set(sent);
  expect(notify).toHaveBeenCalledTimes(3);
});

it("keeps replacement suggestions with identical text and isolates Home instances", () => {
  const store = createHomeDraft();
  const sent = { ...store.get(), text: "review", suggestionId: "1" };
  store.set(sent);
  const replacement = { ...sent, key: 1, suggestionId: "2" };
  store.set(replacement);
  store.clearIfUnchanged(sent);
  expect(store.get()).toBe(replacement);
  expect(createHomeDraft().get().text).toBe("");
});
