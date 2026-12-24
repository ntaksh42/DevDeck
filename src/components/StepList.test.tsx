import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { focusNextPullRequestThreadReply } from "@/lib/utils";
import { StepList } from "./StepList";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const numbers = Array.from({ length: 100 }, (_, index) => index);

function stubObserver() {
  const seen: ((near: boolean) => void)[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      seen.push((near) => callback([{ isIntersecting: near }]));
    }
    observe() {}
    disconnect() {}
  });
  return (near: boolean) => act(() => seen[seen.length - 1](near));
}

it("draws a long list a step at a time, on scrolling near its end or by the button", () => {
  const scroll = stubObserver();
  render(<ul><StepList items={numbers} noun="rows" render={(item) => <li key={item}>{item}</li>} /></ul>);
  expect(screen.getAllByRole("listitem")).toHaveLength(40);
  scroll(false);
  expect(screen.getAllByRole("listitem")).toHaveLength(40);
  scroll(true);
  expect(screen.getAllByRole("listitem")).toHaveLength(80);
  fireEvent.click(screen.getByRole("button", { name: "Show more rows (20 left)" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(100);
  expect(screen.queryByRole("button")).toBeNull();
});

it("steps to unresolved comments that are not drawn yet before starting over", async () => {
  stubObserver();
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  Element.prototype.scrollIntoView ??= () => {};
  render(<StepList items={numbers} noun="comments" render={(item) => (
    <div key={item} data-unresolved-thread={item === 3 || item === 90 || undefined}>
      <button data-thread-reply="true">{`Reply ${item}`}</button>
    </div>
  )} />);
  const next = async (name: string) => {
    act(() => void focusNextPullRequestThreadReply());
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe(name));
  };
  await next("Reply 3");
  await next("Reply 90");
  await next("Reply 3");
});
