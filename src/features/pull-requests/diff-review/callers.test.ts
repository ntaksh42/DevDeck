import { expect, it } from "vitest";
import { callerLines, symbols, unchangedPaths } from "./callers";

it("excludes old, changed and deleted paths and normalizes search duplicates", () => {
  expect(unchangedPaths([{path: "/new", originalPath: "/old"}, {path: "/deleted", originalPath: null}],
    ["new", "old", "/deleted", "/app", "app"])).toEqual(["/app"]);
});
it("shows the actual invocation, not its definition, comment or a longer identifier", () => {
  const hits = callerLines("function run() {\r\n// run()\r\nrerun()\r\nobj.run<T>(1)", "run");
  expect(hits).toMatchObject([{ line: 4, start: 1, offset: 4 }]);
});
it("recognizes Unicode names and skips control flow", () => {
  expect(symbols("if (再試行())").map(m => m[0])).toEqual(["再試行"]);
});
