import { useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { homeBotKey, homeChatKey } from "@/lib/azdoCommands";
import { subscribeTauriEvent } from "@/lib/tauriEvents";

/**
 * App-wide Tauri event subscriptions that keep notifications, Inbox, open
 * previews, and Home badges current regardless of which view is active.
 */
export function useAppEvents(queryClient: QueryClient): void {
  useEffect(() => {
    return subscribeTauriEvent("notifications:inbox-updated", () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    });
  }, [queryClient]);

  useEffect(() => {
    return subscribeTauriEvent("action-inbox:updated", () => {
      const refetchType =
        document.visibilityState === "hidden" ? ("none" as const) : ("active" as const);
      void queryClient.invalidateQueries({ queryKey: ["actionInbox"], refetchType });
      void queryClient.invalidateQueries({ queryKey: ["prReview"], refetchType });
      void queryClient.invalidateQueries({ queryKey: ["inboxWorkItem"], refetchType });
    });
  }, [queryClient]);

  useEffect(() => {
    return subscribeTauriEvent("home:updated", () => {
      const refetchType =
        document.visibilityState === "hidden" ? ("none" as const) : ("active" as const);
      void queryClient.invalidateQueries({ queryKey: homeBotKey, refetchType });
      void queryClient.invalidateQueries({ queryKey: homeChatKey, refetchType });
    });
  }, [queryClient]);
}
