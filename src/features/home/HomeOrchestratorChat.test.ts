import { describe, expect, it } from "vitest";
import { chatStarters } from "./HomeOrchestratorChat";

describe("chatStarters", () => {
  it("turns brief lines into starters", () => {
    expect(chatStarters(["!798 の CI 失敗が最優先。", " ", "b", "c", "d"])).toEqual([
      "Tell me more about: !798 の CI 失敗が最優先",
      "Tell me more about: b",
      "Tell me more about: c",
    ]);
  });

  it("falls back to the fixed starters without a brief", () => {
    expect(chatStarters([])).toHaveLength(3);
  });
});
