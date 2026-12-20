import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as commands from "@/lib/azdoCommands";
import { demoWorkItems } from "@/lib/demo/workItems";
import { CommentComposer } from "./CommentComposer";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup() {
  const item = demoWorkItems()[0];
  const client = new QueryClient();
  const composer = (selectedItem = item) => (
    <QueryClientProvider client={client}>
      <CommentComposer
        hasStagedChanges={false}
        mentionPriorityNames={[]}
        onApplyStaged={() => {}}
        onEscapeToPanel={() => {}}
        onMentionApplied={() => {}}
        recentMentionOptions={[]}
        selectedItem={selectedItem}
        selfOrg={undefined}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(composer());
  const comment = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Comment" });
  const type = (value: string) => fireEvent.change(comment(), { target: { value } });
  return { client, item, comment, type, select: (next: typeof item) => rerender(composer(next)) };
}

it("clears the draft when the same Work Item number is opened in another organization", () => {
  const { item, comment, type, select } = setup();
  type("Only for the first organization");
  select({ ...item, organizationId: "other-org" });
  expect(comment().value).toBe("");
});

it.each([false, true])("keeps a newer draft after posting a comment (changed item: %s)", async (changeItem) => {
  let finishPost!: (comment: Awaited<ReturnType<typeof commands.addWorkItemComment>>) => void;
  const post = vi.spyOn(commands, "addWorkItemComment").mockReturnValueOnce(
    new Promise((resolve) => { finishPost = resolve; }),
  );
  const { client, item, comment, type, select } = setup();
  type("First comment");
  fireEvent.click(screen.getByRole("button", { name: "Post comment" }));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));

  if (changeItem) select({ ...item, id: item.id + 1 });
  type("Keep this draft");
  finishPost({
    id: 1, text: "First comment", renderedText: null, createdBy: null, createdDate: null,
    reactions: [],
  });
  await waitFor(() => expect(client.getMutationCache().getAll().slice(-1)[0]?.state.status).toBe("success"));
  expect(comment().value).toBe("Keep this draft");
});
