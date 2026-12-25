const tone = { added: "text-success", removed: "text-destructive", same: "text-muted-foreground" };
const DIAMOND = "M1 5 L7 1.5 L13 5 L7 8.5 Z";
// The stem keeps a gap between dashes from cutting the head off its line.
const OPEN = "M0 5 H9 M3 1 L9.5 5 L3 9";
const TRIANGLE = "M1 0.8 L9.5 5 L1 9.2 Z";
const card = "hsl(var(--card))";

/** The ends of the lines in the dependency diagrams, once for each state of a link. */
export function LinkMarkers() {
  return <defs>
    {(["same", "added", "removed"] as const).flatMap(s => [
      <marker key={s + "open"} id={`link-${s}-open`} orient="auto" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="10" refX="9.5" refY="5" className={tone[s]}>
        <path d={OPEN} fill="none" stroke="currentColor" strokeWidth="1.5" /></marker>,
      <marker key={s + "hollow"} id={`link-${s}-hollow`} orient="auto" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="10" refX="9.5" refY="5" className={tone[s]}>
        <path d={TRIANGLE} fill={card} stroke="currentColor" strokeWidth="1.5" /></marker>,
      <marker key={s + "holds"} id={`link-${s}-holds`} orient="auto" markerUnits="userSpaceOnUse" markerWidth="14" markerHeight="10" refX="1" refY="5" className={tone[s]}>
        <path d={DIAMOND} fill={card} stroke="currentColor" strokeWidth="1.5" /></marker>,
    ])}
  </defs>;
}

const KINDS = [
  { label: "has member", dashed: false, start: true, end: OPEN },
  { label: "uses", dashed: true, start: false, end: OPEN },
  { label: "inherits", dashed: false, start: false, end: TRIANGLE },
  { label: "implements", dashed: true, start: false, end: TRIANGLE },
];

/** What the lines mean, as in a UML class diagram. */
export function LinkLegend() {
  return <ul aria-label="Line styles" className="flex flex-wrap gap-x-4 gap-y-1 border-b border-border px-3 py-1.5 text-muted-foreground">
    {KINDS.map(kind => <li key={kind.label} className="flex items-center gap-1.5 whitespace-nowrap">
      <svg aria-hidden="true" width="40" height="10" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d={`M${kind.start ? 13 : 1} 5 H${kind.end === TRIANGLE ? 30 : 38}`} strokeDasharray={kind.dashed ? "5 4" : undefined} />
        {kind.start && <path d={DIAMOND} />}
        <path d={kind.end} transform="translate(29 0)" />
      </svg>{kind.label}</li>)}
  </ul>;
}
