const AVATAR_PALETTE = [
  "bg-info/10 text-info",
  "bg-success/10 text-success",
  "bg-warning/10 text-warning",
  "bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
  "bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300",
];

function authorInitials(name: string | null | undefined): string {
  const normalized = name?.trim();
  if (!normalized) return "?";
  const parts = normalized.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  return [...normalized].slice(0, 2).join("").toUpperCase();
}

/** Initials avatar; background color is picked from a small fixed palette by
 * hashing the author's name, so the same person always gets the same color. */
export function CommentAvatar({ name }: { name: string | null | undefined }) {
  let hash = 0;
  for (const char of name ?? "?") hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const colorClass = AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-2xs font-semibold ${colorClass}`}
    >
      {authorInitials(name)}
    </span>
  );
}

/** Azure DevOps opens the PR with this thread scrolled into view and highlighted. */
export function threadWebUrl(baseUrl: string | null | undefined, threadId: number): string | null {
  if (!baseUrl || !/\/pullrequest\/\d+/.test(baseUrl)) return null;
  try {
    const url = new URL(baseUrl);
    url.searchParams.set("_a", "overview");
    url.searchParams.set("discussionId", String(threadId));
    return url.toString();
  } catch {
    return null;
  }
}
