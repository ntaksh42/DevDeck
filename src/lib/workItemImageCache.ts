import { fetchWorkItemImage } from "./azdoCommands";

type ImageRequest = { organizationId: string; url: string };
type ImageFetcher = (input: ImageRequest) => Promise<string>;

// Attachment data URLs can be megabytes each; cap both entry count and total bytes.
const IMAGE_CACHE_LIMIT = 50;
const IMAGE_CACHE_MAX_BYTES = 28 * 1024 * 1024;

/**
 * Wraps an attachment fetcher with an LRU cache keyed by organization + URL.
 * Preview iframes reload whenever their HTML changes (apply, new comment),
 * which would otherwise re-download every embedded image over IPC.
 */
export function createCachedImageFetcher(
  fetcher: ImageFetcher,
  limit = IMAGE_CACHE_LIMIT,
  maxBytes = IMAGE_CACHE_MAX_BYTES,
): ImageFetcher {
  const cache = new Map<string, Promise<string>>();
  const sizes = new Map<string, number>();
  let totalBytes = 0;

  function evict(key: string) {
    cache.delete(key);
    const size = sizes.get(key) ?? 0;
    sizes.delete(key);
    totalBytes = Math.max(0, totalBytes - size);
  }

  function trim() {
    while (cache.size > limit || (totalBytes > maxBytes && cache.size > 1)) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      evict(oldest);
    }
  }

  return (input) => {
    const key = `${input.organizationId}:${input.url}`;
    const hit = cache.get(key);
    if (hit) {
      // Re-insert so frequently shown images stay at the recent end.
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const pending = fetcher(input)
      .then((dataUrl) => {
        if (cache.get(key) === pending) {
          const prev = sizes.get(key) ?? 0;
          sizes.set(key, dataUrl.length);
          totalBytes = Math.max(0, totalBytes - prev) + dataUrl.length;
          trim();
        }
        return dataUrl;
      })
      .catch((error: unknown) => {
        // Failures (expired auth, deleted attachment) must stay retryable.
        if (cache.get(key) === pending) evict(key);
        throw error;
      });
    cache.set(key, pending);
    trim();
    return pending;
  };
}

export const fetchWorkItemImageCached = createCachedImageFetcher(fetchWorkItemImage);
