import type { ThemeRegistrationRaw } from "shiki/core";

type Palette = {
  text: string; comment: string; number: string; string: string; keyword: string; type: string;
  tag: string; attribute: string; attributeValue: string; value: string; code: string; delimiter: string;
};

/** The colors of the Azure DevOps web diff, read from the page. */
const LIGHT: Palette = {
  text: "#000000", comment: "#007200", number: "#007200", string: "#a31515", keyword: "#0000ff", type: "#008080",
  tag: "#800000", attribute: "#e50000", attributeValue: "#0000ff", value: "#0451a5", code: "#001188", delimiter: "#383838",
};
/** The same roles in the dark theme of the editor that page is built on. */
const DARK: Palette = {
  text: "#d4d4d4", comment: "#6a9955", number: "#b5cea8", string: "#ce9178", keyword: "#569cd6", type: "#3dc9b0",
  tag: "#569cd6", attribute: "#9cdcfe", attributeValue: "#ce9178", value: "#ce9178", code: "#74b0df", delimiter: "#808080",
};

const TYPES = ["entity.name.type", "entity.other.inherited-class", "support.class", "support.type", "variable.other.constant.object", "new.expr entity.name.function"];
const SCRIPTS = ["source.ts", "source.tsx", "source.js"];

/**
 * Names of functions and variables stay plain, and only script languages color
 * their types, as on Azure DevOps. More specific scopes win over shorter ones.
 */
function theme(name: string, type: "light" | "dark", c: Palette): ThemeRegistrationRaw {
  const rule = (color: string, scope: string[]) => ({ scope, settings: { foreground: color } });
  const settings = [
    { settings: { foreground: c.text, background: type === "light" ? "#ffffff" : "#1e1e1e" } },
    rule(c.keyword, ["keyword", "storage", "constant.language", "variable.language", "keyword.operator.new", "keyword.operator.expression", "keyword.operator.logical.python", "meta.preprocessor", "source.go support.type", "source.rust entity.name.type.numeric"]),
    rule(c.text, ["keyword.operator", "storage.type.function.arrow", "punctuation", "constant.other.placeholder"]),
    rule(c.comment, ["comment", "punctuation.definition.comment"]),
    rule(c.number, ["constant.numeric"]),
    rule(c.string, ["string", "punctuation.definition.string", "constant.character.escape"]),
    rule(c.text, ["meta.template.expression", "meta.interpolation"]),
    rule(c.type, TYPES.flatMap((scope) => SCRIPTS.map((source) => `${source} ${scope}`))),
    rule(c.keyword, SCRIPTS.map((source) => `${source} support.type.primitive`)),
    rule(c.tag, ["entity.name.tag", "entity.name.selector"]),
    rule(c.attribute, ["entity.other.attribute-name", "support.type.property-name.css"]),
    rule(c.attributeValue, ["text.html string", "text.xml string", "text.html punctuation.definition.string", "text.xml punctuation.definition.string"]),
    rule(c.delimiter, ["punctuation.definition.tag"]),
    rule(c.string, ["support.type.property-name.json", "support.type.property-name.json punctuation.support.type.property-name"]),
    rule(c.value, ["source.json string.quoted.double", "source.json string.quoted.double punctuation.definition.string", "source.json constant.language", "source.yaml string", "source.yaml punctuation.definition.string", "source.css support.constant"]),
    rule(c.type, ["source.yaml entity.name.tag"]),
    rule(c.keyword, ["markup.heading", "markup.heading entity.name.section", "punctuation.definition.heading", "punctuation.definition.list.begin.markdown"]),
    rule(c.string, ["markup.underline.link"]),
    rule(c.code, ["markup.inline.raw", "markup.inline.raw punctuation.definition.raw"]),
    rule(c.text, ["string.other.link"]),
  ];
  return { name, type, settings };
}

export const azureLight = theme("azure-light", "light", LIGHT);
export const azureDark = theme("azure-dark", "dark", DARK);
