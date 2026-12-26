# Documents

All documents under `docs/` are hand-edited HTML; there is no Markdown source
and no generation step. `docs/index.html` is the entry point.

- Write only semantic HTML inside `<main>`. Styling lives in
  `docs/assets/docs.css`, and the sidebar, table of contents, and search are
  added by `docs/assets/docs.js`, so do not write them into pages.
- Give every `h2`-`h6` a unique `id`, use `<kbd>` for keys and `<code>` for
  identifiers, and wrap tables in `<div class="table-wrap">`.
- Put one fact in each `<li>`. When a list covers more than one topic, split it
  under its own subheading instead of growing a paragraph or table cell.
- In `docs/spec-overview.html`, put details inside `<details class="topic">`
  with a one-line takeaway in its `<summary>`. When a change affects a section,
  update its takeaway and figure together with the details.
- When adding, renaming, or removing a document, update
  `docs/assets/docs-nav.js` in the same change.
