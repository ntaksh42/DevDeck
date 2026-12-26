const ADDRESSED = "@you";

/** The stored comment text. The sync writes a mention of the user as a leading `@you`. */
export function InboxSnippet({ text }: { text: string }) {
  if (!text.startsWith(ADDRESSED)) return <>{text}</>;
  return (
    <>
      <span className="font-semibold text-link">{ADDRESSED}</span>
      {text.slice(ADDRESSED.length)}
    </>
  );
}
