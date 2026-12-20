import { useCallback, useEffect, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { View } from "./types";

const NARROW_MEDIA_QUERY = "(max-width: 1023px)";

function readIsNarrow(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(NARROW_MEDIA_QUERY).matches;
}

/**
 * Tracks viewports narrower than Tailwind's `lg` breakpoint (1024px) so the
 * sidebar opens as an overlay drawer instead of disappearing completely.
 */
export function useNarrowSidebar(opts: {
  sidebarRef: RefObject<{ focusNavigation: () => void } | null>;
  setSidebarCollapsed: Dispatch<SetStateAction<boolean>>;
  setView: (view: View) => void;
}) {
  const { sidebarRef, setSidebarCollapsed, setView } = opts;
  const [isNarrow, setIsNarrow] = useState(readIsNarrow);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(NARROW_MEDIA_QUERY);
    const update = () => {
      setIsNarrow(mq.matches);
      if (!mq.matches) setDrawerOpen(false);
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    window.setTimeout(() => document.querySelector<HTMLButtonElement>("[data-sidebar-toggle='true']")?.focus(), 0);
  }, []);

  const toggle = useCallback(() => {
    if (isNarrow) {
      setDrawerOpen((open) => {
        if (!open) window.setTimeout(() => sidebarRef.current?.focusNavigation(), 0);
        return !open;
      });
    } else {
      setSidebarCollapsed((c) => !c);
    }
  }, [isNarrow, sidebarRef, setSidebarCollapsed]);

  const navigate = useCallback((next: View) => {
    setView(next);
    setDrawerOpen(false);
  }, [setView]);

  const focusNav = useCallback(() => {
    if (isNarrow) {
      setDrawerOpen(true);
      window.setTimeout(() => sidebarRef.current?.focusNavigation(), 0);
    } else {
      sidebarRef.current?.focusNavigation();
    }
  }, [isNarrow, sidebarRef]);

  return { isNarrow, drawerOpen: isNarrow && drawerOpen, setDrawerOpen, closeDrawer, toggle, navigate, focusNav };
}
