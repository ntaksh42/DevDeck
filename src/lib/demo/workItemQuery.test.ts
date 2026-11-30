import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { countWorkItemQuery, runWorkItemQuery } from "@/lib/azdoCommands";

const scenarioKey = "azdodeck:demo:scenario";
const query = { projectId: "", wiql: "SELECT [System.Id] FROM WorkItems" };

describe("browser work item query limits", () => {
  beforeEach(() => window.localStorage.setItem(scenarioKey, "large-data"));
  afterEach(() => window.localStorage.removeItem(scenarioKey));

  it.each([undefined, 0])("returns all matching items with a limit of %s", async (limit) => {
    const input = { ...query, limit };
    expect(await runWorkItemQuery(input)).toHaveLength(420);
    expect(await countWorkItemQuery(input)).toBe(420);
  });

  it("fetches one extra item for the count when the result exceeds the limit", async () => {
    const input = { ...query, limit: 200 };
    expect(await runWorkItemQuery(input)).toHaveLength(200);
    expect(await countWorkItemQuery(input)).toBe(201);
  });
});
