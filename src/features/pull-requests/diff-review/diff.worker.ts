import type { WhitespaceMode } from "./diffModel";
import { prepareDiff, type DiffSource } from "./prepareDiff";

self.onmessage = ({ data }: MessageEvent<DiffSource & { mode: WhitespaceMode }>) => {
  self.postMessage(prepareDiff(data, data.mode));
};
