import { expect, it } from "vitest";
import { buildDiffLines } from "./diffModel";
import { csharpGraph, strongest } from "./csharpGraph";
import { typeStatus } from "./typeStatus";

it("distinguishes inheritance, implementations, changed uses and reverse references", () => {
  const same = "class Base {} interface IPay {} class Old {} class Next {} class Client { Pay p; }";
  const files = new Map([
    ["Types.cs", buildDiffLines(same, same)],
    ["Pay.cs", buildDiffLines("class Pay : Base, IPay { Old x; }", "class Pay : Base, IPay { Next x; Next y; }")],
  ]);
  const { edges } = csharpGraph(files);
  expect(edges.map(e => [e.from, e.relation, e.to, e.status])).toEqual([
    ["Pay", "has", "Next", "added"], ["Pay", "has", "Old", "removed"],
    ["Pay", "inherits", "Base", "same"], ["Pay", "implements", "IPay", "same"], ["Client", "has", "Pay", "same"],
  ]);
  expect(edges[0].index).toBe(1);
  expect(edges[1].index).toBe(0);
});

it("ignores comments, strings, duplicate type names and unrelated files", () => {
  const code = 'class A { /* B */ string s = "B"; C c; } // B\nrecord B(); class C {} class C {}';
  const graph = csharpGraph(new Map([["a.cs", buildDiffLines("", code)], ["x.ts", buildDiffLines("", "class T {}")]]));
  expect([...graph.types.keys()]).toEqual(["A", "B"]);
  expect(graph.edges).toEqual([]);
  expect(graph.omitted).toBe(1);
});

it("tracks multiline declarations and generic arguments separately from base types", () => {
  const code = "record Item();\ninterface IStore<T> {}\nclass\nStore : IStore<Item> {}";
  const graph = csharpGraph(new Map([["file.cs", buildDiffLines("", code)]]));
  expect(graph.edges.map(e => [e.to, e.relation, e.index])).toEqual([["IStore", "implements", 3], ["Item", "uses", 3]]);
});

it("leaves out .NET types but keeps repository types of the same name", () => {
  const code = "class Path {} class A { void Run() { Directory.Exists(x); var t = new StringBuilder(); Path.Join(); throw new PayException(); Gateway.Pay(); } }";
  const graph = csharpGraph(new Map([["a.cs", buildDiffLines("", code)]]));
  expect(graph.edges.map(e => e.to).sort()).toEqual(["Path", "unresolved:Gateway"]);
});

it("tells members from parameters, locals, attributes and computed properties", () => {
  const code = `class Field {} class Line {} class Prop {} class Arg {} class Local {} class Computed {} class Tag {} class Item {}
class Owner {
  [Tag] private readonly Field _field;
  private readonly List<Line> _lines = [];
  public required Prop Prop { get; init; }
  public Computed Now => Make();
  public Owner(Field field, Arg arg) { _field = field; Local local = Make(); }
}
record Bill(Item Item, int Count);`;
  const { edges } = csharpGraph(new Map([["a.cs", buildDiffLines(code, code)]]));
  const has = edges.filter(e => e.relation === "has").map(e => [e.from, e.to, e.member]);
  expect(has).toEqual(expect.arrayContaining([["Owner", "Field", "_field"], ["Owner", "Line", "_lines"], ["Owner", "Prop", "Prop"], ["Bill", "Item", "Item"]]));
  expect(has).toHaveLength(4);
  const drawn = strongest(edges).map(e => [e.to, e.relation]);
  expect(drawn).toEqual(expect.arrayContaining([["Field", "has"], ["Arg", "uses"], ["Local", "uses"], ["Computed", "uses"], ["Tag", "uses"]]));
  expect(drawn).toHaveLength(8);
});

it.each([
  ["public bool IsEmpty => Items is null; public object V => State switch { _ => 1 }; public object W => Current ?? Fallback;", []],
  ["public void Add<T>(T x) where T : Order, IEntity { }", []],
  ["private Billing.Invoice _last;", ["Invoice"]],
  ["public Money Total { get { return Sum(); } } public Money Half { get => Sum(); }", []],
  ["public Money Total { get; private set; } public Rate Rate { private get; set; }", ["Money", "Rate"]],
  ["public event EventHandler<Order> Paid;", []],
  ["[Required, Unique] public string Code { get; set; } [Unique] private Order _order;", ["Order"]],
  ["private readonly Dictionary<Sku, Money> _prices = new(); private Order[] _orders; private Rate? _rate;", ["Money", "Order", "Rate", "Sku"]],
  ["private Order _a = new Order(Fallback.Make());", ["Order"]],
  ["private readonly Dictionary<Sku,\n  Money> _prices\n  = new();", ["Money", "Sku"]],
])("finds the member types in %s", (body, expected) => {
  const types = ["Items", "State", "Current", "Fallback", "Order", "IEntity", "Invoice", "Money", "Rate", "Unique", "Sku"].map(t => `class ${t} {}`).join(" ");
  const code = `${types}\nclass Cart {\n${body}\n}`;
  const { edges } = csharpGraph(new Map([["a.cs", buildDiffLines(code, code)]]));
  expect(edges.filter(e => e.relation === "has").map(e => e.to).sort()).toEqual(expected);
});

it("finds the member types of a record", () => {
  const code = "class Sku {} class Price {} class Unique {} class Rate {} class Tax {} class Fee {}\nrecord Book([property: Unique] string Code, Dictionary<Sku, Price> Prices, Rate Rate = null, Dictionary<Tax, List<Fee>> Fees = null);";
  const { edges } = csharpGraph(new Map([["a.cs", buildDiffLines(code, code)]]));
  expect(edges.filter(e => e.relation === "has").map(e => e.to).sort()).toEqual(["Fee", "Price", "Rate", "Sku", "Tax"]);
});

it("joins the parts of a partial type, but not types that share a name", () => {
  const lines = (before: string, after = before) => buildDiffLines(before, after);
  const files = new Map([
    ["Form.cs", lines("namespace A; partial class Form { B b; }")],
    ["Form.Designer.cs", lines("namespace A; partial class Form { C c; }", "namespace A; partial class Form { D d; }")],
    ["Types.cs", lines("class B {} class C {} class D {}")],
    ["X.cs", lines("namespace X; partial class Same {}")], ["Y.cs", lines("namespace Y; partial class Same {}")],
  ]);
  const { types, edges } = csharpGraph(files);
  expect(edges.map(e => [e.from, e.to, e.status])).toEqual([["Form", "D", "added"], ["Form", "C", "removed"], ["Form", "B", "same"]]);
  expect(typeStatus(types.get("Form")!, files, edges)).toBe("changed");
  expect(types.has("Same")).toBe(false);
});

it("does not take a constraint for a type", () => {
  const code = "class Box<T, U> where T : class where U : Item { Item item; } class Item {}";
  const { types, edges } = csharpGraph(new Map([["a.cs", buildDiffLines(code, code)]]));
  expect([...types.keys()]).toEqual(["Box", "Item"]);
  expect(edges.some(e => e.from === "Box" && e.relation === "has")).toBe(true);
});
