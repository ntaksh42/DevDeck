import { useEffect, useState } from "react";

const MINUTE_MS = 60_000;

/**
 * Triggers a lightweight re-render once per minute while the window is visible
 * so relative timestamps ("2m ago", "just now") stay current without reopening.
 */
export function useMinuteTick(): number {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => {
      if (document.visibilityState !== "hidden") {
        setTick((value) => value + 1);
      }
    };
    const timer = window.setInterval(bump, MINUTE_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") setTick((value) => value + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return tick;
}
