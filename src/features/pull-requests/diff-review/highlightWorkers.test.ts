// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { highlightLines } from "./highlight";
import { MAX_HIGHLIGHT_CHARS } from "./syntax";

// Shiki loads its WASM through Blob.stream(), absent from jsdom.

afterEach(() => { vi.unstubAllGlobals(); });

it("keeps source text intact for every supported grammar", async () => {
  const languages = "c cpp csharp css diff go html ini java javascript json jsonc jsx kotlin less lua make markdown perl php python r ruby rust scss shellscript sql swift toml tsx typescript vb vue xml yaml".split(" ");
  for (const language of languages) {
    const tokens = await highlightLines("one\r\ntwo", language);
    expect(tokens?.map(row => row.map(token => token.text).join("")), language).toEqual(["one", "two"]);
  }
  expect(await highlightLines("x", null)).toBeNull();
  expect(await highlightLines(null, "c")).toBeNull();
  expect(await highlightLines("x", "toString")).toBeNull();
  expect(await highlightLines("x".repeat(MAX_HIGHLIGHT_CHARS + 1), "c")).toBeNull();
});

it("runs both worker message handlers", async () => {
  const postMessage = vi.fn();
  const scope = { postMessage, onmessage: vi.fn() };
  vi.stubGlobal("self", scope);
  await import("./diff.worker");
  scope.onmessage({ data: { baseContent: "x", targetContent: "y", mode: false } });
  expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ stats: { added: 1, removed: 1 } }));
  await import("./syntax.worker");
  await scope.onmessage({ data: { base: null, target: "let x", language: "typescript" } });
  expect(postMessage).toHaveBeenLastCalledWith({ base: null, target: expect.any(Array) });
});

it("coalesces simultaneous grammar loads", async () => {
  vi.resetModules();
  const { highlightLines: highlight } = await import("./highlight");
  await highlight("x", "typescript");
  const [first, second] = await Promise.all([highlight("1", "json"), highlight("2", "json")]);
  expect(first?.[0][0].text).toBe("1");
  expect(second?.[0][0].text).toBe("2");
});

it("falls back to plain text when the color engine cannot initialize", async () => {
  vi.resetModules();
  vi.doMock("shiki/core", () => ({ createHighlighterCore: () => Promise.reject(new Error("unavailable")) }));
  try {
    const { highlightLines: highlight } = await import("./highlight");
    expect(await highlight("let x", "typescript")).toBeNull();
  } finally {
    vi.doUnmock("shiki/core");
  }
});
