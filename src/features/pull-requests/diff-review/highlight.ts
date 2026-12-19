import hljs from "highlight.js/lib/common";
import { MAX_HIGHLIGHT_CHARS, type Token } from "./syntax";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#x27": "'", "#39": "'" };

function decode(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, name: string) => ENTITIES[name]);
}

/**
 * Splits highlight.js HTML into tokens per source line, carrying classes
 * across line breaks so a multi-line comment or string stays colored.
 */
export function tokensByLine(html: string): Token[][] {
  const lines: Token[][] = [[]];
  const stack: string[] = [];
  const pattern = /<span class="([^"]*)">|<\/span>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    if (match[1] != null) stack.push(match[1]);
    else if (match[0] === "</span>") stack.pop();
    else {
      const cls = stack.join(" ");
      decode(match[2]).split("\n").forEach((part, index) => {
        if (index > 0) lines.push([]);
        if (part) lines[lines.length - 1].push({ text: part, cls });
      });
    }
  }
  return lines;
}

/** Tokens for each line of `content` (CRLF already or not normalized), or null when not highlighted. */
export function highlightLines(content: string | null, language: string | null): Token[][] | null {
  if (!content || !language || content.length > MAX_HIGHLIGHT_CHARS) return null;
  try {
    const text = content.replace(/\r\n?/g, "\n");
    return tokensByLine(hljs.highlight(text, { language, ignoreIllegals: true }).value);
  } catch {
    return null;
  }
}
