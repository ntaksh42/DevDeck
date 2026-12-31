import { Fragment } from "react";

export function splitMatchSegments(
  text: string,
  query: string,
): { text: string; match: boolean }[] {
  const trimmed = query.trim();
  if (!trimmed) return [{ text, match: false }];
  const index = text.toLowerCase().indexOf(trimmed.toLowerCase());
  if (index === -1) return [{ text, match: false }];
  const segments: { text: string; match: boolean }[] = [];
  if (index > 0) segments.push({ text: text.slice(0, index), match: false });
  segments.push({ text: text.slice(index, index + trimmed.length), match: true });
  if (index + trimmed.length < text.length) {
    segments.push({ text: text.slice(index + trimmed.length), match: false });
  }
  return segments;
}

/** Highlights the first case-insensitive occurrence of `query` in `text`. */
export function HighlightedText({ text, query }: { text: string; query: string }) {
  return (
    <>
      {splitMatchSegments(text, query).map((segment, index) =>
        segment.match ? (
          <b key={index} className="font-bold">
            {segment.text}
          </b>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}
