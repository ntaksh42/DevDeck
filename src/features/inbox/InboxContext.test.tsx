import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WorkItemPreview } from "@/lib/azdoCommands";
import { InboxDescription } from "./InboxContext";
import type { InboxEntry } from "./inboxPresentation";

afterEach(cleanup);

function show(descriptionHtml: string | null, reproStepsHtml: string | null = null) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InboxDescription
        item={{ organizationId: "contoso" } as InboxEntry}
        review={null}
        workItem={{ descriptionHtml, reproStepsHtml, webUrl: null } as WorkItemPreview}
        run={null}
        expanded={false}
        onToggle={() => {}}
        resolveImageSource={async () => null}
      />
    </QueryClientProvider>,
  );
  return screen.queryByRole("region", { name: "Description" });
}

it("has no frame when nothing is written", () => expect(show("<div><br></div>")).toBeNull());

it("shows Repro Steps when the description is only markup", () =>
  expect(show("<div><br></div>", "<p>Open it</p>")?.textContent).toContain("Open it"));

it("offers the full description when it is only a picture", () =>
  expect(show('<img src="https://x.test/a.png">')?.textContent).toContain("Show full description"));
