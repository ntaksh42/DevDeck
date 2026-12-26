/** Runs `transform` on segments outside fenced code blocks and inline backtick spans. */
export function mapOutsideCode(text: string, transform: (segment: string) => string): string {
  let fence: { char: string; length: number } | null = null;
  return text
    .split("\n")
    .map((line) => {
      if (fence) {
        const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
        if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
          fence = null;
        }
        return line;
      }
      const open = /^\s*(`{3,}|~{3,})/.exec(line);
      if (open && (open[1][0] === "~" || !line.slice(open[0].length).includes("`"))) {
        fence = { char: open[1][0], length: open[1].length };
        return line;
      }
      return mapLineOutsideInlineCode(line, transform);
    })
    .join("\n");
}

function mapLineOutsideInlineCode(line: string, transform: (segment: string) => string): string {
  let out = "";
  let plainStart = 0;
  let i = 0;
  while (i < line.length) {
    if (line[i] !== "`") {
      i++;
      continue;
    }
    let tickEnd = i;
    while (tickEnd < line.length && line[tickEnd] === "`") tickEnd++;
    const tickLen = tickEnd - i;
    let closeAt = -1;
    let j = tickEnd;
    while (j < line.length) {
      if (line[j] !== "`") {
        j++;
        continue;
      }
      let runEnd = j;
      while (runEnd < line.length && line[runEnd] === "`") runEnd++;
      if (runEnd - j === tickLen) {
        closeAt = runEnd;
        break;
      }
      j = runEnd;
    }
    if (closeAt === -1) {
      i = tickEnd;
      continue;
    }
    out += transform(line.slice(plainStart, i)) + line.slice(i, closeAt);
    plainStart = closeAt;
    i = closeAt;
  }
  return out + transform(line.slice(plainStart));
}
