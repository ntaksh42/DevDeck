import { describe, expect, it } from "vitest";
import { isSvgFilePath, svgContentToDataUrl } from "./svgImageUrl";

function decodeSvg(url: string | null): string {
  expect(url).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
  return decodeURIComponent(url!.slice("data:image/svg+xml;charset=utf-8,".length));
}

describe("svgImageUrl", () => {
  it("recognizes .svg paths case-insensitively", () => {
    expect(isSvgFilePath("/icons/logo.svg")).toBe(true);
    expect(isSvgFilePath("/icons/logo.SVG")).toBe(true);
    expect(isSvgFilePath("/icons/logo.svg.txt")).toBe(false);
    expect(isSvgFilePath("/icons/logo.png")).toBe(false);
  });

  it("returns null for empty or non-svg input", () => {
    expect(svgContentToDataUrl("")).toBeNull();
    expect(svgContentToDataUrl("   ")).toBeNull();
    expect(svgContentToDataUrl("<div>not svg</div>")).toBeNull();
  });

  it("strips scripts, event handlers, foreignObject, and external references while keeping local refs", () => {
    const raw = `<svg viewBox="0 0 10 10">
      <defs><linearGradient id="g"><stop offset="0" stop-color="#000"/></linearGradient></defs>
      <style>@import url("https://evil.example/a.css"); .a { fill: url(https://evil.example/b.svg#x); stroke: url(#g); }</style>
      <script>alert(1)</script>
      <foreignObject><div>hi</div></foreignObject>
      <rect width="10" height="10" fill="url(#g)" onclick="alert(2)" />
      <image href="https://evil.example/track.png" width="5" height="5" />
      <use xlink:href="https://evil.example/ext.svg#i" />
      <use href="#g" />
    </svg>`;
    const decoded = decodeSvg(svgContentToDataUrl(raw));
    expect(decoded.match(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g)).toHaveLength(1);
    expect(decoded).not.toMatch(/<script/i);
    expect(decoded).not.toMatch(/foreignObject/i);
    expect(decoded).not.toMatch(/onclick/i);
    expect(decoded).not.toMatch(/evil\.example/i);
    expect(decoded).not.toMatch(/@import/i);
    expect(decoded).toContain('fill="url(#g)"');
    expect(decoded).toContain("stroke: url(#g)");
  });
});
