import { expect, it } from "vitest";
import { symbolsToLookUp } from "./symbolAtCaret";

const text = "const order = service.load(OrderKind); // see Invoice";

function clickAt(offset: number) {
  const container = document.createElement("div");
  container.innerHTML = `<span data-diff-code-line="3"><span></span></span>`;
  const code = container.querySelector("span span")!;
  code.textContent = text;
  document.body.replaceChildren(container);
  window.getSelection()!.collapse(code.firstChild, offset);
  return container;
}

it("starts at the clicked name and keeps the others for the next press", () => {
  const container = clickAt(text.indexOf("OrderKind") + 2);
  expect(symbolsToLookUp("definition", text, 3, container)).toEqual({ name: "OrderKind", names: ["load", "order", "service", "OrderKind"] });
  // Not a call: the first call of the line.
  expect(symbolsToLookUp("callers", text, 3, container)).toEqual({ name: "load", names: ["load"] });
});

it("looks up a clicked name in a comment", () => {
  expect(symbolsToLookUp("definition", text, 3, clickAt(text.indexOf("Invoice")))?.name).toBe("Invoice");
});

it("starts at the first name when the cursor left the clicked line or nothing was clicked", () => {
  expect(symbolsToLookUp("definition", text, 4, clickAt(text.indexOf("OrderKind")))?.name).toBe("load");
  window.getSelection()!.removeAllRanges();
  expect(symbolsToLookUp("definition", text, 3, document.body)?.name).toBe("load");
  expect(symbolsToLookUp("definition", "{", 3, document.body)).toBeNull();
});
