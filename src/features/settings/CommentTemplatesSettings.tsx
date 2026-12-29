import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { loadCommentTemplates, saveCommentTemplates, templateName, type CommentTemplate } from "@/lib/commentTemplates";
import { SettingsRow } from "./SettingsRow";

const FIELD = "rounded-md border border-input bg-field px-2 text-xs outline-none focus:ring-2 focus:ring-ring";

/** The texts offered by `/` in a pull request comment, saved as they are typed. */
export function CommentTemplatesSettings() {
  const [templates, setTemplates] = useState(loadCommentTemplates);
  const [added, setAdded] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  function commit(next: CommentTemplate[]) {
    setTemplates(next);
    saveCommentTemplates(next);
  }
  const update = (id: string, patch: Partial<CommentTemplate>) =>
    commit(templates.map((template) => (template.id === id ? { ...template, ...patch } : template)));

  return (
    <SettingsRow
      title="Comment templates"
      description={<>Type <code>/</code> and the name in a pull request comment to insert the text.</>}
    >
      <div className="grid gap-2">
        {templates.length === 0 ? <p className="text-sm text-muted-foreground">No templates.</p> : null}
        {templates.map((template) => (
          <div key={template.id} className="flex items-start gap-2">
            <span className="flex shrink-0 items-center gap-1">
              <span aria-hidden="true" className="font-mono text-xs text-muted-foreground">/</span>
              <input
                value={template.name}
                autoFocus={template.id === added}
                onChange={(event) => update(template.id, { name: templateName(event.target.value) })}
                aria-label="Template name"
                placeholder="name"
                className={`${FIELD} h-8 w-28 font-mono`}
              />
            </span>
            <textarea
              value={template.text}
              onChange={(event) => update(template.id, { text: event.target.value })}
              aria-label={`Text of /${template.name}`}
              placeholder="Text to insert"
              rows={1}
              // As tall as the text, up to a limit.
              className={`${FIELD} max-h-40 min-h-8 min-w-0 flex-1 resize-none py-1.5 [field-sizing:content]`}
            />
            <button
              type="button"
              onClick={() => {
                commit(templates.filter((other) => other.id !== template.id));
                addRef.current?.focus();
              }}
              aria-label={`Delete /${template.name}`}
              className="mt-0.5 rounded-md border border-border p-1.5 text-muted-foreground hover:bg-destructive hover:text-destructive-foreground"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
        <div>
          <button
            ref={addRef}
            type="button"
            onClick={() => {
              const id = crypto.randomUUID();
              setAdded(id);
              commit([...templates, { id, name: "", text: "" }]);
            }}
            className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-accent"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add template
          </button>
        </div>
      </div>
    </SettingsRow>
  );
}
