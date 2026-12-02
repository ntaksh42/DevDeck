import { expect, it } from "vitest";
import {
  getAppSettings,
  listAgentNotes,
  postAgentComment,
  updateAppSettings,
  type PostAgentCommentInput,
} from "@/lib/azdoCommands";

it("keeps an agent's proposed comment unposted in read-only validation mode", async () => {
  const proposal: PostAgentCommentInput = {
    target: "pull-request",
    itemId: 101,
    noteId: "20260926-101500.md",
    replyIndex: 3,
    organizationId: "contoso",
    projectId: "platform",
    repositoryId: "azdo-dashboard",
  };
  const settings = await getAppSettings();
  await updateAppSettings({ ...settings, readOnlyValidationModeEnabled: true });
  try {
    await expect(postAgentComment(proposal)).rejects.toThrow("Read-only validation mode is enabled");
    const notes = await listAgentNotes({ target: proposal.target, itemId: proposal.itemId });
    const reply = notes.find((note) => note.id === proposal.noteId)?.replies[proposal.replyIndex];
    expect(reply?.kind).toBe("post");
    expect(reply?.postedAt).toBeFalsy();
  } finally {
    await updateAppSettings(settings);
  }
});
