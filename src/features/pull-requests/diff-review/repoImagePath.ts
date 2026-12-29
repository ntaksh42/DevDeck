import { isImageFilePath } from "./PrDiffImageView";

/** The repository file an image in the Markdown file at `filePath` points at; null for a web address or another kind of file. */
export function repoImagePath(src: string, filePath: string): string | null {
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) return null;
  let path = src.replace(/[?#].*$/, "");
  try {
    path = decodeURIComponent(path);
  } catch {
    // A plain "%" in the name.
  }
  const parts = path.startsWith("/") ? [] : filePath.split("/").filter(Boolean).slice(0, -1);
  for (const part of path.split("/")) {
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  const found = `/${parts.join("/")}`;
  return isImageFilePath(found) ? found : null;
}
