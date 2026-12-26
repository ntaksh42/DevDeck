import DOMPurify from "dompurify";

export function isSvgFilePath(path: string): boolean {
  return /\.svg$/i.test(path);
}

const EXTERNAL_REF_ATTRS = ["href", "xlink:href", "src"];
const URL_FUNC = /url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^)]*))\s*\)/gi;
const IMPORT_RULE = /@import\b(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^;"'])*(?:;|$)/gi;

function stripExternalUrls(value: string): string {
  return value.replace(URL_FUNC, (full, double: string | undefined, single: string | undefined, bare: string | undefined) =>
    (double ?? single ?? bare ?? "").trim().startsWith("#") ? full : "none",
  );
}

function sanitizeSvgStyle(css: string): string {
  return stripExternalUrls(css.replace(IMPORT_RULE, ""));
}

/**
 * Turns SVG source into a safe `data:image/svg+xml` URL for `<img>` comparison.
 * Scripts, foreignObject, event handlers, and external references are stripped.
 */
export function svgContentToDataUrl(source: string | null | undefined): string | null {
  if (!source || !source.trim()) return null;
  if (typeof window === "undefined" || typeof XMLSerializer === "undefined") return null;
  const clean = DOMPurify.sanitize(source, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["script", "foreignObject", "iframe", "object", "embed"],
    RETURN_DOM: true,
  });
  const svg =
    clean instanceof Element && clean.localName.toLowerCase() === "svg"
      ? clean
      : "querySelector" in clean && typeof clean.querySelector === "function"
        ? clean.querySelector("svg")
        : null;
  if (!svg) return null;

  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    if (el.localName.toLowerCase() === "style") {
      el.textContent = sanitizeSvgStyle(el.textContent ?? "");
      continue;
    }
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (EXTERNAL_REF_ATTRS.includes(name) && !attr.value.trim().startsWith("#")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (/url\(/i.test(attr.value)) {
        el.setAttribute(attr.name, stripExternalUrls(attr.value));
      }
    }
  }

  if (!svg.getAttribute("xmlns")) {
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  const serialized = new XMLSerializer()
    .serializeToString(svg)
    // jsdom's XMLSerializer can emit a second xmlns attribute on HTML-parsed SVGs, which breaks strict XML image parsing.
    .replace(/^(<svg\b[^>]*?)\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"(?=[^>]*\s+xmlns=)/i, "$1");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
}
