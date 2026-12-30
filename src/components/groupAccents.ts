/** Colors of a heading row that groups the rows of a list. */
export type GroupAccent = { bar: string; text: string; badge: string };

export const GROUP_ACCENTS = {
  sky: {
    bar: "border-l-sky-500",
    text: "text-sky-700 dark:text-sky-300",
    badge: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  },
  amber: {
    bar: "border-l-amber-500",
    text: "text-amber-700 dark:text-amber-300",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  },
  green: {
    bar: "border-l-green-500",
    text: "text-green-700 dark:text-green-300",
    badge: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
  },
  red: {
    bar: "border-l-red-500",
    text: "text-red-700 dark:text-red-300",
    badge: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  },
  muted: {
    bar: "border-l-slate-400",
    text: "text-muted-foreground",
    badge: "bg-muted text-muted-foreground",
  },
} satisfies Record<string, GroupAccent>;
