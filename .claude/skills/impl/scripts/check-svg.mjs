#!/usr/bin/env node
// Checks a PR overview SVG for problems that are easy to miss in the source
// (clipped, overlapping or tiny text) and renders it the way GitHub shows it.
//
// Usage: node check-svg.mjs <file.svg>
// Writes <file>.png (light and dark page stacked); exits 1 on any problem.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

if (!process.argv[2]) {
  console.error("Usage: node check-svg.mjs <file.svg>");
  process.exit(2);
}
const file = resolve(process.argv[2]);
const source = readFileSync(file, "utf8");

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 2 });
  await page.setContent('<body style="margin:0"></body>');
  const problems = await page.evaluate((svgSource) => {
    const parsed = new DOMParser().parseFromString(svgSource, "image/svg+xml");
    const error = parsed.querySelector("parsererror");
    if (error) return [`invalid XML: ${error.textContent.trim().slice(0, 200)}`];
    const svg = document.importNode(parsed.documentElement, true);
    const view = svg.viewBox?.baseVal;
    if (!view?.width) return ["the root <svg> needs a viewBox"];

    const found = [];
    if (view.width !== 820) found.push(`viewBox width is ${view.width}, expected 820`);
    if (svg.querySelector("script, foreignObject")) found.push("script / foreignObject is not allowed");
    if (/(href|src)\s*=\s*["']https?:|url\(\s*["']?https?:|@import/.test(svgSource)) {
      found.push("external resources do not load on GitHub");
    }

    // Draw at scale 1 so client rects are in viewBox units.
    svg.setAttribute("width", view.width);
    svg.setAttribute("height", view.height);
    svg.style.display = "block";
    document.body.append(svg);
    const inside = (inner, outer, slack) =>
      inner.left >= outer.left - slack && inner.right <= outer.right + slack &&
      inner.top >= outer.top - slack && inner.bottom <= outer.bottom + slack;
    const canvas = svg.getBoundingClientRect();
    const boxes = [...svg.querySelectorAll("rect")]
      .filter((rect) => !rect.closest("defs"))
      .map((rect) => rect.getBoundingClientRect());
    const texts = [...svg.querySelectorAll("text")]
      .filter((node) => node.textContent.trim())
      .map((node) => ({ node, label: node.textContent.trim().slice(0, 30), box: node.getBoundingClientRect() }));

    texts.forEach(({ node, label, box }, index) => {
      for (const part of [node, ...node.querySelectorAll("tspan")]) {
        // Include transform="scale(...)" on the text or its groups.
        const matrix = part.getScreenCTM();
        const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
        const size = Math.round(parseFloat(getComputedStyle(part).fontSize) * scale * 10) / 10;
        if (size < 12) found.push(`text is ${size}px (minimum 12): "${label}"`);
      }
      // A text must be fully inside or fully outside every box.
      const crossed = boxes.some((b) =>
        Math.min(box.right, b.right) - Math.max(box.left, b.left) > 3 &&
        Math.min(box.bottom, b.bottom) - Math.max(box.top, b.top) > 3 &&
        !inside(box, b, 2));
      if (!inside(box, canvas, 0)) found.push(`text leaves the image: "${label}"`);
      else if (crossed) found.push(`text crosses a box edge: "${label}"`);
      for (const other of texts.slice(index + 1)) {
        const overlapX = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
        const overlapY = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
        // Line boxes of neighbouring lines touch, so only a deep overlap counts.
        if (overlapX > 1 && overlapY > 6) found.push(`texts overlap: "${label}" / "${other.label}"`);
      }
    });
    return found;
  }, source);

  // GitHub shows the file through <img>, so render it the same way.
  const uri = `data:image/svg+xml;base64,${Buffer.from(source).toString("base64")}`;
  const cell = (color) => `<div style="background:${color};padding:24px"><img src="${uri}" style="display:block;width:820px"></div>`;
  await page.setContent(`<body style="margin:0;width:868px">${cell("#ffffff")}${cell("#0d1117")}</body>`);
  await page.setViewportSize({ width: 868, height: 600 });
  const png = file.replace(/\.svg$/i, "") + ".png";
  await page.screenshot({ path: png, fullPage: true });

  console.log(`rendered: ${png}`);
  for (const problem of problems) console.log(`problem: ${problem}`);
  if (problems.length) process.exitCode = 1;
  else console.log("ok");
} finally {
  await browser.close();
}
