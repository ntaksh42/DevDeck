import { useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { subscribeTauriEvent } from "@/lib/tauriEvents";

/**
 * App-wide Tauri event subscriptions that keep Inbox and
 * open previews current regardless of which view is active. PR previews are left
 * to `sync:updated`, which follows every PR change the sync finds; reading them
 * here too sent each request twice.
 */
export function useAppEvents(queryClient: QueryClient): void {
  useEffect(() => {
    return subscribeTauriEvent("action-inbox:updated", () => {
      const refetchType =
        document.visibilityState === "hidden" ? ("none" as const) : ("active" as const);
      void queryClient.invalidateQueries({ queryKey: ["actionInbox"], refetchType });
      void queryClient.invalidateQueries({ queryKey: ["inboxWorkItem"], refetchType });
    });
  }, [queryClient]);
}
