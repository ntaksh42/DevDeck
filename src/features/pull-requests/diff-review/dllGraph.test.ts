import { expect, it } from "vitest";
import { buildDiffLines } from "./diffModel";
import { dllGraph } from "./dllGraph";
import { csharpGraph } from "./csharpGraph";

const same = (text: string) => buildDiffLines(text, text);

it("distinguishes actual call candidates from fields, unresolved types and chained properties", () => {
  const client = "class Client { private Service service; public void Run() { service.Read(); Api.Log(); order.Lines.Where(); } }";
  const graph = csharpGraph(new Map([
    ["/Client.cs", same(client)], ["/Api.cs", same("class Api {}")],
    ["/Service.cs", same("class Service { Model model; External dependency; } class Model {}")],
  ]));
  expect(graph.edges.map(e => [e.from, e.relation, e.to])).toEqual([
    ["Client", "calls", "Api"], ["Service", "has", "Model"],
    ["Client", "has", "Service"], ["Client", "calls", "Service"], ["Service", "has", "unresolved:External"],
  ]);
});

it("compares projects, external assemblies, native imports and central NuGet versions", () => {
  const old = '<Project><ItemGroup><Reference Include="Legacy" /></ItemGroup></Project>';
  const next = '<Project><ItemGroup><ProjectReference Include="../Core/Core.csproj" />' +
    '<PackageReference Include="PackageA" /><Reference Include="Vendor"><HintPath>lib/External.dll</HintPath></Reference></ItemGroup></Project>';
  const graph = dllGraph(new Map([
    ["/App/App.csproj", buildDiffLines(old, next)],
    ["/Core/Core.csproj", same("<Project><AssemblyName>MyCore</AssemblyName></Project>")],
    ["/Directory.Packages.props", same('<Project><ItemGroup><PackageVersion Include="PackageA" Version="1.2" /></ItemGroup></Project>')],
    ["/App/Native.cs", same('[DllImport("user32.dll")] static extern void Native();')],
    ["/App/packages.config", same('<packages><package id="OldPackage" version="2.0"/></packages>')],
  ]));
  expect(graph.owners.get("/App/Native.cs")).toBe("/App/App.csproj");
  expect(graph.types.get("/Core/Core.csproj")?.label).toBe("MyCore.dll");
  expect(graph.types.get("nuget:packagea@1.2")?.kind).toBe("NuGet 1.2");
  expect(graph.edges.map(e => e.to + " " + e.status)).toEqual(expect.arrayContaining([
    "/Core/Core.csproj added", "assembly:external.dll added", "nuget:packagea@1.2 added",
    "native:user32.dll same", "assembly:legacy.dll removed", "nuget:oldpackage@2.0 same",
  ]));
});

it("keeps standalone native references attached to the source file", () => {
  const graph = dllGraph(new Map([["/Native.cs", same('// [DllImport("ignored.dll")]\n[LibraryImport("lib.dll")]')]]));
  expect(graph.types.get("/Native.cs")?.kind).toBe("source");
  expect(graph.edges).toHaveLength(1);
  expect(graph.edges[0]).toMatchObject({ from: "/Native.cs", to: "native:lib.dll", index: 1 });
});
