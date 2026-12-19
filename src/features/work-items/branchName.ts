const MAX_SLUG_LENGTH = 50;

/** Lowercase ASCII words joined by hyphens; other scripts are dropped. */
function slug(text: string, maxLength: number): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, maxLength)
    .replace(/^-+|-+$/g, "");
}

/**
 * `bug/123-fix-crash-on-launch`. A title without ASCII letters or digits (a
 * Japanese one, say) leaves just the number, so the name stays safe for CI.
 */
export function defaultBranchName(item: {
  id: number;
  title: string;
  workItemType: string | null;
}): string {
  const type = slug(item.workItemType ?? "", 30) || "work-item";
  const title = slug(item.title, MAX_SLUG_LENGTH);
  return `${type}/${item.id}${title ? `-${title}` : ""}`;
}
