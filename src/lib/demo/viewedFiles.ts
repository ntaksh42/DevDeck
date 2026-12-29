import type { PrViewedFile } from "@/lib/azdoCommands";

type Pr = { repositoryId: string; pullRequestId: number };
/** Kept over a reload, as Azure DevOps does. */
const storageKey = (pr: Pr) => `demoViewedFiles:${pr.repositoryId}:${pr.pullRequestId}`;

export function demoViewedFiles(pr: Pr): PrViewedFile[] {
  return JSON.parse(window.localStorage.getItem(storageKey(pr)) ?? "[]") as PrViewedFile[];
}

export function demoSetFilesViewed(input: Pr & { files: PrViewedFile[]; viewed: boolean }): null {
  const same = (a: PrViewedFile, b: PrViewedFile) => a.path === b.path && a.contentId === b.contentId;
  const changed = input.files.map((file) => ({ path: file.path, contentId: file.contentId?.slice(0, 8) ?? null }));
  const others = demoViewedFiles(input).filter((file) => !changed.some((one) => same(one, file)));
  window.localStorage.setItem(storageKey(input), JSON.stringify(input.viewed ? [...others, ...changed] : others));
  return null;
}
