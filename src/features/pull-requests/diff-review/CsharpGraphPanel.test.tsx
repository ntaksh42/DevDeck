import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook } from "@testing-library/react";
import { beforeAll, expect, it, vi } from "vitest";
import { CsharpGraphPanel } from "./CsharpGraphPanel";
import { buildDiffLines } from "./diffModel";
import { useDependencySources } from "./useDependencySources";

beforeAll(() => vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }));

function show(files: Record<string, string>, path: string) {
  const lines = new Map(Object.entries(files).map(([file, text]) => [file, buildDiffLines(text, text)]));
  const { container } = render(<QueryClientProvider client={new QueryClient()}>
    <CsharpGraphPanel pr={{} as never} changes={undefined} origin={{ path, index: 0 }} onClose={vi.fn()} onOpen={vi.fn()} onFollow={vi.fn()}
      corpus={{ lines, stats: new Map(), done: true, partial: false, failed: false, remaining: 0 }} />
  </QueryClientProvider>);
  return {
    bands: [...container.querySelectorAll<HTMLElement>("[data-group]")].map(el => el.dataset.group),
    nodes: [...container.querySelectorAll<HTMLElement>("[data-node]")].map(el => el.dataset.node),
  };
}

const code = { "A.cs": "class A { B b; }", "B.cs": "class B {}" };

it("draws projects of the same name once", () => {
  const { bands, nodes } = show({ "/x/X.csproj": "<Project />", "/a/T.csproj": "<Project />", "/b/T.csproj": "<Project />", "/a/A.cs": code["A.cs"], "/b/B.cs": code["B.cs"] }, "/a/A.cs");
  expect(bands).toEqual(["T"]);
  expect(nodes.sort()).toEqual(["A", "B"]);
});

it("uses folders as layers only without several projects, and keeps equal folder names apart", () => {
  const files = { "/Sales/Services/A.cs": code["A.cs"], "/Billing/Services/B.cs": code["B.cs"] };
  expect(show(files, "/Sales/Services/A.cs").bands).toEqual(["/Sales/Services", "/Billing/Services"]);
  const projects = { "/x/X.csproj": "<Project />", "/y/Y.csproj": "<Project />", "/x/one/A.cs": code["A.cs"], "/x/two/B.cs": code["B.cs"] };
  expect(show(projects, "/x/one/A.cs").bands).toEqual(["X"]);
});

it("names the folders of a GitHub pull request in full", () => {
  const projects = { "x/X.csproj": "<Project />", "y/Y.csproj": "<Project />" };
  expect(show({ ...projects, "src/Sales/A.cs": code["A.cs"], "src/Billing/B.cs": code["B.cs"] }, "src/Sales/A.cs").bands).toEqual(["src/Sales", "src/Billing"]);
  expect(show(code, "A.cs").bands).toEqual(["/"]);
});

it("reads the package list at the top of a GitHub repository", () => {
  const lines = new Map([["packages.config", buildDiffLines("<packages />", "<packages />")]]);
  const corpus = { lines, stats: new Map(), done: true, partial: false, failed: false, remaining: 0 };
  const { result } = renderHook(() => useDependencySources({} as never, undefined, corpus), {
    wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>,
  });
  expect([...result.current.lines.keys()]).toEqual(["packages.config"]);
});
