import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DiffCodeText } from "./DiffCodeText";
import type { DiffLine } from "./diffModel";

const line: DiffLine = { kind: "context", baseLine: 1, targetLine: 1, text: "  log.info(name);" };

it.each([false, true])("places a single caret without changing textContent (wrap=%s)", (glueLead) => {
  for (const caret of [0, 1, 2, 6, 12, line.text.length]) {
    const { container, unmount } = render(
      <DiffCodeText
        line={line}
        tokens={undefined}
        commentRanges={[]}
        selected={[]}
        glueLead={glueLead}
        caret={caret}
        onCallers={vi.fn()}
      />,
    );
    expect(container.querySelectorAll('[data-diff-caret="true"]')).toHaveLength(1);
    expect(container.textContent).toBe(line.text);
    unmount();
  }
});
