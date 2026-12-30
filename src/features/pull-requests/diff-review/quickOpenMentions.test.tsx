import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PrThread } from "@/lib/azdoCommands";
import { PrDiffQuickOpen } from "./PrDiffQuickOpen";

const resolve = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", () => ({ resolveMentionIdentities: resolve }));

const SAM = "9ce68702-0694-6ef4-b9fa-0f3143502233";
const GONE = "00000000-0000-4000-8000-000000000001";

const nothing = () => undefined;
const thread = (id: number, content: string) => ({
  id, filePath: "/src/a.ts", rightLine: id, comments: [{ id, content, isSystem: false }],
}) as unknown as PrThread;

function open(organizationId: string, query: string, threads: PrThread[]) {
  render(<PrDiffQuickOpen
    initialQuery={query} organizationId={organizationId} files={[]} threads={threads} lines={[]} recent={[]}
    facts={() => ({ viewed: false, comments: 0 })}
    onPick={nothing} onThread={nothing} onSymbol={nothing} onSearchCode={nothing} onClose={nothing}
  />);
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  resolve.mockReset();
});
afterEach(() => void Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView"));

it("shows and finds comments by the names they mention", async () => {
  resolve.mockResolvedValue([{ id: SAM, displayName: "Sam Lee" }]);
  open("org", ">", [thread(1, `Hi @<${SAM.toUpperCase()}> and @<${GONE}>`)]);
  // An id nobody answers for stays as it was written.
  expect(await screen.findByText(`Hi @Sam Lee and @<${GONE}>`)).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: ">@sam lee" } });
  expect(screen.getAllByRole("option")).toHaveLength(1);
});

it("keeps the selected comment when names that arrive add a row above it", async () => {
  let answer = (_: unknown) => {};
  resolve.mockReturnValue(new Promise((done) => { answer = done; }));
  open("org-late", ">sam", [thread(1, `Hi @<${SAM}>`), thread(2, "sam one"), thread(3, "sam two")]);
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
  const selected = () => screen.getAllByRole("option").find((row) => row.getAttribute("aria-selected") === "true")?.textContent;
  expect(selected()).toContain("sam two");
  await act(async () => answer([{ id: SAM, displayName: "Sam Lee" }]));
  expect(screen.getAllByRole("option")).toHaveLength(3);
  expect(selected()).toContain("sam two");
});
