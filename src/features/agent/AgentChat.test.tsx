import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Conversation } from "./useAgentPanelData";
import { AgentChat } from "./AgentChat";

const scrolled = vi.fn();
beforeEach(() => { HTMLElement.prototype.scrollIntoView = scrolled; });
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  scrolled.mockReset();
});

function chat(key: string, authors: string[]) {
  const conversation = {
    key,
    note: {
      id: key, body: "Check the culture", createdAt: "2026-10-11T09:00:00+09:00", status: "open", resolved: null, quote: null,
      replies: authors.map((author, index) => ({ author, body: `Reply ${index}`, createdAt: "2026-10-11T09:06:00+09:00" })),
    },
    item: { target: "work_item", itemId: 1 },
  } as unknown as Conversation;
  return <AgentChat conversation={conversation} onBack={vi.fn()} actions={[]} onKeyDown={vi.fn()} codeContext={null} />;
}

function scrollTo(top: number) {
  const area = screen.getByLabelText(/^Conversation:/);
  Object.defineProperties(area, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 200 } });
  area.scrollTop = top;
  fireEvent.scroll(area);
}

it("follows new replies only while the reader is at the newest message", () => {
  const { rerender } = render(chat("a", ["claude"]));
  expect(scrolled).toHaveBeenCalledTimes(1);
  scrollTo(800);
  rerender(chat("a", ["claude", "claude"]));
  expect(scrolled).toHaveBeenCalledTimes(2);
  scrollTo(100);
  rerender(chat("a", ["claude", "claude", "claude"]));
  expect(scrolled).toHaveBeenCalledTimes(2);
  // Their own reply is always shown, and another conversation opens at its end.
  rerender(chat("a", ["claude", "claude", "claude", "user"]));
  expect(scrolled).toHaveBeenCalledTimes(3);
  scrollTo(100);
  rerender(chat("b", ["claude"]));
  expect(scrolled).toHaveBeenCalledTimes(4);
});
