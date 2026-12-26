import { useEffect, useRef, useState, type ReactNode } from "react";

const STEP = 40;
/** The next items are drawn once the end of the list is this close to the view. */
const MARGIN = "1000px 0px";

/**
 * Draws a long list a step at a time, for rows too costly to draw by the
 * thousand at once (comments with rich text). The next step comes when its end
 * is scrolled near, or from the button, which the keyboard reaches as well.
 */
export function StepList<T>({ items, render, noun }: { items: T[]; render: (item: T) => ReactNode; noun: string }) {
  const [count, setCount] = useState(typeof IntersectionObserver === "undefined" ? Infinity : STEP);
  const moreRef = useRef<HTMLButtonElement>(null);
  const left = items.length - count;
  useEffect(() => {
    const more = moreRef.current;
    if (!more) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[entries.length - 1].isIntersecting) setCount((now) => now + STEP);
    }, { root: scrollParent(more), rootMargin: MARGIN });
    observer.observe(more);
    return () => observer.disconnect();
    // Observed anew after each step: still being near is no change to an observer.
  }, [count, left > 0]);
  return (
    <>
      {items.slice(0, count).map(render)}
      {left > 0 ? (
        <button
          ref={moreRef}
          type="button"
          data-step-list-more="true"
          onClick={() => setCount((now) => now + STEP)}
          className="self-start rounded border border-border px-2 py-0.5 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          {`Show more ${noun} (${left} left)`}
        </button>
      ) : null}
    </>
  );
}

/** Margins only apply to the observer's own root, not to scroll areas in between. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}
