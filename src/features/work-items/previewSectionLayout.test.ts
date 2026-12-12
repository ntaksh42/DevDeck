import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREVIEW_SECTION_LAYOUT,
  dropPreviewSection,
  normalizePreviewSectionLayout,
  PREVIEW_SECTION_IDS,
  type PreviewSectionId,
  sectionsInColumn,
  stepPreviewSection,
} from "./previewSectionLayout";

const allVisible = new Set<PreviewSectionId>(PREVIEW_SECTION_IDS);

/** A saved layout with only the comments beside the details. */
const COMMENTS_ONLY = { ...DEFAULT_PREVIEW_SECTION_LAYOUT, side: ["comments" as const] };

describe("previewSectionLayout", () => {
  it("puts pull requests, comments and links in the side column by default", () => {
    expect(sectionsInColumn(DEFAULT_PREVIEW_SECTION_LAYOUT, "side")).toEqual([
      "pullRequests",
      "comments",
      "links",
    ]);
    expect(sectionsInColumn(DEFAULT_PREVIEW_SECTION_LAYOUT, "main")).toEqual([
      "description",
      "reproSteps",
      "systemInfo",
      "acceptanceCriteria",
      "attachments",
      "history",
    ]);
  });

  it("normalizes stored layouts: drops unknown ids and places missing ones", () => {
    expect(
      normalizePreviewSectionLayout({
        order: ["history", "bogus", "history", "links"],
        side: ["links", 3, "nope"],
      }),
    ).toEqual({
      order: [
        "history",
        "links",
        "attachments",
        "description",
        "reproSteps",
        "systemInfo",
        "acceptanceCriteria",
        "pullRequests",
        "comments",
      ],
      side: ["links"],
    });
    expect(normalizePreviewSectionLayout(null)).toBeUndefined();
    expect(normalizePreviewSectionLayout({ order: [] })).toBeUndefined();
  });

  it("keeps a saved layout's columns and puts the new bug sections after the description", () => {
    const saved = normalizePreviewSectionLayout({
      order: ["comments", "description", "acceptanceCriteria", "links", "pullRequests", "attachments", "history"],
      side: ["comments"],
    })!;
    expect(sectionsInColumn(saved, "side")).toEqual(["comments"]);
    expect(saved.order.slice(0, 5)).toEqual([
      "comments",
      "description",
      "reproSteps",
      "systemInfo",
      "acceptanceCriteria",
    ]);
  });

  it("drops a section before/after a target and switches its column", () => {
    const moved = dropPreviewSection(
      COMMENTS_ONLY,
      "history",
      "side",
      "comments",
      "before",
    );
    expect(sectionsInColumn(moved, "side")).toEqual(["history", "comments"]);
    expect(sectionsInColumn(moved, "main")).not.toContain("history");

    const back = dropPreviewSection(moved, "comments", "main", "description", "after");
    expect(sectionsInColumn(back, "main").slice(0, 2)).toEqual(["description", "comments"]);
    expect(sectionsInColumn(back, "side")).toEqual(["history"]);
  });

  it("appends to the end of the column when dropped on its empty area", () => {
    const moved = dropPreviewSection(COMMENTS_ONLY, "links", "side", null);
    expect(sectionsInColumn(moved, "side")).toEqual(["comments", "links"]);

    const toEmpty = dropPreviewSection(
      { ...DEFAULT_PREVIEW_SECTION_LAYOUT, side: [] },
      "description",
      "side",
      null,
    );
    expect(sectionsInColumn(toEmpty, "side")).toEqual(["description"]);
  });

  it("steps within the column, skipping hidden sections", () => {
    const visible = new Set<PreviewSectionId>(["description", "links", "history", "comments"]);
    const up = stepPreviewSection(COMMENTS_ONLY, "history", -1, visible, "main");
    expect(sectionsInColumn(up!, "main").filter((id) => visible.has(id))).toEqual([
      "description",
      "history",
      "links",
    ]);
    expect(
      stepPreviewSection(COMMENTS_ONLY, "description", -1, visible, "main"),
    ).toBeNull();
    expect(
      stepPreviewSection(COMMENTS_ONLY, "comments", 1, visible, "side"),
    ).toBeNull();
  });

  it("steps across the whole list in the single-column layout", () => {
    const down = stepPreviewSection(
      COMMENTS_ONLY,
      "comments",
      1,
      allVisible,
      null,
    );
    expect(down!.order.indexOf("comments")).toBe(down!.order.indexOf("links") + 1);
    expect(down!.side).toEqual(["comments"]);
  });
});
