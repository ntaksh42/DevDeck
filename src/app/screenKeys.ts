import type { KeyHint } from "@/components/KeyHintList";
import type { HelpSection } from "@/lib/helpEvents";
import type { View } from "./types";

/** Where a command's key is typed: the element that handles it for the keyboard. */
export type CommandTarget = "row" | "board" | "run" | "stage" | "diff" | "dialog" | "searchClear" | "window";

export type ScreenCommand = {
  label: string;
  /** Empty for a button that has no key: it is clicked instead. */
  keys: string;
  /** The rebindable key to type instead of `keys`. */
  binding?: "applyStaged";
  /** Defaults to the selected row of the list. */
  on?: CommandTarget;
  /** Changes data, so read-only mode leaves it out. */
  edits?: boolean;
  /** Only offered while this is on screen. */
  needs?: string;
};

export type Screen = {
  title: string;
  helpSection?: HelpSection;
  /** Bar hints with the focus on the list, and in the preview; most used first. */
  list: KeyHint[];
  preview: KeyHint[];
  commands: ScreenCommand[];
};

const hint = (label: string, ...keys: string[]): KeyHint => ({ keys, label });
const edit = (label: string, keys: string, on?: CommandTarget): ScreenCommand => ({ label, keys, on, edits: true });
const view = (label: string, keys: string, on?: CommandTarget): ScreenCommand => ({ label, keys, on });

const MOVE = hint("Move", "J", "K");
const BACK = hint("Back to list", "←", "Esc");

const CURSOR = "[data-primary-grid='true'] [aria-selected='true'][tabindex='0']";
const THREAD_OR_WORK_ITEM = `${CURSOR}[data-thread], ${CURSOR}[data-work-item]`;

const REVIEWS: Omit<Screen, "title"> = {
  helpSection: "reviews",
  list: [
    MOVE, hint("Review files", "V"), hint("Vote", "A", "S", "W", "X"), hint("Comment", "M"), hint("Done", "E"),
    hint("Snooze", "Z"), hint("Filter", "/"), hint("Reviewer", "+"), hint("Ask agent", "I"), hint("Browser", "O"),
  ],
  preview: [
    BACK, hint("Vote", "A", "S", "W", "X"), hint("Reset vote", "0"), hint("Complete", "Shift+C"),
    hint("Comment", "M"), hint("Next reply", "Shift+M"), hint("Filter comments", "F"),
  ],
  commands: [
    view("Review files", "V"),
    edit("Vote: Approve", "A"),
    edit("Vote: Approve with suggestions", "S"),
    edit("Vote: Wait for author", "W"),
    edit("Vote: Reject", "X"),
    edit("Reset my vote", "0"),
    edit("Complete pull request…", "Shift+C"),
    edit("Add reviewer…", "+"),
    edit("Write a comment", "M"),
    view("Request agent review", "I"),
    view("Open the failed run", "Shift+Enter"),
    view("Comment on the review result", "R"),
    view("Filter comments", "F"),
    view("Show linked work items", "T"),
    view("Mark done / restore", "E"),
    view("Snooze…", "Z"),
    view("Show / hide drafts", "D"),
    view("Group by status / repository", "B"),
    view("Maximize preview", "\\"),
    view("Copy pull request URL", "C"),
    view("Copy Markdown link", "L"),
    view("Open in browser", "O"),
  ],
};

const WORK_ITEMS: Omit<Screen, "title"> = {
  helpSection: "work-items",
  list: [
    MOVE, hint("Select", "Space"), hint("State", "S"), hint("Assign", "A"), hint("Priority", "P"), hint("Field", "F"),
    hint("Comment", "M"), hint("Apply pending", "Ctrl+S"), hint("Filter", "/"), hint("Done", "E"), hint("Snooze", "Z"),
  ],
  preview: [
    BACK, hint("State", "S"), hint("Assign", "A"), hint("Priority", "P"), hint("Field", "F"), hint("Comment", "M"),
    hint("Apply pending", "Ctrl+S"), hint("Duplicate", "D"), hint("Undo apply", "U"),
  ],
  commands: [
    edit("Change state…", "S"),
    edit("Change assignee…", "A"),
    edit("Change priority…", "P"),
    edit("Change custom field…", "F"),
    edit("Write a comment", "M"),
    { ...edit("Apply pending work item changes", "Ctrl+S"), binding: "applyStaged", needs: "[data-staged-changes]" },
    edit("Undo last applied change", "U"),
    view("Investigate with agent", "I"),
    view("Comment on the result", "R"),
    view("Mark done / restore", "E"),
    view("Snooze…", "Z"),
    view("Copy work item URL", "C"),
    view("Copy Markdown link", "L"),
    view("Open in Azure DevOps", "O"),
  ],
};

export const SCREENS: Partial<Record<View, Screen>> = {
  myReviews: { title: "My Reviews", ...REVIEWS },
  myPullRequests: {
    title: "My Pull Requests",
    ...REVIEWS,
    commands: [...REVIEWS.commands, view("Next pull request needing action", "N")],
  },
  myWorkItems: { title: "My Work Items", ...WORK_ITEMS },
  workItemViews: {
    title: "Work Item Views",
    ...WORK_ITEMS,
    commands: [...WORK_ITEMS.commands, view("Previous saved view", "[", "window"), view("Next saved view", "]", "window")],
  },
  inbox: {
    title: "Inbox",
    helpSection: "inbox",
    list: [
      MOVE, hint("Conversation", "Enter"), hint("Open", "Shift+Enter"), hint("Reply", "M"), hint("Done", "E"),
      hint("Resolve + Done", "Shift+E"), hint("Snooze", "Z"), hint("Remind", "W"), hint("Ask agent", "Q"), hint("Filter", "/"),
    ],
    preview: [
      BACK, hint("Reply", "M"), hint("Done", "E"), hint("Resolve + Done", "Shift+E"), hint("Snooze", "Z"),
      hint("Full description", "D"), hint("Open related link", "1–9"),
    ],
    commands: [
      view("Open in the app", "Shift+Enter"),
      { ...edit("Reply", "M"), needs: THREAD_OR_WORK_ITEM },
      view("Mark done / reopen", "E"),
      { ...edit("Resolve thread and mark done", "Shift+E"), needs: "button[aria-label='Resolve + Done']" },
      view("Snooze…", "Z"),
      view("Remind me…", "W"),
      { ...edit("Change assignee…", "A"), needs: `${CURSOR}[data-work-item]` },
      view("Ask agent about this item", "Q"),
      view("Mark / unmark row", "X"),
      view("Undo last state change", "U"),
      view("Group by kind / flat list", "B"),
      view("Show full description", "D"),
      view("Copy link", "C"),
      view("Open in browser", "O"),
    ],
  },
  pipelines: {
    title: "Pipelines",
    helpSection: "pipelines",
    list: [
      MOVE, hint("Expand / preview", "Enter"), hint("Queue run", "Q"), hint("Unwatch", "W"), hint("Definition", "D"),
      hint("Branch", "B"), hint("Browser", "Ctrl+Enter"),
    ],
    preview: [BACK, hint("First failure", "F"), hint("Re-run", "R"), hint("Cancel run", "X"), hint("Retry stage", "T")],
    commands: [
      { ...view("Jump to first failure", "F", "run"), needs: "[data-run-loaded][data-has-failure]" },
      { ...edit("Re-run…", "R", "run"), needs: "[data-run-loaded][data-can-rerun]" },
      { ...edit("Cancel run…", "X", "run"), needs: "[data-run-loaded][data-can-cancel]" },
      edit("Retry failed stage…", "T", "stage"),
      edit("Queue new run…", "Q", "board"),
      view("Edit pipeline definition", "D", "board"),
      view("Change watched branch…", "B", "board"),
      view("Unwatch pipeline", "W", "board"),
      view("Open run in browser", "Ctrl+Enter"),
    ],
  },
  search: {
    title: "Search",
    list: [hint("Move", "↑", "↓"), hint("Open", "Enter"), hint("Browser", "O"), hint("Copy URL", "C"), hint("Search box", "Esc")],
    preview: [BACK],
    commands: [
      view("Open result", "Enter"),
      view("Open in browser", "O"),
      view("Copy URL", "C"),
      view("Clear search", "", "searchClear"),
    ],
  },
};

/** The diff review covers whichever view opened it. */
export const DIFF_SCREEN: Screen = {
  title: "PR file review",
  helpSection: "file-review",
  list: [],
  preview: [],
  commands: ([
    view("Mark viewed and open next file", "Alt+V"),
    view("Toggle file viewed", "V"),
    edit("Comment on current line", "C"),
    edit("Comment on whole file", "Alt+C"),
    edit("Reply to thread at cursor", "R"),
    edit("Resolve / reactivate thread", "Alt+R"),
    edit("Submit review…", "Alt+S"),
    view("Go to file…", "Ctrl+P"),
    view("Find a comment…", "Ctrl+M"),
    view("Search code across the PR", "Ctrl+Shift+F"),
    view("Toggle PR Overview", "Alt+O"),
    view("Toggle Split / Unified", "D"),
    view("Toggle full file", "F"),
    view("Cycle whitespace comparison", "W"),
    view("Toggle all files on one page", "A"),
    view("Toggle file list", "Ctrl+B"),
    view("Line history", "H"),
    view("Ask agent about the lines", "I"),
    view("Check this line later", "B"),
    view("Open in browser", "O"),
  ] as ScreenCommand[]).map((command) => ({ ...command, on: "diff" })),
};

/** A work item opened on top of another view. */
export const DIALOG_SCREEN: Screen = {
  title: "Work item",
  helpSection: "work-items",
  list: [],
  preview: WORK_ITEMS.preview,
  commands: ([
    edit("Change state…", "S"),
    edit("Change assignee…", "A"),
    edit("Change priority…", "P"),
    edit("Change custom field…", "F"),
    edit("Write a comment", "M"),
    edit("Duplicate…", "D"),
    edit("Undo last applied change", "U"),
  ] as ScreenCommand[]).map((command) => ({ ...command, on: "dialog" })),
};
