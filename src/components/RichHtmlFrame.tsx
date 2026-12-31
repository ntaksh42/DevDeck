import { useEffect, useMemo, useRef, useState } from "react";
import { buildRichHtmlDocument, hydrateAuthenticatedImages } from "@/lib/workItemHtml";
import { useIsDarkMode } from "@/lib/useIsDarkMode";
import { bindFramePaneFocus } from "@/lib/paneFocus";

export function RichHtmlFrame({
  baseUrl,
  density = "compact",
  framed = true,
  html,
  lazy = false,
  minHeight = 40,
  onHeight,
  onImageOpen,
  resolveImageSource,
  title,
}: {
  baseUrl?: string | null;
  density?: "compact" | "comfortable" | "comment";
  framed?: boolean;
  html: string;
  // Defer mounting the iframe until it scrolls near the viewport. Comment
  // threads can hold dozens of these sandboxed documents; mounting them all at
  // once is the preview's heaviest cost.
  lazy?: boolean;
  minHeight?: number;
  onHeight?: (height: number) => void;
  onImageOpen?: (src: string) => void;
  resolveImageSource?: (url: string) => Promise<string | null>;
  title: string;
}) {
  const [height, setHeight] = useState(minHeight);
  const [visible, setVisible] = useState(!lazy);
  const placeholderRef = useRef<HTMLDivElement>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const mutationObserverRef = useRef<MutationObserver | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const isDark = useIsDarkMode();
  const hasImageResolver = Boolean(resolveImageSource);
  const srcDoc = useMemo(
    () =>
      buildRichHtmlDocument(
        html,
        density,
        isDark ? "dark" : "light",
        hasImageResolver ? (baseUrl ?? null) : undefined,
      ),
    [baseUrl, density, hasImageResolver, html, isDark],
  );

  useEffect(() => {
    return () => {
      resizeObserverRef.current?.disconnect();
      mutationObserverRef.current?.disconnect();
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    };
  }, []);

  // Mount once on first intersection and stay mounted — remounting would reload
  // the document and lose its measured height.
  useEffect(() => {
    if (visible) return;
    const el = placeholderRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  if (!visible) {
    return (
      <div
        ref={placeholderRef}
        aria-hidden="true"
        className={`block w-full bg-card ${framed ? "rounded border border-border" : ""}`}
        style={{ height: minHeight }}
      />
    );
  }

  return (
    <iframe
      title={title}
      srcDoc={srcDoc}
      sandbox="allow-same-origin"
      scrolling="no"
      className={`block w-full bg-card ${framed ? "rounded border border-border" : ""}`}
      style={{ height }}
      onLoad={(event) => {
        const frame = event.currentTarget;
        const doc = frame.contentDocument;
        const body = doc?.body;
        if (!body) return;
        bindFramePaneFocus(frame);
        const syncHeight = () => {
          const bodyRectHeight = body.getBoundingClientRect?.().height ?? 0;
          const next = Math.max(
            minHeight,
            Math.ceil(Math.max(body.scrollHeight, doc.documentElement.scrollHeight, bodyRectHeight)),
          );
          setHeight(next);
          onHeight?.(next);
        };
        syncHeight();
        frame.contentWindow?.requestAnimationFrame(syncHeight);
        if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = window.setTimeout(syncHeight, 120);
        doc.querySelectorAll("img, video").forEach((media) => {
          media.addEventListener("load", syncHeight, { once: true });
          media.addEventListener("error", syncHeight, { once: true });
          if (media.tagName === "IMG" && typeof (media as HTMLImageElement).decode === "function") {
            void (media as HTMLImageElement).decode().then(syncHeight, syncHeight);
          }
        });
        doc.querySelectorAll("img").forEach((image) => {
          image.addEventListener("click", () => {
            if (image.src) onImageOpen?.(image.src);
          });
        });
        hydrateAuthenticatedImages(doc, baseUrl, resolveImageSource, syncHeight);
        resizeObserverRef.current?.disconnect();
        mutationObserverRef.current?.disconnect();
        const frameWindow = frame.contentWindow as
          | (Window & { ResizeObserver?: typeof ResizeObserver; MutationObserver?: typeof MutationObserver })
          | null;
        const ResizeObserverCtor = frameWindow?.ResizeObserver;
        if (ResizeObserverCtor) {
          const resizeObserver = new ResizeObserverCtor(syncHeight);
          resizeObserver.observe(body);
          resizeObserver.observe(doc.documentElement);
          resizeObserverRef.current = resizeObserver;
        }
        const MutationObserverCtor = frameWindow?.MutationObserver ?? (typeof MutationObserver !== "undefined" ? MutationObserver : undefined);
        if (MutationObserverCtor) {
          const mutationObserver = new MutationObserverCtor(() => {
            syncHeight();
            frame.contentWindow?.requestAnimationFrame(syncHeight);
          });
          mutationObserver.observe(body, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "style", "class"] });
          mutationObserverRef.current = mutationObserver;
        }
      }}
    />
  );
}
