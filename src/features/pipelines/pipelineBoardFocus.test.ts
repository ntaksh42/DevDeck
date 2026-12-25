import { afterEach, describe, expect, it } from "vitest";
import { focusPipelineBoard } from "./pipelineBoard";

describe("focusPipelineBoard", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("returns to the focused pipeline while every pipeline is folded", () => {
    document.body.innerHTML = `
      <button data-board-header="a" tabindex="-1"></button>
      <button data-board-header="b" tabindex="0"></button>`;
    focusPipelineBoard();
    expect((document.activeElement as HTMLElement).dataset.boardHeader).toBe("b");
  });

  it("returns to the selected run, and to the pipeline when no run is selected", () => {
    document.body.innerHTML = `
      <button data-board-header="b" tabindex="0"></button>
      <div data-primary-grid="true"><div role="row" tabindex="0" aria-selected="true" id="run"></div></div>`;
    focusPipelineBoard();
    expect(document.activeElement?.id).toBe("run");

    document.getElementById("run")!.setAttribute("aria-selected", "false");
    focusPipelineBoard();
    expect((document.activeElement as HTMLElement).dataset.boardHeader).toBe("b");
  });
});
