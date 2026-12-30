//! Plain text of a work item comment, which is HTML or markdown.

/// Elements comments are written with. Anything else after a `<` is text: a
/// markdown comment can hold `count < 3` or `List<int>`.
#[rustfmt::skip]
const HTML_TAGS: [&str; 69] = [
    "a", "abbr", "b", "big", "blockquote", "body", "br", "caption", "center", "cite", "code", "col",
    "colgroup", "dd", "del", "details", "div", "dl", "dt", "em", "figcaption", "figure", "font",
    "h1", "h2", "h3", "h4", "h5", "h6", "head", "hr", "html", "i", "iframe", "img", "input", "ins", "kbd",
    "label", "li", "mark", "ol", "p", "pre", "q", "s", "samp", "section", "small", "span",
    "strike", "strong", "style", "sub", "summary", "sup", "svg", "table", "tbody", "td", "tfoot", "th",
    "thead", "time", "tr", "tt", "u", "ul", "video",
];

/// Length of the HTML tag or comment `text` starts with, if it does.
fn tag_len(text: &str) -> Option<usize> {
    if text.starts_with("<!--") {
        return text.find("-->").map(|end| end + 3);
    }
    let end = text.find('>')?;
    // `<![if ...]>`, `<?xml ...>`
    if text[1..].starts_with(['!', '?']) {
        return Some(end + 1);
    }
    let inner = text[1..end].trim_start_matches('/');
    let name = inner
        .split(|c: char| c.is_whitespace() || c == '/')
        .next()?
        .to_ascii_lowercase();
    // Office pastes elements such as `<o:p>`; `a::b` is code.
    let office = name.contains(':') && !name.contains("::");
    (office || HTML_TAGS.contains(&name.as_str())).then_some(end + 1)
}

/// Replaces tags with spaces, decodes the few entities Azure DevOps emits and
/// collapses whitespace.
pub(super) fn strip_markup(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('<') {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        let skipped = tag_len(rest);
        out.push(if skipped.is_some() { ' ' } else { '<' });
        rest = &rest[skipped.unwrap_or(1)..];
    }
    out.push_str(rest);
    let decoded = out
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&");
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Replaces links that mention `me` (`<a data-vss-mention="version:2.0,GUID">@Name</a>`)
/// with `@you`, as pull request comments show it.
pub(super) fn clean_mention_links(text: &str, me: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("<a ") {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        let Some(tag) = rest.find('>').map(|end| &rest[..=end]) else {
            break;
        };
        let close = rest.find("</a>").map(|at| at + "</a>".len());
        match close {
            Some(close)
                if tag.contains("data-vss-mention") && super::wi_mentions::mentions(tag, me) =>
            {
                out.push_str("@you");
                rest = &rest[close..];
            }
            _ => {
                out.push_str(tag);
                rest = &rest[tag.len()..];
            }
        }
    }
    out.push_str(rest);
    out
}
