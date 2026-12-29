import { useCallback } from "react";
import { fetchWorkItemImageCached } from "@/lib/workItemImageCache";

/** Loads the attachment images of an organization, for MarkdownView's `resolveImageSource`. */
export function useAttachmentImages(organizationId: string) {
  return useCallback((url: string) => fetchWorkItemImageCached({ organizationId, url }), [organizationId]);
}
