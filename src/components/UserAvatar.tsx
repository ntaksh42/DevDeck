import { commentAuthorInitials } from "@/lib/workItemHtml";

const AVATAR_PALETTE = [
  "bg-info/10 text-info",
  "bg-success/10 text-success",
  "bg-warning/10 text-warning",
  "bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
  "bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300",
];

/**
 * Initials avatar whose background color is deterministically hashed from the
 * display name, so the same person keeps the same color across screens.
 */
export function UserAvatar({ name }: { name: string | null | undefined }) {
  let hash = 0;
  for (const char of name ?? "?") hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const colorClass = AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-2xs font-semibold ${colorClass}`}
    >
      {commentAuthorInitials(name)}
    </span>
  );
}
