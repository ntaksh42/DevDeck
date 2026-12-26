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

it("reads GitHub paths, which have no slash at the start, like those of Azure Repos", () => {
  const files = {
    "App/App.csproj": '<Project><ItemGroup><ProjectReference Include="..\\Core\\Core.csproj" /><PackageReference Include="A" /></ItemGroup></Project>',
    "Core/Core.csproj": "<Project />",
    "Native/Native.vcxproj": '<Project><ItemGroup><ClCompile Include="..\\Shared\\foo.cpp" /></ItemGroup></Project>',
    "Shared/foo.cpp": "int foo;",
    "Directory.Packages.props": '<Project><ItemGroup><PackageVersion Include="A" Version="1.2" /></ItemGroup></Project>',
    "Root.csproj": "<Project />",
    "packages.config": '<packages><package id="Old" version="2.0" /></packages>',
  };
  const read = (root: string) => dllGraph(new Map(Object.entries(files).map(([path, text]) => [root + path, same(text)])));
  const graph = read("");
  expect(graph.owners.get("Shared/foo.cpp")).toBe("Native/Native.vcxproj");
  expect(graph.edges.map(edge => `${edge.from} ${edge.to}`)).toEqual(["App/App.csproj Core/Core.csproj", "App/App.csproj nuget:a@1.2", "Root.csproj nuget:old@2.0"]);
  expect([...graph.types.keys()]).toEqual([...read("/").types.keys()].map(name => name.replace(/^\//, "")));
});

it("finds the project and the central versions of a folder whose name differs in case", () => {
  const graph = dllGraph(new Map([
    ["/App/Directory.Packages.props", same('<Project><ItemGroup><PackageVersion Include="A" Version="1.2" /></ItemGroup></Project>')],
    ["/app/Src/App.csproj", same('<Project><ItemGroup><PackageReference Include="A" /></ItemGroup></Project>')],
    ["/app/src/Native.cs", same('[DllImport("user32.dll")] static extern void Native();')],
  ]));
  expect(graph.owners.get("/app/src/Native.cs")).toBe("/app/Src/App.csproj");
  expect(graph.edges.map((edge) => `${edge.from} ${edge.to}`)).toEqual(["/app/Src/App.csproj native:user32.dll", "/app/Src/App.csproj nuget:a@1.2"]);
});

it("prefers the folder spelled like the path when two differ only in case", () => {
  const versions = (version: string) => same(`<Project><ItemGroup><PackageVersion Include="A" Version="${version}" /></ItemGroup></Project>`);
  const graph = dllGraph(new Map([
    ["/App/Directory.Packages.props", versions("1.0")], ["/app/Directory.Packages.props", versions("2.0")],
    ["/App/A.csproj", same("<Project />")], ["/app/B.csproj", same('<Project><ItemGroup><PackageReference Include="A" /></ItemGroup></Project>')],
    ["/app/Native.cs", same('[DllImport("user32.dll")] static extern void Native();')],
  ]));
  expect(graph.owners.get("/app/Native.cs")).toBe("/app/B.csproj");
  expect(graph.types.has("nuget:a@2.0")).toBe(true);
});
