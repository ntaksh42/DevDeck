import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommentComposer } from "./CommentComposer";
import { saveCommentDraft } from "./commentDrafts";
import type { MentionCandidate } from "@/lib/azdoCommands";
import { PULL_REQUEST_COMMENT_HEIGHT_STORAGE_KEY } from "@/lib/usePersistedTextareaHeight";

const candidate: MentionCandidate = {
  id: "11111111-2222-3333-4444-555555555555",
  displayName: "田中太郎",
  uniqueName: "tanaka@contoso.example",
};

describe("CommentComposer mentions", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("allows vertical resizing", () => {
    window.localStorage.setItem(PULL_REQUEST_COMMENT_HEIGHT_STORAGE_KEY, "180");
    render(<CommentComposer placeholder="Reply…" onSubmit={async () => {}} />);

    const textarea = screen.getByRole("textbox");
    expect(textarea.className).toContain("resize-y");
    expect(textarea.style.height).toBe("180px");
  });

  it("opens the mention picker for a non-ASCII display name", async () => {
    const mentionSearch = vi.fn().mockResolvedValue([candidate]);
    render(
      <CommentComposer
        placeholder="Reply…"
        onSubmit={async () => {}}
        mentionSearch={mentionSearch}
      />,
    );
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "@田中" } });

    expect(await screen.findByRole("button", { name: /田中太郎/ })).toBeTruthy();
    expect(mentionSearch).toHaveBeenCalledWith("田中");
  });

  it("ignores Enter that confirms an IME conversion while the mention picker is open", async () => {
    const mentionSearch = vi.fn().mockResolvedValue([candidate]);
    render(
      <CommentComposer
        placeholder="Reply…"
        onSubmit={async () => {}}
        mentionSearch={mentionSearch}
      />,
    );
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "@田中" } });
    expect(await screen.findByRole("button", { name: /田中太郎/ })).toBeTruthy();

    fireEvent.keyDown(textarea, { key: "Enter", isComposing: true });
    expect(textarea.value).toBe("@田中");
    expect(screen.getByRole("button", { name: /田中太郎/ })).toBeTruthy();

    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(textarea.value).toContain("@田中太郎");
  });

  it("posts on Ctrl+Enter while the mention picker is open, without picking a person", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <CommentComposer
        placeholder="Reply…"
        onSubmit={onSubmit}
        mentionSearch={vi.fn().mockResolvedValue([candidate])}
      />,
    );
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "see @田中" } });
    expect(await screen.findByRole("button", { name: /田中太郎/ })).toBeTruthy();

    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith("see @田中"));
  });

  it("converts a selected mention to Azure DevOps @<guid> markdown on submit", async () => {
    const mentionSearch = vi.fn().mockResolvedValue([candidate]);
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <CommentComposer
        placeholder="Reply…"
        onSubmit={onSubmit}
        mentionSearch={mentionSearch}
      />,
    );
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "@田中" } });

    const option = await screen.findByRole("button", { name: /田中太郎/ });
    fireEvent.click(option);

    expect((textarea as HTMLTextAreaElement).value).toBe("@田中太郎 ");

    fireEvent.change(textarea, {
      target: { value: "@田中太郎 thanks!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));

    expect(onSubmit).toHaveBeenCalledWith(
      `@<${candidate.id}> thanks!`,
    );
  });

  it("reports only mentions still in the posted text so they rank first next time", async () => {
    const other: MentionCandidate = {
      id: "66666666-7777-8888-9999-000000000000",
      displayName: "佐藤花子",
      uniqueName: "sato@contoso.example",
    };
    const recordPosted = vi.fn();
    const mentionSearch = Object.assign(
      vi.fn(async (query: string) => (query.startsWith("田") ? [candidate] : [other])),
      { recordPosted },
    );
    render(
      <CommentComposer placeholder="Reply…" onSubmit={async () => {}} mentionSearch={mentionSearch} />,
    );
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "@田中" } });
    fireEvent.click(await screen.findByRole("button", { name: /田中太郎/ }));
    fireEvent.change(textarea, { target: { value: "@田中太郎 @佐藤" } });
    fireEvent.click(await screen.findByRole("button", { name: /佐藤花子/ }));
    // The second mention is typed over before posting.
    fireEvent.change(textarea, { target: { value: "@田中太郎 thanks!" } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));

    await waitFor(() => expect(recordPosted).toHaveBeenCalledTimes(1));
    expect(recordPosted).toHaveBeenCalledWith([
      { id: candidate.id, displayName: candidate.displayName, uniqueName: candidate.uniqueName },
    ]);
  });
});

describe("CommentComposer collapsible", () => {
  afterEach(cleanup);

  it("folds to a one-line button until opened, and back on Escape while empty", () => {
    render(<CommentComposer collapsible placeholder="Add a comment…" onSubmit={async () => {}} />);

    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add a comment…" }));
    const textarea = screen.getByRole("textbox", { name: "Add a comment…" });
    expect(document.activeElement).toBe(textarea);

    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Add a comment…" })).toBeTruthy();
  });

  it("stays open while a draft is in progress", () => {
    render(<CommentComposer collapsible placeholder="Add a comment…" onSubmit={async () => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Add a comment…" }));
    const textarea = screen.getByRole("textbox", { name: "Add a comment…" });
    fireEvent.change(textarea, { target: { value: "draft" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    fireEvent.blur(textarea);
    expect(screen.getByRole("textbox", { name: "Add a comment…" })).toBeTruthy();
  });

  it("hands focus to its owner on Escape with a draft, keeps the draft and stops the key", () => {
    const onCollapse = vi.fn();
    const outer = vi.fn();
    render(
      <div onKeyDown={outer}>
        <CommentComposer collapsible placeholder="Add a comment…" onCollapse={onCollapse} onSubmit={async () => {}} />
      </div>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add a comment…" }));
    const textarea = screen.getByRole("textbox", { name: "Add a comment…" }) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "draft" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox", { name: "Add a comment…" }) as HTMLTextAreaElement).value).toBe("draft");
  });

  it("shows a stored draft without taking the focus", () => {
    window.localStorage.clear();
    saveCommentDraft("comment:pr", { text: "half written", mentions: [] });
    render(<CommentComposer collapsible draftKey="comment:pr" placeholder="Add a comment…" onSubmit={async () => {}} />);

    const textarea = screen.getByRole("textbox", { name: "Add a comment…" }) as HTMLTextAreaElement;
    expect(textarea.value).toBe("half written");
    expect(document.activeElement).toBe(document.body);
  });
});

describe("CommentComposer after posting", () => {
  afterEach(cleanup);

  it("takes no more text while posting, which clearing the box would lose", async () => {
    let fail!: (error: Error) => void;
    render(<CommentComposer placeholder="Reply…" onSubmit={() => new Promise((_resolve, reject) => (fail = reject))} />);
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "done" } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(textarea.readOnly).toBe(true));
    fail(new Error("offline"));
    await waitFor(() => expect(textarea.readOnly).toBe(false));
    expect(textarea.value).toBe("done");
  });

  it.each(["still open", "gone"])("leaves the focus where the user moved it while the post was pending (box %s)", async (box) => {
    let finish!: () => void;
    const onSubmitted = vi.fn(() => screen.getByTestId("preview").focus());
    const page = (open: boolean) => (
      <>
        <button type="button">row</button>
        <div data-testid="preview" tabIndex={-1} />
        {open ? (
          <CommentComposer
            placeholder="Reply…"
            onSubmit={() => new Promise<void>((resolve) => (finish = resolve))}
            onSubmitted={onSubmitted}
          />
        ) : null}
      </>
    );
    const { rerender } = render(page(true));
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "done" } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    const row = screen.getByRole("button", { name: "row" });
    row.focus();
    if (box === "gone") rerender(page(false));
    finish();
    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(document.activeElement).toBe(row);
  });

  it("reports movedOn=true so callers using setTimeout focus restoration do not steal focus back", async () => {
    let finish!: () => void;
    const onSubmitted = vi.fn((movedOn?: boolean) => {
      if (!movedOn) window.setTimeout(() => screen.getByTestId("preview").focus(), 0);
    });
    render(
      <>
        <button type="button">row</button>
        <div data-testid="preview" tabIndex={-1} />
        <CommentComposer
          placeholder="Reply…"
          onSubmit={() => new Promise<void>((resolve) => (finish = resolve))}
          onSubmitted={onSubmitted}
        />
      </>,
    );
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "done" } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    const row = screen.getByRole("button", { name: "row" });
    row.focus();
    finish();
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(true));
    await new Promise((resolve) => window.setTimeout(resolve, 10));
    expect(document.activeElement).toBe(row);
  });

  it("blocks Ctrl+Enter while busy or while a previous keyboard submit is still pending", async () => {
    const busySubmit = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<CommentComposer placeholder="Reply…" busy onSubmit={busySubmit} />);
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "hello" } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(busySubmit).not.toHaveBeenCalled();

    let finish!: () => void;
    const slowSubmit = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    rerender(<CommentComposer placeholder="Reply…" onSubmit={slowSubmit} />);
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(slowSubmit).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect((textarea as HTMLTextAreaElement).value).toBe(""));
  });

  it("syncs edits and clears stale composers sharing the same draftKey when one posts", async () => {
    const onDraftSubmitted = vi.fn();
    render(
      <>
        <CommentComposer placeholder="Diff reply" draftKey="shared-reply-key" onSubmit={vi.fn()} onDraftSubmitted={onDraftSubmitted} />
        <CommentComposer placeholder="Overview reply" draftKey="shared-reply-key" onSubmit={vi.fn().mockResolvedValue(undefined)} />
      </>,
    );
    const diffBox = screen.getByPlaceholderText("Diff reply") as HTMLTextAreaElement;
    const overviewBox = screen.getByPlaceholderText("Overview reply") as HTMLTextAreaElement;
    fireEvent.change(diffBox, { target: { value: "first draft" } });
    await waitFor(() => expect(overviewBox.value).toBe("first draft"));

    fireEvent.change(overviewBox, { target: { value: "updated draft" } });
    await waitFor(() => expect(diffBox.value).toBe("updated draft"));

    fireEvent.keyDown(overviewBox, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(diffBox.value).toBe(""));
    expect(onDraftSubmitted).toHaveBeenCalledTimes(1);
  });
});
