import { useLayoutEffect, useRef } from "react";

// An empty element keeps the badge out of copied text and comment offsets.
export function ChangeBadge({ label }: { label: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const badge = ref.current!;
    const code = badge.parentElement!;
    const fit = () => {
      const range = document.createRange();
      range.selectNodeContents(code);
      range.setEndBefore(badge);
      const bounds = code.getBoundingClientRect();
      const end = range.getBoundingClientRect().right - bounds.left;
      badge.style.visibility = end + 24 + badge.offsetWidth <= bounds.width ? "visible" : "hidden";
      badge.style.left = Math.max(0, Math.min(end + 24, bounds.width - badge.offsetWidth)) + "px";
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(code);
    return () => observer.disconnect();
  });
  return <span ref={ref} aria-hidden="true" data-change-label={label}
    className="pointer-events-none absolute top-0 indent-0 select-none whitespace-nowrap rounded bg-primary px-2 font-sans text-2xs leading-[18px] text-primary-foreground before:content-[attr(data-change-label)]" />;
}
