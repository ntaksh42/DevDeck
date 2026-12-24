/**
 * Pure helpers for rendering Azure DevOps rich text (descriptions, comments)
 * into sanitized HTML for the preview iframe: image hydration, markdown-ish
 * fallback rendering, mention display-name substitution, and HTML escaping.
 * No React — kept separate from the component so it can be unit-tested.
 */

import DOMPurify from "dompurify";
import {
  applyHydratedImageSource,
  isAbsoluteAzdoAttachmentUrl,
  toAzdoAttachmentUrl,
} from "@/lib/azdoAttachmentUrl";

// Azure DevOps substitutes attachment URLs in rendered comment HTML with a
// U+0006 control character. It appears both as a bare prefix on an otherwise
// usable path and as a whole-URL replacement.
const ATTACHMENT_PLACEHOLDER = "\u0006";
const PLACEHOLDER_PREFIX = /^\u0006+/;

// True when the HTML carries an attachment URL the backend can fetch, i.e. one
// `toAzdoAttachmentUrl` accepts. Used to decide whether the source HTML is worth
// preferring over rendered HTML whose src was replaced by the placeholder.
function hasAzdoAttachmentUrl(html: string): boolean {
  const matches = html.match(/src\s*=\s*["'][^"']+["']/gi) ?? [];
  return matches.some((attribute) => {
    const src = attribute.replace(/^src\s*=\s*["']/i, "").replace(/["']$/, "");
    return isAbsoluteAzdoAttachmentUrl(src);
  });
}

export function hydrateAuthenticatedImages(
  doc: Document,
  baseUrl: string | null | undefined,
  resolveImageSource: ((url: string) => Promise<string | null>) | undefined,
  syncHeight: () => void,
) {
  if (!resolveImageSource) return;

  for (const image of Array.from(doc.querySelectorAll("img"))) {
    const rawSrc = image.getAttribute("data-azdo-src") ?? image.getAttribute("src");
    if (!rawSrc || isInlineImageSource(rawSrc) || image.dataset.azdoImageHydrated) {
      continue;
    }

    const strippedSrc = stripPlaceholderPrefix(rawSrc);
    // A src that was *only* the placeholder leaves nothing to resolve. Skipping
    // it would leave an unfetchable img rendering just its alt text, so report
    // it like any other attachment that cannot be loaded.
    if (!strippedSrc) {
      image.dataset.azdoImageHydrated = "true";
      replaceWithImageError(doc, image, syncHeight);
      continue;
    }

    const attachmentUrl = toAzdoAttachmentUrl(strippedSrc, baseUrl);
    if (!attachmentUrl) continue;

    image.dataset.azdoImageHydrated = "true";
    void resolveImageSource(attachmentUrl)
      .then((dataUrl) => {
        if (!image.isConnected) return;
        // A resolver that yields no data URL leaves the original authenticated
        // src in place, which the iframe cannot fetch — show the error instead
        // of a broken image rendering only its alt text.
        if (!dataUrl) {
          replaceWithImageError(doc, image, syncHeight);
          return;
        }
        applyHydratedImageSource(image, dataUrl);
        syncHeight();
      })
      .catch(() => {
        if (!image.isConnected) return;
        replaceWithImageError(doc, image, syncHeight);
      });
  }
}

function replaceWithImageError(doc: Document, image: HTMLImageElement, syncHeight: () => void) {
  image.dataset.azdoImageError = "true";
  const fallback = doc.createElement("span");
  fallback.textContent = "Image could not be loaded. Check Azure DevOps auth or attachment permissions.";
  fallback.className = "azdo-image-error";
  image.replaceWith(fallback);
  syncHeight();
}

// Azure DevOps sometimes emits attachment srcs prefixed with a U+0006 control
// character (see `commentRichHtml`). When the source HTML is unavailable to
// swap in, drop the prefix so the remaining path can still resolve against the
// organization base URL instead of failing as an unfetchable src.
function stripPlaceholderPrefix(src: string): string {
  return src.replace(PLACEHOLDER_PREFIX, "");
}

function isInlineImageSource(src: string): boolean {
  return /^(data|blob):/i.test(src);
}

// Strip raw Azure DevOps service HTML to a safe subset before it reaches the
// preview iframe. DOMPurify removes <script>, <meta> (so meta-refresh cannot
// run), on* handlers, and dangerous URI schemes while keeping the markup the
// web UI relies on (mentions, links, images, tables). `data-*` attributes such
// as `data-vss-mention` and the hydration markers survive the html profile.
// `target`/`referrerpolicy` are allowed so links keep opening in a new tab and
// images do not leak a Referer to external trackers. The image hook is scoped
// to this call so it cannot affect other DOMPurify users (e.g. markdown.tsx).
function setImageReferrerPolicy(node: Element) {
  if (node.tagName === "IMG") {
    node.setAttribute("referrerpolicy", "no-referrer");
  }
}

const workItemPurify = DOMPurify(window);
// Set once: a configuration passed to each sanitize() call is parsed again every
// time, which costs more than sanitizing a short comment.
workItemPurify.setConfig({
  USE_PROFILES: { html: true },
  ADD_ATTR: ["target", "referrerpolicy", "data-azdo-src"],
});

function sanitizeRichHtml(html: string, deferAttachmentBaseUrl?: string | null): string {
  const defer = deferAttachmentBaseUrl !== undefined;
  const hook = (node: Element) => {
    setImageReferrerPolicy(node);
    if (!defer || node.tagName !== "IMG") return;
    const rawSrc = node.getAttribute("src");
    if (!rawSrc || isInlineImageSource(rawSrc)) return;
    const stripped = stripPlaceholderPrefix(rawSrc);
    // Defer authenticated Azure DevOps attachment fetches until hydrateAuthenticatedImages
    // runs so unauthenticated requests do not 401 or block iframe onLoad/height measurement.
    if (!stripped || toAzdoAttachmentUrl(stripped, deferAttachmentBaseUrl)) {
      node.setAttribute("data-azdo-src", rawSrc);
      node.removeAttribute("src");
      node.removeAttribute("srcset");
      node.removeAttribute("sizes");
    }
  };
  workItemPurify.addHook("afterSanitizeAttributes", hook);
  try {
    return workItemPurify.sanitize(html);
  } finally {
    workItemPurify.removeHook("afterSanitizeAttributes", hook);
  }
}

export function buildRichHtmlDocument(
  html: string,
  density: "compact" | "comfortable" | "comment" = "compact",
  theme: "light" | "dark" = "light",
  deferAttachmentBaseUrl?: string | null,
): string {
  const fontSize = density === "comfortable" ? 14 : 13;
  const lineHeight = density === "comfortable" ? 1.55 : 1.5;
  const paragraphMargin = density === "comfortable" ? 10 : 6;
  const safeHtml = sanitizeRichHtml(html, deferAttachmentBaseUrl);
  // Hard-coded hex equivalents of the app's `.dark` HSL variables in
  // src/index.css (--foreground, --muted-foreground, --border, --link),
  // since this document is sandboxed and cannot see the app's CSS variables.
  const colors =
    theme === "dark"
      ? {
          background: "transparent",
          text: "#f8fafc",
          link: "#88c2fc",
          border: "#303e55",
          thBackground: "#1e293b",
          preBackground: "#1e293b",
          blockquoteText: "#a8b5c7",
          errorText: "#fca5a5",
          errorBackground: "#450a0a",
          errorBorder: "#7f1d1d",
        }
      : {
          background: "#fff",
          text: "#0f172a",
          link: "#2563eb",
          border: "#dbe3ef",
          thBackground: "#f8fafc",
          preBackground: "#f8fafc",
          blockquoteText: "#475569",
          errorText: "#991b1b",
          errorBackground: "#fef2f2",
          errorBorder: "#fecaca",
        };
  return `<!doctype html>
<html>
<head>
  <base target="_blank">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    :root { color-scheme: ${theme}; }
    html, body { margin: 0; padding: 0; background: ${colors.background}; }
    body {
      box-sizing: border-box;
      color: ${colors.text};
      font: ${fontSize}px/${lineHeight} -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      overflow-wrap: anywhere;
      padding: ${density === "comment" ? "0" : "4px 8px"};
    }
    * { box-sizing: border-box; }
    p { margin: 0 0 ${paragraphMargin}px; }
    p:last-child, ul:last-child, ol:last-child, table:last-child, pre:last-child { margin-bottom: 0; }
    ul, ol { margin: 0 0 ${paragraphMargin}px 20px; padding: 0; }
    li { margin: 3px 0; }
    a { color: ${colors.link}; text-decoration: none; }
    a:hover { text-decoration: underline; }
    .azdo-mention { color: ${colors.link}; font-weight: 500; }
    img, video { max-width: 100%; height: auto; border: 1px solid ${colors.border}; border-radius: 4px; }
    img { cursor: zoom-in; }
    .azdo-image-error {
      display: inline-block;
      margin: 2px 0;
      padding: 6px 8px;
      color: ${colors.errorText};
      background: ${colors.errorBackground};
      border: 1px solid ${colors.errorBorder};
      border-radius: 4px;
    }
    table { width: 100%; margin: 0 0 ${paragraphMargin}px; border-collapse: collapse; font-size: ${fontSize}px; }
    th, td { border: 1px solid ${colors.border}; padding: 5px 7px; text-align: left; vertical-align: top; }
    th { background: ${colors.thBackground}; font-weight: 600; }
    pre, code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; }
    pre { margin: 0 0 6px; padding: 6px; overflow: auto; border: 1px solid ${colors.border}; border-radius: 4px; background: ${colors.preBackground}; }
    blockquote { margin: 0 0 6px; padding-left: 8px; border-left: 2px solid ${colors.border}; color: ${colors.blockquoteText}; }
  </style>
</head>
<body>${safeHtml}</body>
</html>`;
}

function normalizeRichHtml(value: string | null | undefined): string | null {
  const html = decodeEscapedRichHtml(value)?.trim();
  if (!html) return null;
  if (/<\/?[a-z][^>]*>/i.test(html) || /<(img|video|table|pre|blockquote|ul|ol|li|a)\b/i.test(html)) {
    return html;
  }
  return null;
}

export function richFieldHtml(value: string | null | undefined): string | null {
  return normalizeRichHtml(value) ?? markdownishTextToHtml(value);
}

function decodeEscapedRichHtml(value: string | null | undefined): string | null {
  const html = value?.trim();
  if (!html) return null;
  // Real markup means escaped tags are text the author wrote, such as a code sample.
  if (/<\/?[a-z][^>]*>/i.test(html)) return html;
  if (!/&lt;\/?(?:a|blockquote|br|div|img|li|ol|p|pre|span|strong|table|td|th|tr|ul)\b/i.test(html)) {
    return html;
  }
  const decoded = decodeBasicHtmlEntities(html);
  return /<\/?[a-z][^>]*>/i.test(decoded) ? decoded : html;
}

export function commentRichHtml(
  renderedText: string | null | undefined,
  plainText: string | null | undefined,
  mentionDisplayNames: ReadonlyMap<string, string>,
): string {
  // Substitute mention tokens on the final HTML so both the rendered-HTML
  // path and the escaped plain-text path produce the same styled mention.
  const renderedHtml = normalizeRichHtml(renderedText);
  const sourceHtml = normalizeRichHtml(plainText);
  // Azure DevOps can replace attachment URLs in renderedText with a U+0006
  // placeholder. The source HTML still holds the authenticated attachment URL,
  // so prefer it whenever it carries one. Match on the placeholder character
  // itself rather than one exact src=" spelling: the quote style and the
  // leading slash both vary by response shape, and the attachment may be a PR
  // attachment rather than a work item one.
  const html =
    (renderedHtml?.includes(ATTACHMENT_PLACEHOLDER) && sourceHtml && hasAzdoAttachmentUrl(sourceHtml)
      ? sourceHtml
      : renderedHtml) ??
    sourceHtml ??
    markdownishTextToHtml(plainText) ??
    "No text";
  return replaceAzureMentionDisplayNamesInHtml(html, mentionDisplayNames) ?? html;
}

function markdownishTextToHtml(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;

  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let listItems: string[] = [];
  let tableRows: string[][] = [];
  let codeLines: string[] = [];
  let inCode = false;

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(`<ul>${listItems.map((item) => `<li>${formatInlineMarkdown(item)}</li>`).join("")}</ul>`);
    listItems = [];
  };
  const flushTable = () => {
    if (tableRows.length === 0) return;
    const [head, ...body] = tableRows;
    blocks.push(
      `<table><thead><tr>${head.map((cell) => `<th>${formatInlineMarkdown(cell)}</th>`).join("")}</tr></thead><tbody>${body
        .map((row) => `<tr>${row.map((cell) => `<td>${formatInlineMarkdown(cell)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`,
    );
    tableRows = [];
  };
  const flushCode = () => {
    if (codeLines.length === 0) return;
    blocks.push(`<pre><code>${escapeHtml(codeLines.join("\n")) ?? ""}</code></pre>`);
    codeLines = [];
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (inCode) {
        inCode = false;
        flushCode();
      } else {
        flushList();
        flushTable();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      flushTable();
      continue;
    }

    const listMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (listMatch) {
      flushTable();
      listItems.push(listMatch[1]);
      continue;
    }

    if (isMarkdownTableRow(trimmed)) {
      flushList();
      if (!/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(trimmed)) {
        tableRows.push(splitMarkdownTableRow(trimmed));
      }
      continue;
    }

    flushList();
    flushTable();
    blocks.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
  }

  flushList();
  flushTable();
  flushCode();
  return blocks.join("");
}

function isMarkdownTableRow(value: string): boolean {
  return value.includes("|") && splitMarkdownTableRow(value).length >= 2;
}

function splitMarkdownTableRow(value: string): string[] {
  return value.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function formatInlineMarkdown(value: string): string {
  // Code spans are swapped for placeholders first so bold/link syntax inside
  // them stays literal, while code inside bold/link text still renders.
  const codeSpans: string[] = [];
  const withPlaceholders = (escapeHtml(value) ?? "").replace(/`([^`]+)`/g, (_match, code: string) => {
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000${codeSpans.length - 1}\u0000`;
  });
  return withPlaceholders
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\u0000(\d+)\u0000/g, (_match, index: string) => codeSpans[Number(index)]);
}

export function commentAuthorInitials(name: string | null | undefined): string {
  const normalized = name?.trim();
  if (!normalized) return "?";
  if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(normalized)) return [...normalized][0];
  const parts = normalized.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return [...normalized].slice(0, 2).join("").toUpperCase();
}

function replaceAzureMentionDisplayNamesInHtml(
  value: string | null | undefined,
  mentionDisplayNames: ReadonlyMap<string, string>,
): string | null | undefined {
  // Runs even when no display names are known: an unresolved `@<id>` token must
  // still be neutralized so the sanitizer cannot mistake `<id>` for an unknown
  // HTML tag and silently drop it (which left only a stray "@" in the preview).
  if (!value) return value;
  return value.replace(
    /@(?:<|&lt;)([^<>&]+)(?:>|&gt;)/g,
    (_token, encodedId: string) => {
      const displayName = mentionDisplayNameForId(
        mentionDisplayNames,
        encodedId,
      );
      if (displayName) {
        // Mention-styled span so client-side substitutions look the same as
        // mentions resolved by Azure DevOps itself.
        return `<span class="azdo-mention">@${escapeHtml(displayName) ?? displayName}</span>`;
      }
      // No display name available: keep the literal `@<id>` as visible text by
      // escaping the angle brackets, so the id survives sanitization instead of
      // being parsed (and dropped) as markup.
      const rawId = decodeBasicHtmlEntities(encodedId);
      return `@&lt;${escapeHtml(rawId) ?? rawId}&gt;`;
    },
  );
}

function mentionDisplayNameForId(
  mentionDisplayNames: ReadonlyMap<string, string>,
  id: string,
): string | null {
  const normalizedId = decodeBasicHtmlEntities(id).trim();
  return (
    mentionDisplayNames.get(normalizedId) ??
    mentionDisplayNames.get(normalizedId.toLowerCase()) ??
    null
  );
}

function decodeBasicHtmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function escapeHtml(value: string | null | undefined): string | null {
  if (!value) return null;
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
