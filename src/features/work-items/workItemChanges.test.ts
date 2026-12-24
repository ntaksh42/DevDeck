import { describe, expect, it } from "vitest";
import type { WorkItemPreview } from "@/lib/azdoCommands";
import {
  DUPLICATE_TITLE_PREFIX,
  buildDuplicateDraft,
  stagedChangesFromPresetFields,
  buildInverseChanges,
  buildWorkItemEmailLink,
  customPreviewFieldValue,
  isCurrentAssignee,
  stagedEntriesForPreview,
  type StagedChanges,
} from "./workItemChanges";

function makePreview(overrides: Partial<WorkItemPreview> = {}): WorkItemPreview {
  return {
    organizationId: "contoso",
    projectId: "project-1",
    projectName: "Platform",
    id: 123,
    title: "Fix bug",
    workItemType: "Bug",
    state: "Active",
    assignedTo: null,
    assignedToUniqueName: null,
    createdBy: null,
    createdDate: null,
    changedDate: null,
    areaPath: null,
    iterationPath: null,
    reason: "Approved",
    tags: null,
    priority: "2",
    severity: null,
    storyPoints: null,
    remainingWork: null,
    descriptionHtml: null,
    acceptanceCriteriaHtml: null,
    customFields: [],
    webUrl: null,
    comments: [],
    commentsUnavailable: false,
    relations: [],
    pullRequests: [],
    attachments: [],
    ...overrides,
  };
}

describe("buildDuplicateDraft", () => {
  it("copies the duplicated fields and prefixes the title", () => {
    const preview = makePreview({
      title: "Fix login",
      workItemType: "Task",
      priority: "1",
      areaPath: "Platform\\Auth",
      iterationPath: "Platform\\Sprint 5",
      tags: "auth; security",
      assignedTo: "Jane Doe",
    });
    expect(buildDuplicateDraft(preview)).toEqual({
      organizationId: "contoso",
      projectId: "project-1",
      title: `${DUPLICATE_TITLE_PREFIX}Fix login`,
      workItemType: "Task",
      priority: "1",
      areaPath: "Platform\\Auth",
      iterationPath: "Platform\\Sprint 5",
      tags: ["auth", "security"],
      assignedTo: "Jane Doe",
    });
  });

  it("assigns the copy by unique name when it is known", () => {
    const preview = makePreview({ assignedTo: "Jane Doe", assignedToUniqueName: "jane@contoso.com" });
    expect(buildDuplicateDraft(preview).assignedTo).toBe("Jane Doe <jane@contoso.com>");
  });

  it("does not mutate the source preview", () => {
    const preview = makePreview({ title: "Original", tags: "alpha" });
    const snapshot = structuredClone(preview);
    buildDuplicateDraft(preview);
    expect(preview).toEqual(snapshot);
  });

  it("carries null fields through and normalizes empty tags", () => {
    const draft = buildDuplicateDraft(makePreview({ tags: "  ", areaPath: null }));
    expect(draft.tags).toEqual([]);
    expect(draft.areaPath).toBeNull();
  });
});

describe("customPreviewFieldValue", () => {
  it("matches the reference name case-insensitively", () => {
    const preview = makePreview({
      customFields: [{ referenceName: "Custom.Team", value: "Core" }],
    });
    expect(customPreviewFieldValue(preview, "custom.team")).toBe("Core");
  });

  it("returns null when the field is absent", () => {
    expect(customPreviewFieldValue(makePreview(), "Custom.Missing")).toBeNull();
  });
});

describe("buildInverseChanges", () => {
  it("restores the prior values for each staged field", () => {
    const preview = makePreview({
      state: "Active",
      // The preview carries the display name only; the unique name is a separate
      // field, mirroring how the backend builds the preview.
      assignedTo: "Alice",
      assignedToUniqueName: "alice@corp.com",
      priority: "2",
      reason: "Approved",
      tags: "alpha; beta",
      customFields: [{ referenceName: "Custom.Team", value: "Core" }],
    });
    const staged: StagedChanges = {
      state: "Resolved",
      assignee: { assignValue: "Bob <bob@corp.com>", displayName: "Bob" },
      priority: 1,
      reason: "Fixed",
      tags: ["gamma"],
      fields: { "Custom.Team": { label: "Team", value: "Platform" } },
    };

    expect(buildInverseChanges(preview, staged)).toEqual({
      state: "Active",
      // The unambiguous "Display <unique>" form is restored so a duplicate
      // display name cannot resolve to the wrong person.
      assignee: {
        assignValue: "Alice <alice@corp.com>",
        displayName: "Alice",
        uniqueName: "alice@corp.com",
      },
      priority: 2,
      reason: "Approved",
      tags: ["alpha", "beta"],
      fields: { "Custom.Team": { label: "Team", value: "Core" } },
    });
  });

  it("falls back to the display name when the prior assignee has no unique name", () => {
    const inverse = buildInverseChanges(
      makePreview({ assignedTo: "Alice", assignedToUniqueName: null }),
      { assignee: { assignValue: "Bob <bob@corp.com>", displayName: "Bob" } },
    );
    expect(inverse.assignee).toEqual({
      assignValue: "Alice",
      displayName: "Alice",
      uniqueName: null,
    });
  });

  it("uses Unassigned and empty value when prior assignee is missing", () => {
    const inverse = buildInverseChanges(makePreview({ assignedTo: null }), {
      assignee: { assignValue: "Bob <bob@corp.com>", displayName: "Bob" },
    });
    expect(inverse.assignee).toEqual({
      assignValue: "",
      displayName: "Unassigned",
      uniqueName: null,
    });
  });

  it("skips priority when the prior value was never set", () => {
    const inverse = buildInverseChanges(makePreview({ priority: null }), { priority: 1 });
    expect(inverse.priority).toBeUndefined();
  });
});

describe("buildWorkItemEmailLink", () => {
  it("builds a mailto link with the id/title as subject and title+url as body", () => {
    const preview = makePreview({
      id: 456,
      title: "Fix login",
      webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/456",
    });
    expect(buildWorkItemEmailLink(preview)).toBe(
      "mailto:?subject=%23456%20Fix%20login&body=Fix%20login%0Ahttps%3A%2F%2Fdev.azure.com%2Fcontoso%2FPlatform%2F_workitems%2Fedit%2F456",
    );
  });

  it("falls back to the title alone in the body when there is no URL", () => {
    const preview = makePreview({ id: 1, title: "No link yet", webUrl: null });
    expect(buildWorkItemEmailLink(preview)).toBe(
      "mailto:?subject=%231%20No%20link%20yet&body=No%20link%20yet",
    );
  });
});

describe("stagedEntriesForPreview", () => {
  it("returns no entries when there is no preview", () => {
    expect(stagedEntriesForPreview(null, { state: "Resolved" })).toEqual([]);
  });

  it("produces from/to rows for each staged change", () => {
    const preview = makePreview({ state: "Active", priority: "2", tags: "alpha" });
    const entries = stagedEntriesForPreview(preview, {
      state: "Resolved",
      priority: 1,
      tags: ["beta"],
    });

    expect(entries).toEqual([
      { key: "state", label: "State", from: "Active", to: "Resolved" },
      { key: "priority", label: "Priority", from: "2", to: "1" },
      { key: "tags", label: "Tags", from: "alpha", to: "beta" },
    ]);
  });

  it("falls back to an em dash for empty prior values", () => {
    const entries = stagedEntriesForPreview(makePreview({ tags: "  " }), { tags: [] });
    expect(entries).toEqual([{ key: "tags", label: "Tags", from: "—", to: "—" }]);
  });
});

describe("stagedChangesFromPresetFields", () => {
  it("stages no assignee change when the preset names the current assignee", () => {
    const preview = makePreview({ assignedTo: "Jane Doe", assignedToUniqueName: "jane@contoso.com" });
    const staged = stagedChangesFromPresetFields(
      [{ referenceName: "System.AssignedTo", label: "Assignee", value: "Jane Doe <jane@contoso.com>" }],
      preview,
    );
    expect(staged.assignee).toBeUndefined();
  });
});

describe("isCurrentAssignee", () => {
  const preview = { assignedTo: "Kenji Sato", assignedToUniqueName: "kenji@contoso.com" };
  it("tells a namesake from the current assignee", () => {
    expect(isCurrentAssignee(preview, { displayName: "Kenji Sato", uniqueName: "k.sato@contoso.com" })).toBe(false);
    expect(isCurrentAssignee(preview, { displayName: "Kenji Sato", uniqueName: "Kenji@contoso.com" })).toBe(true);
    expect(isCurrentAssignee(preview, { displayName: "Kenji Sato", uniqueName: null })).toBe(true);
  });
});
