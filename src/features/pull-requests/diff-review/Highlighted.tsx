/** `text` with the characters at `ranges` marked; `offset` is where `text` starts in the matched string. */
export function Highlighted({ text, ranges, offset = 0 }: { text: string; ranges: number[]; offset?: number }) {
  const hit = new Set(ranges.map((at) => at - offset));
  const parts: { text: string; marked: boolean }[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const marked = hit.has(index);
    const last = parts[parts.length - 1];
    if (last?.marked === marked) last.text += text[index];
    else parts.push({ text: text[index], marked });
  }
  return (
    <>
      {parts.map((part, index) => part.marked
        ? <mark key={index} className="rounded-xs bg-warning/35 text-foreground">{part.text}</mark>
        : part.text)}
    </>
  );
}
