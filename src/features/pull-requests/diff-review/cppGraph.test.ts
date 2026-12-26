import { expect, it } from "vitest";
import { csharpGraph, strongest } from "./csharpGraph";
import { buildDiffLines } from "./diffModel";
import { dllGraph } from "./dllGraph";
import { typeStatus } from "./typeStatus";

const same = (text: string) => buildDiffLines(text, text);
const graphOf = (files: Record<string, string>) => csharpGraph(new Map(Object.entries(files).map(([path, text]) => [path, same(text)])));
const links = (graph: ReturnType<typeof csharpGraph>) => strongest(graph.edges).map(e => [e.from, e.relation, e.to].join(" ")).sort();
const TYPES = ["Order", "Money", "Rate", "Sku", "Log"].map(name => `class ${name} {};`).join("\n");

it("joins a class with the members defined in its source file", () => {
  const header = "class Base {};\nclass Port { public: void Open(); };\nclass Log { public: static void Write(); };\nclass Reader final : public Base {\n  std::unique_ptr<Port> port_;\npublic:\n  Reader();\n  void Open();\n};";
  const source = (body: string) => `#include "Reader.h"\nReader::Reader() : port_{std::make_unique<Port>()}, n_{1} {}\n\nvoid Reader::Open() {\n  ${body}\n}`;
  const files = new Map([["/inc/Reader.h", same(header)], ["/src/Reader.cpp", buildDiffLines(source("port_->Open();"), source("Log::Write();"))]]);
  const { types, edges } = csharpGraph(files);
  const reader = types.get("Reader")!;
  expect(reader).toMatchObject({ path: "/inc/Reader.h", index: 3, end: 8 });
  expect(reader.parts!.map(part => [part.path, part.index])).toEqual([["/src/Reader.cpp", 1], ["/src/Reader.cpp", 3]]);
  expect(edges.filter(e => e.from === "Reader").map(e => [e.relation, e.to, e.status, e.member])).toEqual([
    ["calls", "Log", "added", undefined], ["inherits", "Base", "same", undefined], ["has", "Port", "same", "port_"], ["uses", "Port", "same", undefined],
  ].map(row => expect.arrayContaining(row.slice(0, 3))));
  expect(typeStatus(reader, new Map([["/src/Reader.cpp", files.get("/src/Reader.cpp")!]]), edges)).toBe("changed");
});

it("finds a call on a member that the header declares", () => {
  const graph = graphOf({ "a.h": "class Port {}; class Reader { Port* port_; void Open(); };", "a.cpp": "void Reader::Open() { port_->Open(); }" });
  expect(graph.edges.map(e => [e.relation, e.to, e.path])).toEqual(expect.arrayContaining([["has", "Port", "a.h"], ["calls", "Port", "a.cpp"]]));
});

it.each([
  ["Order order;", ["Order"]],
  ["public: Order* a = nullptr; private: const Money& b; mutable Rate c{1}; Sku d[4];", ["Money", "Order", "Rate", "Sku"]],
  ["std::map<Sku, std::vector<Money>> prices_;", ["Money", "Sku"]],
  ["Q_OBJECT\n UPROPERTY(EditAnywhere)\n Order* order_;", ["Order"]],
  ["static inline Order shared; unsigned bits : 3; Rate rate = Rate(Money());", ["Order", "Rate"]],
  ["Order get() const { Rate r; return Order(); } void set(const Money& m); Sku operator+(const Sku& s) const;", []],
  ["using Alias = Order; typedef Money Cash; friend class Rate; class Sku; void (*callback)(Order);", []],
  ["template <class Order> void f(); enum { A, B }; struct { Money m; } inner;", []],
])("finds the member types in %s", (body, expected) => {
  const { edges } = graphOf({ "a.h": `${TYPES}\nclass Cart {\n${body}\n};` });
  expect(edges.filter(e => e.from === "Cart" && e.relation === "has").map(e => e.to).sort()).toEqual(expected);
});

it.each([
  ["class EXPORT_API Name final : public Order {};", "class"],
  ["class __declspec(dllexport) Name {};", "class"],
  ["struct [[nodiscard]] alignas(16) Name\n{\n};", "struct"],
  ["template <class T, typename U = Order> class Name : public Order<T> {};", "class"],
  ["enum class Name : unsigned { A, B };", "enum"],
  ["typedef struct tagName { int a; } Name, *PName;", "struct"],
  ["typedef struct { int a; } Name;", "struct"],
  ["namespace a::b { extern \"C\" { union Name { int i; }; } }", "union"],
  ["public ref class Name sealed : Order {};", "ref class"],
  ["public interface class Name {};", "interface"],
  ["#ifdef X\nclass Name {\n#else\nclass Name : Order {\n#endif\n};", "class"],
])("reads the declaration %s", (code, kind) => {
  const { types, omitted } = graphOf({ "a.h": code });
  expect([...types.values()].filter(type => type.kind !== "unresolved").map(type => [type.name, type.kind])).toEqual([["Name", kind]]);
  expect(omitted).toBe(0);
});

it("does not take forward declarations, macros, comments, strings or dead code for types or uses", () => {
  const graph = graphOf({
    "a.h": `${TYPES}\nclass Order;\nstruct Money value;\n#define MAKE(x) \\\n  class x { Rate r; }\n#if 0\nclass Dead { Sku s; };\n#endif`,
    "b.h": "class User {\n  // Order\n  const char* a = \"Money\"; const char* b = R\"x(Rate } \" )x\"; int n = 1'000; char c = '}';\n  int f() { return thing.Sku + n; }\n};",
  });
  expect([...graph.types.keys()].sort()).toEqual(["Log", "Money", "Order", "Rate", "Sku", "User"]);
  expect(graph.edges).toEqual([]);
});

it("tells base types, their arguments and outside members apart", () => {
  const graph = graphOf({ "a.cpp": `${TYPES}
template <class T> class Store {};
class Cart : public Store<Order>, private ns::Money { struct Line; bool operator<(const Cart& c) const; };
struct Cart::Line { Rate rate; };
bool Cart::operator<(const Cart& c) const { return Sku::Of(c) < 1; }
std::vector<Rate> helper(Log& log) { Order o; }
namespace n { void Cart::Late() try { Log l; } catch (...) {} }` });
  expect(links(graph)).toEqual(["Cart calls Sku", "Cart inherits Money", "Cart inherits Store", "Cart uses Log", "Cart uses Order", "Line has Rate"]);
});

it("names missing types only when a declaration or an include announces them", () => {
  const graph = graphOf({ "a.h": '#include "net/Socket.h"\n#include <string>\nclass Later;\nclass Client : public Socket { Later* later_; std::string name_; HWND window_; };' });
  expect(links(graph)).toEqual(["Client has unresolved:Later", "Client inherits unresolved:Socket"]);
});

it("links C# and C++/CLI, but not C# and native code", () => {
  const graph = graphOf({
    "/Order.cs": "public interface IOrder {} public class Invoice {} class Shop { Bridge bridge; Native native; }",
    "/Bridge.h": "class Native {};\npublic ref class Bridge : IOrder { Native* native_; property Invoice^ Last; };",
    "/Other.cpp": "class Other { Invoice* invoice_; };",
  });
  expect(links(graph)).toEqual(["Bridge has Invoice", "Bridge has Native", "Bridge implements IOrder", "Shop has Bridge", "Shop has unresolved:Native"]);
});

it("leaves out a name that C# and C++ both declare", () => {
  const graph = graphOf({ "/a.cs": "class Same {}", "/a.h": "class Same {}; class User { Same s; };" });
  expect([...graph.types.keys()]).toEqual(["User"]);
  expect(graph.omitted).toBe(1);
});

it("reads .vcxproj references, libraries and listed files, and ties P/Invoke to the project that builds the DLL", () => {
  const project = (type: string, rest = "") => same(`\uFEFF<?xml version="1.0"?>\n<Project xmlns="http://schemas.microsoft.com/developer/msbuild/2003"><PropertyGroup><ConfigurationType>${type}</ConfigurationType></PropertyGroup>${rest}</Project>`);
  const graph = dllGraph(new Map([
    ["/build/App.vcxproj", project("Application", '<ItemGroup><ClCompile Include="..\\src\\main.cpp" /></ItemGroup><ItemGroup><ProjectReference Include="..\\core\\Core.vcxproj" /></ItemGroup>' +
      "<Link><AdditionalDependencies>ws2_32.lib;Media.lib;%(AdditionalDependencies)</AdditionalDependencies></Link>")],
    ["/core/Core.vcxproj", project("StaticLibrary")], ["/media/Media.vcxproj", project("DynamicLibrary")],
    ["/src/main.cpp", same('#pragma comment(lib, "User32.lib")')],
    ["/ui/Ui.csproj", same("<Project />")], ["/ui/Player.cs", same('[DllImport("Media")] static extern void Play();')],
  ]));
  expect(graph.invalid).toBe(0);
  expect(graph.owners.get("/src/main.cpp")).toBe("/build/App.vcxproj");
  expect(["/build/App.vcxproj", "/core/Core.vcxproj", "/media/Media.vcxproj"].map(id => graph.types.get(id)!.label)).toEqual(["App.exe", "Core.lib", "Media.dll"]);
  expect(graph.edges.map(e => `${e.from} ${e.relation} ${e.to}`).sort()).toEqual([
    "/build/App.vcxproj references /core/Core.vcxproj", "/build/App.vcxproj references /media/Media.vcxproj",
    "/build/App.vcxproj references native:user32.lib", "/build/App.vcxproj references native:ws2_32.lib", "/ui/Ui.csproj imports /media/Media.vcxproj",
  ]);
});
