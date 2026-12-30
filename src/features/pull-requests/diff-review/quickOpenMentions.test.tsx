import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { PrThread } from "@/lib/azdoCommands";
import { PrDiffQuickOpen } from "./PrDiffQuickOpen";

const resolve = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", () => ({ resolveMentionIdentities: resolve }));

const SAM = "9ce68702-0694-6ef4-b9fa-0f3143502233";
const GONE = "00000000-0000-4000-8000-000000000001";

it("shows and finds comments by the names they mention", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  resolve.mockResolvedValue([{ id: SAM, displayName: "Sam Lee" }]);
  const thread = {
    id: 1, filePath: "/src/a.ts", rightLine: 8,
    comments: [{ id: 1, content: `Hi @<${SAM.toUpperCase()}> and @<${GONE}>`, isSystem: false }],
  } as unknown as PrThread;
  const nothing = () => undefined;
  render(<PrDiffQuickOpen
    initialQuery=">" organizationId="org" files={[]} threads={[thread]} lines={[]} recent={[]}
    facts={() => ({ viewed: false, comments: 0 })}
    onPick={nothing} onThread={nothing} onSymbol={nothing} onSearchCode={nothing} onClose={nothing}
  />);
  // An id nobody answers for stays as it was written.
  expect(await screen.findByText(`Hi @Sam Lee and @<${GONE}>`)).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: ">@sam lee" } });
  expect(screen.getAllByRole("option")).toHaveLength(1);
});
