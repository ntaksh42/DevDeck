import { highlightLines } from "./highlight";

self.onmessage = async ({ data }: MessageEvent<{ base: string | null; target: string | null; language: string }>) => {
  self.postMessage({
    base: await highlightLines(data.base, data.language),
    target: await highlightLines(data.target, data.language),
  });
};
