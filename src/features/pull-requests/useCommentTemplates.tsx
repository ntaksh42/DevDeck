import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { FloatingOverlay } from "@/components/FloatingOverlay";
import { activeTemplateAt, loadCommentTemplates, matchTemplates, type CommentTemplate } from "@/lib/commentTemplates";
import { scrollMentionOptionIntoView } from "@/features/work-items/workItemMentions";

/** Typing `/` in a comment box offers the saved texts, with the keys of the mention picker. */
export function useCommentTemplates({ enabled, text, setText, textareaRef }: {
  enabled: boolean;
  text: string;
  setText: (text: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const [typed, setTyped] = useState<{ start: number; query: string; options: CommentTemplate[] } | null>(null);
  const [active, setActive] = useState(0);
  /** Where the `/` is whose list Esc closed; it stays closed until another one is typed. */
  const dismissed = useRef<number | null>(null);
  const open = typed != null && typed.options.length > 0;

  const typedIn = (box: HTMLTextAreaElement) =>
    enabled && box.selectionStart === box.selectionEnd ? activeTemplateAt(box.value, box.selectionStart) : null;

  function refresh(box: HTMLTextAreaElement) {
    const at = typedIn(box);
    if (at?.start !== dismissed.current) dismissed.current = null;
    else if (at) return;
    if (at?.query !== typed?.query) setActive(0);
    setTyped(at && { ...at, options: matchTemplates(loadCommentTemplates(), at.query) });
  }

  function insert(template: CommentTemplate) {
    const box = textareaRef.current;
    const at = box && typedIn(box);
    setTyped(null);
    if (!at) return;
    setText(text.slice(0, at.start) + template.text + text.slice(box.selectionStart));
    const end = at.start + template.text.length;
    window.setTimeout(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(end, end);
    }, 0);
  }

  /** True when the list took the key. */
  function handleKey(event: KeyboardEvent): boolean {
    // Shift+Enter is a new line and Shift+Tab goes back, as without the list.
    if (!open || event.shiftKey) return false;
    const count = typed.options.length;
    if (event.key === "ArrowDown") setActive((index) => (index + 1) % count);
    else if (event.key === "ArrowUp") setActive((index) => (index - 1 + count) % count);
    // Ctrl+Enter posts, also while the list is open.
    else if ((event.key === "Enter" && !event.ctrlKey && !event.metaKey) || event.key === "Tab") insert(typed.options[active]);
    else if (event.key === "Escape") {
      event.stopPropagation();
      dismissed.current = typed.start;
      setTyped(null);
    } else return false;
    event.preventDefault();
    return true;
  }

  return {
    refresh,
    handleKey,
    close: () => setTyped(null),
    overlay: open ? (
      <FloatingOverlay className="rounded-md border border-border bg-popover py-1 shadow-lg">
        {typed.options.map((template, index) => (
          <button
            key={template.id}
            type="button"
            ref={index === active ? scrollMentionOptionIntoView : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insert(template)}
            className={`flex w-full min-w-0 items-baseline gap-2 px-3 py-1 text-left text-xs ${index === active ? "bg-secondary" : "hover:bg-muted"}`}
          >
            <span className="shrink-0 font-mono font-medium">/{template.name}</span>
            <span className="min-w-0 truncate text-muted-foreground">{template.text}</span>
          </button>
        ))}
      </FloatingOverlay>
    ) : null,
  };
}
