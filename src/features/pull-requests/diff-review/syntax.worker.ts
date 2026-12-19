import { highlightLines } from "./highlight";

self.onmessage = ({ data }: MessageEvent<{ base: string | null; target: string | null; language: string }>) => {
  self.postMessage({
    base: highlightLines(data.base, data.language),
    target: highlightLines(data.target, data.language),
  });
};
