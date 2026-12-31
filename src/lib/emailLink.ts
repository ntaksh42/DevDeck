/**
 * Builds a `mailto:` link for sharing a pull request (`!id`) or work item
 * (`#id`), mirroring Azure DevOps Web's email action with no recipient.
 */
export function buildEmailLink({
  prefix,
  id,
  title,
  webUrl,
}: {
  prefix: "#" | "!";
  id: number;
  title: string;
  webUrl: string | null;
}): string {
  const subject = `${prefix}${id} ${title}`;
  const body = webUrl ? `${title}\n${webUrl}` : title;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
