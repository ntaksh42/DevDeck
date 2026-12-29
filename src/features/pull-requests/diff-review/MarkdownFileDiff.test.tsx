import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import * as commands from "@/lib/azdoCommands";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { MarkdownFileDiff } from "./MarkdownFileDiff";
import { repoImagePath } from "./repoImagePath";

vi.mock("@/lib/azdoCommands", async (original) => ({
  ...await original<typeof commands>(),
  getPullRequestFileImages: vi.fn(),
}));

it("finds the repository file of an image", () => {
  const from = (src: string) => repoImagePath(src, "/docs/guide/README.md");
  expect(from("./images/a.png")).toBe("/docs/guide/images/a.png");
  expect(from("../my%20shot.png?raw=true#x")).toBe("/docs/my shot.png");
  expect(from("/assets/100%.svg")).toBe("/assets/100%.svg");
  for (const src of ["https://example.com/a.png", "//example.com/a.png", "data:image/png;base64,AA", "../../../a.png", "notes.txt"]) {
    expect(from(src)).toBeNull();
  }
});

it("loads each side's images from its own commit and path", async () => {
  const load = vi.mocked(commands.getPullRequestFileImages).mockImplementation(async (input) => ({
    filePath: input.filePath, baseUnavailableReason: null, targetUnavailableReason: null,
    baseDataUrl: input.changeType === "delete" ? "data:image/png;base64,OLD" : null,
    targetDataUrl: input.changeType === "add" ? "data:image/png;base64,NEW" : null,
  }));
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MarkdownFileDiff
        pr={demoReviewPullRequests()[0]}
        file={{ path: "/new/README.md", originalPath: "/old/README.md", changeType: "edit, rename", contentId: null, changeTrackingId: 1 }}
        changes={{ baseCommitId: "base", targetCommitId: "target", files: [] }}
        before="![a](a.png)" after={"![a](a.png)\n\ntext"} split review={{ annotations: [], onComment: vi.fn() }}
      />
    </QueryClientProvider>,
  );
  await waitFor(() => expect([...container.querySelectorAll("img")].map((image) => image.getAttribute("src")))
    .toEqual(["data:image/png;base64,OLD", "data:image/png;base64,NEW"]));
  expect(load.mock.calls.map(([input]) => input.filePath)).toEqual(["/old/a.png", "/new/a.png"]);
});
