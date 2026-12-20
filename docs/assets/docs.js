// 各ページにサイドバー (文書一覧・目次・ページ内検索) と見出しリンクを付ける。file:// でも動く。
(() => {
  const base = new URL("..", document.currentScript.src);
  const main = document.querySelector("main");
  const make = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const here = location.href.split(/[?#]/)[0];
  const docList = (docs, className = "") =>
    make(
      "ul",
      { className },
      ...docs.map(([path, label]) => {
        const link = make("a", { href: new URL(path, base).href, textContent: label });
        if (link.href === here) link.setAttribute("aria-current", "page");
        return make("li", {}, link);
      }),
    );

  const listing = document.querySelector("[data-doc-list]");
  if (listing) {
    for (const { group, docs } of window.DOCS_NAV) {
      listing.append(make("h2", { textContent: group, id: group }), docList(docs, "doc-list"));
    }
  }

  // 畳んだ中にある要素を見せるため、囲む details をすべて開く。
  const reveal = (node) => {
    for (let box = node.closest("details"); box; box = box.parentElement.closest("details")) box.open = true;
  };
  const showHash = () => {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!target) return;
    reveal(target);
    target.scrollIntoView();
  };

  const headings = [...main.querySelectorAll("h2, h3, h4, h5, h6")];
  const tocLinks = new Map();
  const toc = make("ul", { className: "toc" });
  for (const heading of headings) {
    const level = Number(heading.tagName[1]);
    if (level <= 4) {
      const link = make("a", { href: `#${heading.id}`, className: `l${level}`, textContent: heading.textContent });
      tocLinks.set(heading, link);
      toc.append(make("li", {}, link));
    }
    const anchor = make("a", { href: `#${heading.id}`, className: "anchor", textContent: "#" });
    anchor.setAttribute("aria-label", `「${heading.textContent}」へのリンク`);
    heading.append(anchor);
  }

  const search = make("input", { type: "search", placeholder: "ページ内を検索 ( / )" });
  search.setAttribute("aria-label", "ページ内を検索");
  const status = make("p", { className: "status" });
  status.setAttribute("role", "status");
  const docsMenu = make("details", { open: !headings.length }, make("summary", { textContent: "文書一覧" }));
  for (const { group, docs } of window.DOCS_NAV) {
    docsMenu.append(make("p", { className: "group", textContent: group }), docList(docs));
  }
  const tocMenu = make("details", { open: true }, make("summary", { textContent: "このページの目次" }), toc);
  const body = make("div", { className: "sidebar-body" }, docsMenu, tocMenu);
  const sidebar = make(
    "nav",
    { className: "sidebar", id: "docs-sidebar" },
    make("div", { className: "sidebar-head" }, make("a", { href: new URL("index.html", base).href, textContent: "DevDeck ドキュメント" }), search, status),
    body,
  );
  sidebar.setAttribute("aria-label", "文書と目次");
  const menuButton = make("button", { type: "button", className: "menu-button", textContent: "目次と検索" });
  menuButton.setAttribute("aria-controls", "docs-sidebar");
  menuButton.setAttribute("aria-expanded", "false");
  const toggle = (open) => {
    sidebar.classList.toggle("open", open);
    menuButton.setAttribute("aria-expanded", String(open));
    (open ? search : menuButton).focus();
  };
  menuButton.addEventListener("click", () => toggle(!sidebar.classList.contains("open")));
  toc.addEventListener("click", () => sidebar.classList.contains("open") && toggle(false));
  document.body.classList.add("has-sidebar");
  document.body.prepend(menuButton, sidebar);

  // 検索: 一致した文字に色を付け、目次を一致のある節だけに絞る。Enter / Shift+Enter で前後へ移動する。
  let matches = [];
  let current = -1;
  const runSearch = () => {
    const query = search.value.trim().toLowerCase();
    matches = [];
    current = -1;
    const hits = new Set();
    if (query) {
      const trail = [];
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (/^H[2-6]$/.test(node.tagName)) {
            const level = Number(node.tagName[1]);
            while (trail.length && Number(trail.at(-1).tagName[1]) >= level) trail.pop();
            trail.push(node);
          }
          continue;
        }
        if (node.parentElement.closest(".anchor, svg, style")) continue;
        const text = node.data.toLowerCase();
        for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + query.length);
          matches.push(range);
          for (const heading of trail) hits.add(heading);
        }
      }
    }
    for (const [heading, link] of tocLinks) link.parentElement.hidden = Boolean(query) && !hits.has(heading);
    if (window.CSS?.highlights) CSS.highlights.set("docs-search", new Highlight(...matches));
    status.textContent = query ? `${matches.length} 件` : "";
  };
  const step = (delta) => {
    if (!matches.length) return;
    current = current < 0 ? (delta > 0 ? 0 : matches.length - 1) : (current + delta + matches.length) % matches.length;
    const range = matches[current];
    reveal(range.startContainer.parentElement);
    range.startContainer.parentElement.scrollIntoView({ block: "center" });
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    status.textContent = `${current + 1} / ${matches.length} 件`;
  };
  search.addEventListener("input", runSearch);
  search.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (search.value) {
        search.value = "";
        runSearch();
      } else if (sidebar.classList.contains("open")) toggle(false);
      else search.blur();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && sidebar.classList.contains("open")) return toggle(false);
    if (event.key !== "/" || event.ctrlKey || event.altKey || event.metaKey || event.target.closest("input")) return;
    event.preventDefault();
    if (getComputedStyle(sidebar).visibility === "hidden") toggle(true);
    else search.focus();
  });

  // 表示中の節を目次で示す。
  let active;
  const tracked = [...tocLinks.keys()];
  const track = () => {
    let heading = tracked[0];
    for (const candidate of tracked) {
      if (candidate.getBoundingClientRect().top > 90) break;
      heading = candidate;
    }
    if (!heading || heading === active) return;
    if (active) tocLinks.get(active).removeAttribute("aria-current");
    active = heading;
    const link = tocLinks.get(heading);
    link.setAttribute("aria-current", "true");
    const box = body.getBoundingClientRect();
    const row = link.getBoundingClientRect();
    if (row.top < box.top || row.bottom > box.bottom) body.scrollTop += row.top - box.top - box.height / 3;
  };
  let queued = false;
  document.addEventListener(
    "scroll",
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        track();
      });
    },
    { passive: true },
  );
  showHash();
  window.addEventListener("hashchange", showHash);
  // 同じ番号をもう一度押したときは hashchange が起きないため、クリックでも開く。
  document.addEventListener("click", (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (link && link.hash === location.hash) showHash();
  });
  track();

  // Mermaid の図がある文書だけ CDN から読み込む。オフラインではソースがそのまま表示される。
  if (main.querySelector("pre.mermaid")) {
    import("https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs")
      .then(({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, theme: "default" });
        return mermaid.run({ querySelector: "pre.mermaid" });
      })
      .catch((error) => console.warn("Mermaid を読み込めませんでした。", error));
  }
})();
