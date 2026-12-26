import { beforeEach, describe, expect, it } from "vitest";
import {
  applySettingsImport,
  buildSettingsExport,
  isTransferableKey,
  isValidTransferValue,
  parseSettingsImport,
  summarizeSettingsImport,
} from "./settingsTransfer";

describe("isTransferableKey", () => {
  it("allows layout, view and key-binding settings", () => {
    expect(isTransferableKey("azdodeck:layout:sidebarWidth")).toBe(true);
    expect(isTransferableKey("azdodeck:keybindings:v1")).toBe(true);
    expect(isTransferableKey("azdodeck:workItemViews")).toBe(true);
    expect(isTransferableKey("azdodeck:theme")).toBe(true);
  });

  it("refuses history, tracking and unknown keys", () => {
    expect(isTransferableKey("azdodeck:lastSeen:v1")).toBe(false);
    expect(isTransferableKey("azdodeck:myReviews:returnTracking:v1")).toBe(false);
    expect(isTransferableKey("azdodeck:t:searchHistory")).toBe(false);
    expect(isTransferableKey("other:layout:x")).toBe(false);
  });

  it("refuses credential-looking keys even under an allowed prefix", () => {
    expect(isTransferableKey("azdodeck:layout:pat")).toBe(false);
    expect(isTransferableKey("azdodeck:agentWork:dockview:v1")).toBe(true);
    expect(isTransferableKey("azdodeck:workItems:previewFields")).toBe(true);
    expect(isTransferableKey("azdodeck:agentWorkCandidates:dockview:v1")).toBe(true);
    expect(isTransferableKey("azdodeck:view:apiToken")).toBe(false);
    expect(isTransferableKey("azdodeck:org:contoso:azure-cli")).toBe(false);
  });
});

describe("export / import round trip", () => {
  beforeEach(() => window.localStorage.clear());

  it("exports only transferable entries", () => {
    window.localStorage.setItem("azdodeck:layout:sidebarWidth", "280");
    window.localStorage.setItem("azdodeck:lastSeen:v1", "{}");
    window.localStorage.setItem("azdodeck:org:contoso:pat", "secret");
    const doc = buildSettingsExport(window.localStorage, new Date("2026-01-01T00:00:00Z"));
    expect(doc.entries).toEqual({ "azdodeck:layout:sidebarWidth": "280" });
    expect(doc.exportedAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("imports a valid export and skips unsafe keys", () => {
    const text = JSON.stringify({
      app: "devdeck",
      version: 1,
      entries: {
        "azdodeck:layout:sidebarWidth": "300",
        "azdodeck:org:x:pat": "leak",
        "azdodeck:view:n": 5,
      },
    });
    const parsed = parseSettingsImport(text);
    expect(parsed).toEqual({
      ok: true,
      entries: { "azdodeck:layout:sidebarWidth": "300" },
      skipped: 2,
    });
    if (parsed.ok) expect(applySettingsImport(parsed.entries)).toBe(1);
    expect(window.localStorage.getItem("azdodeck:layout:sidebarWidth")).toBe("300");
    expect(window.localStorage.getItem("azdodeck:org:x:pat")).toBeNull();
  });

  it("rejects malformed documents", () => {
    expect(parseSettingsImport("nope").ok).toBe(false);
    expect(parseSettingsImport("[]").ok).toBe(false);
    expect(parseSettingsImport(JSON.stringify({ app: "other", version: 1, entries: {} })).ok).toBe(false);
    expect(parseSettingsImport(JSON.stringify({ app: "devdeck", version: 2, entries: {} })).ok).toBe(false);
    expect(parseSettingsImport(JSON.stringify({ app: "devdeck", version: 1 })).ok).toBe(false);
  });

  it("validates values by setting kind so corrupt entries are skipped while valid ones remain", () => {
    expect(isValidTransferValue("azdodeck:theme", "dark")).toBe(true);
    expect(isValidTransferValue("azdodeck:theme", "neon")).toBe(false);
    expect(isValidTransferValue("azdodeck:layout:sidebarWidth", "280")).toBe(true);
    expect(isValidTransferValue("azdodeck:layout:sidebarWidth", "abc")).toBe(false);
    expect(isValidTransferValue("azdodeck:keybindings:v1", "{bad")).toBe(false);
    expect(isValidTransferValue("azdodeck:keybindings:v1", '{"a":"b"}')).toBe(true);
    expect(isValidTransferValue("prDiffReviewPrefs", '{"zoom":1}')).toBe(true);

    const parsed = parseSettingsImport(
      JSON.stringify({
        app: "devdeck",
        version: 1,
        entries: {
          "azdodeck:theme": "dark",
          "azdodeck:keybindings:v1": "{bad-json",
          "azdodeck:layout:sidebarWidth": "-10",
        },
      }),
    );
    expect(parsed).toEqual({
      ok: true,
      entries: { "azdodeck:theme": "dark" },
      skipped: 2,
    });
  });

  it("summarizes new, changed, and unchanged entries per category", () => {
    window.localStorage.setItem("azdodeck:theme", "light");
    window.localStorage.setItem("azdodeck:layout:sidebarWidth", "280");
    const summary = summarizeSettingsImport(
      {
        "azdodeck:theme": "dark",
        "azdodeck:layout:sidebarWidth": "280",
        "azdodeck:keybindings:v1": '{"open":"o"}',
      },
      window.localStorage,
    );
    expect(summary).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: "appearance", added: 0, changed: 1, unchanged: 0 }),
        expect.objectContaining({ category: "layouts", added: 0, changed: 0, unchanged: 1 }),
        expect.objectContaining({ category: "keybindings", added: 1, changed: 0, unchanged: 0 }),
      ]),
    );
  });
});
