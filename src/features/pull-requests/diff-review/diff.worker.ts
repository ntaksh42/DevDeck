import { encodePlan, fromPlan, prepareDiff, type DiffSource } from "./computeDiff";
import type { WhitespaceMode } from "./diffModel";

self.onmessage = ({ data }: MessageEvent<DiffSource & { mode: WhitespaceMode }>) => {
  const saved = fromPlan(data, data.mode);
  if (saved) return self.postMessage(saved);
  const prepared = prepareDiff(data, data.mode);
  self.postMessage(data.cacheId ? { ...prepared, plan: encodePlan(prepared, data.mode) } : prepared);
};
