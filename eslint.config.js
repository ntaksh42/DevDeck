// Only the rules that protect behavior or a boundary in AGENTS.md. Style is left
// to the existing code; TypeScript itself covers types.
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

const tauriCore = {
  name: "@tauri-apps/api/core",
  message: "Call commands through src/lib/azdoCommands.ts so the browser demo keeps working.",
};

// app -> features -> components -> lib: a folder imports only from those after it.
// The rule replaces the one below instead of adding to it, so it repeats tauriCore.
const layer = (folder, upper, paths = [tauriCore]) => ({
  files: [`src/${folder}/**/*.{ts,tsx}`],
  ignores: ["src/**/*.test.{ts,tsx}"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        paths,
        patterns: [
          {
            regex: `^(@|\\.\\.?(/\\.\\.)*)/(${upper.join("|")})(/|$)`,
            message: `src/${folder} must not import from an upper layer (${upper.join(", ")}).`,
          },
        ],
      },
    ],
  },
});

export default tseslint.config({
  files: ["src/**/*.{ts,tsx}"],
  ignores: ["src/**/*.test.{ts,tsx}"],
  languageOptions: { parser: tseslint.parser },
  plugins: { "react-hooks": reactHooks, "@typescript-eslint": tseslint.plugin },
  // Older directives name rules that no longer report there.
  linterOptions: { reportUnusedDisableDirectives: "off" },
  rules: {
    "react-hooks/rules-of-hooks": "error",
    "react-hooks/exhaustive-deps": "error",
    "no-restricted-imports": [
      "error",
      {
        paths: [tauriCore],
      },
    ],
    "no-restricted-globals": ["error", { name: "confirm", message: "Use ConfirmDialog." }],
    "no-restricted-properties": [
      "error",
      { object: "window", property: "confirm", message: "Use ConfirmDialog." },
    ],
    "no-restricted-syntax": [
      "error",
      {
        selector: "Literal[value=/#[0-9a-fA-F]{6}\\b/]",
        message: "Take colors from the tokens in src/index.css and tailwind.config.ts.",
      },
      {
        selector: "TemplateElement[value.raw=/#[0-9a-fA-F]{6}\\b/]",
        message: "Take colors from the tokens in src/index.css and tailwind.config.ts.",
      },
    ],
  },
},
layer("lib", ["components", "features", "app"]),
layer("components", ["features", "app"]),
layer("features", ["app"]),
{
  ...layer("lib", ["components", "features", "app"], []),
  files: ["src/lib/commands/runtime.ts"],
}, {
  // These hold colors as data: editor theme, work item type palette, HTML for
  // other apps and the user-selectable frame color.
  files: [
    "src/features/pull-requests/diff-review/codeColors.ts",
    "src/lib/workItemColors.ts",
    "src/features/work-items/workItemHtml.ts",
    "src/lib/clipboardTable.ts",
    "src/lib/demo/settings.ts",
    "src/lib/frameColor.ts",
  ],
  rules: { "no-restricted-syntax": "off" },
});
