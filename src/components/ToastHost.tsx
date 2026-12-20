import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  dismissToast,
  getSnapshot,
  subscribe,
  type Toast,
} from "@/lib/toast";
import { useExperimentalFlag } from "@/features/settings/useExperimentalFlags";
import { isImeComposing } from "@/lib/utils";

function ToastRow({ toast }: { toast: Toast }) {
  useEffect(() => {
    if (toast.durationMs === undefined) return;
    const timer = window.setTimeout(() => dismissToast(toast.id), toast.durationMs);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.durationMs]);
  return (
    <div className="flex items-center gap-3 rounded-md bg-foreground px-3 py-2 text-sm text-background shadow-lg">
      <span className="min-w-0">{toast.message}</span>
      <div className="flex shrink-0 gap-1">
        {toast.onRetry ? (
          <button
            type="button"
            onClick={() => {
              dismissToast(toast.id);
              toast.onRetry?.();
            }}
            className="rounded border border-background/30 px-2 py-0.5 text-xs font-medium hover:bg-background/10 focus:outline-none focus:ring-2 focus:ring-ring"
          >
            Retry
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => dismissToast(toast.id)}
          className="rounded border border-background/30 px-2 py-0.5 text-xs font-medium hover:bg-background/10 focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}

/**
 * Renders toasts raised through `@/lib/toast`. The `retryToasts` flag only
 * gates toasts that carry a Retry action; plain messages always show so a
 * failure is never silent.
 */
export function ToastHost() {
  const toasts = useSyncExternalStore(subscribe, getSnapshot);

  if (toasts.length === 0) {
    return null;
  }
  return <ToastList toasts={toasts} />;
}

// Split so the settings query only runs once something has actually raised a
// toast. Querying from the shell on every mount would add an app-startup
// request for a feature that is off by default.
function ToastList({ toasts }: { toasts: Toast[] }) {
  const retryEnabled = useExperimentalFlag("retryToasts");
  const visible = useMemo(
    () =>
      retryEnabled
        ? toasts
        : toasts.map((toast) =>
            toast.onRetry ? { ...toast, onRetry: undefined } : toast,
          ),
    [retryEnabled, toasts],
  );

  // Escape dismisses the newest toast so a keyboard user is never stuck with
  // one covering the corner of the grid.
  useEffect(() => {
    if (visible.length === 0) {
      return;
    }
    function onKeyDown(event: KeyboardEvent) {
      // An Escape that closed a popup or cancelled an IME conversion was meant
      // for that; it must not also throw away a message (often an error).
      if (event.defaultPrevented || isImeComposing(event)) return;
      if (event.key === "Escape") {
        dismissToast(visible[visible.length - 1].id);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible]);

  if (visible.length === 0) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2"
    >
      {visible.map((toast) => (
        <ToastRow key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
