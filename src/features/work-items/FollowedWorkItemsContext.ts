import { createContext, useContext } from "react";

/** Keys (`organizationId:id`) of the work items on the local follow watchlist. */
const FollowedWorkItemsContext = createContext<ReadonlySet<string>>(new Set());

export const FollowedWorkItemsProvider = FollowedWorkItemsContext.Provider;

export function followedWorkItemKey(organizationId: string, id: number): string {
  return `${organizationId}:${id}`;
}

export function useIsFollowedWorkItem(organizationId: string, id: number): boolean {
  return useContext(FollowedWorkItemsContext).has(followedWorkItemKey(organizationId, id));
}
