import { createHighlighterCore } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";
import { READABLE_COLORS } from "./codeColors";
import { MAX_HIGHLIGHT_CHARS, type Token } from "./syntax";

/**
 * Longer lines (minified code) stay plain, as in VS Code. The highlighter spends many seconds on such a line,
 * and stopping its worker meanwhile, by opening another file, holds up the screen until it is through.
 */
const MAX_COLORED_LINE = 20_000;

const grammars = {
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  ini: () => import("shiki/langs/ini.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsonc: () => import("shiki/langs/jsonc.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  less: () => import("shiki/langs/less.mjs"),
  lua: () => import("shiki/langs/lua.mjs"),
  make: () => import("shiki/langs/make.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  perl: () => import("shiki/langs/perl.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  r: () => import("shiki/langs/r.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  shellscript: () => import("shiki/langs/shellscript.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  vb: () => import("shiki/langs/vb.mjs"),
  vue: () => import("shiki/langs/vue.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
};

// Reuse one Shiki HighlighterCore per worker and load languages lazily instead
// of leaking a new Oniguruma WASM instance on every language switch.
async function loadHighlighter(language: keyof typeof grammars) {
  return createHighlighterCore({
    engine: createOnigurumaEngine(import("shiki/wasm")),
    themes: [import("shiki/themes/light-plus.mjs"), import("shiki/themes/dark-plus.mjs")],
    langs: [grammars[language]()],
  });
}

let sharedHighlighter: Promise<Awaited<ReturnType<typeof loadHighlighter>>> | undefined;
const loadedLanguages = new Set<string>();
const pendingLanguages = new Map<string, Promise<void>>();

export async function highlightLines(content: string | null, language: string | null): Promise<Token[][] | null> {
  if (!content || !language || content.length > MAX_HIGHLIGHT_CHARS || !Object.prototype.hasOwnProperty.call(grammars, language)) return null;
  try {
    const langKey = language as keyof typeof grammars;
    if (!sharedHighlighter) {
      sharedHighlighter = loadHighlighter(langKey).then((highlighter) => {
        loadedLanguages.add(language);
        return highlighter;
      }).catch((error: unknown) => {
        sharedHighlighter = undefined;
        throw error;
      });
    }
    const highlighter = await sharedHighlighter;
    if (!loadedLanguages.has(language)) {
      let loading = pendingLanguages.get(language);
      if (!loading) {
        loading = highlighter.loadLanguage(grammars[langKey]()).then(() => {
          loadedLanguages.add(language);
        }).finally(() => {
          pendingLanguages.delete(language);
        });
        pendingLanguages.set(language, loading);
      }
      await loading;
    }
    const { tokens } = highlighter.codeToTokens(content.replace(/\r\n?/g, "\n"), {
      lang: language,
      themes: { light: "light-plus", dark: "dark-plus" },
      colorReplacements: READABLE_COLORS,
      tokenizeMaxLineLength: MAX_COLORED_LINE,
    });
    return tokens.map(line => line.map(({ content: text, htmlStyle }) => ({
      text,
      cls: "shiki-token",
      style: {
        "--diff-light": htmlStyle!.color,
        "--diff-dark": htmlStyle!["--shiki-dark"],
      },
    })));
  } catch {
    return null;
  }
}
