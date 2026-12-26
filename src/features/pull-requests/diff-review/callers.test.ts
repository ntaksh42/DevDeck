import { expect, it } from "vitest";
import { callerLines, definitionLines, identifierAt, identifiers, likelyFirst, symbols, unchangedPaths } from "./callers";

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

it.each([
  ["GetAsync", "public async Task<IActionResult> GetAsync(int id)"],
  ["LoadAsync", "    public Task<Dictionary<string, List<int>>> LoadAsync("],
  ["Name", "    public string Name { get; set; }"],
  ["Name", "    public string Name => _name;"],
  ["Name", "    public string Name"],
  ["_logger", "    private readonly ILogger<Foo> _logger;"],
  ["_count", "    private int _count = 0;"],
  ["Sum", "    public int Sum(int a, int b) => a + b;"],
  ["SaveAsync", "    Task SaveAsync(string id);"],
  ["Close", "    void Close();"],
  ["OrderService", "    public OrderService(IRepo repo) : base(repo)"],
  ["Point", "public record struct Point(int X, int Y);"],
  ["MaxSize", "    public const int MaxSize = 5;"],
  ["Parse", "    static int[] Parse(string s) { return x; }"],
  ["Get", "    public static T Get<T>(string s) where T : class"],
  ["Index", "    [HttpGet] public IActionResult Index()"],
  ["Changed", "    public event EventHandler Changed;"],
  ["bar", "void Foo::bar(int x) {"],
  ["FOO", "#define FOO 1"],
  ["run", "  run(): void {"],
  ["handle", "  handle = () => {"],
  ["handle", "  private handle = async (x: number) => {"],
  ["name", "  readonly name?: string;"],
  ["name", "  name: string;"],
  ["App", "export default function App() {"],
  ["setOpen", "const [open, setOpen] = useState(false);"],
  ["caller_files", "    pub(crate) async fn caller_files(&self) {"],
  ["name", "    pub name: String,"],
  ["Run", "func (s *Server) Run(ctx context.Context) error {"],
])("finds the definition of %s in: %s", (name, line) => {
  expect(definitionLines(line, name)).toMatchObject([{ line: 1, offset: line.indexOf(name) }]);
});

it.each([
  "  foo(1);", "  await foo(", "  return foo(1);", "  return foo;", "  x = foo(1);", "  else foo(1);", "  throw foo;", "  expect(foo(1));",
  "  a.foo = 1;", "  if (foo == 1) {", "  foo: 1,", "  foo,", "  foo = 1;", "import foo from 'x';", "import { foo } from 'x';", "using foo;",
  "class A extends foo {", "  onClick={() => foo()}", "  const { foo: bar } = x;", "  const x = foo;", "  void foo();", "// int foo;",
  "  foo: run.foo,", "  to: foo(1),", "  const x: foo<string> = {};", "  foo(() => {", "  foo(function () {", "  type foo,", "  type foo as bar,", "  foo = list.filter((item) => item.id);", "import { a, type foo } from 'x';",
])("does not take a use for a definition: %s", (line) => {
  expect(definitionLines(line, "foo", "/a.ts")).toEqual([]);
});

it("finds members inside an enum only, and module variables in Python only", () => {
  const code = "enum State\n{\n  Active = 1,\n  Closed\n}\nlist = [\n  Closed,\n]\nf({\n  Active,\n})";
  expect(definitionLines(code, "Active").map((hit) => hit.line)).toEqual([3]);
  expect(definitionLines(code, "Closed").map((hit) => hit.line)).toEqual([4]);
  expect(definitionLines("limit = 5", "limit", "/a.py")).toHaveLength(1);
  expect(definitionLines("limit = 5", "limit", "/a.ts")).toEqual([]);
  expect(definitionLines("Closed", "Closed")).toEqual([]);
});

it("stays fast on a long line", () => {
  const started = performance.now();
  definitionLines("a ".repeat(20_000) + "foo\n" + "a.".repeat(20_000) + "foo\n" + "public ".repeat(5_000) + "foo", "foo");
  expect(performance.now() - started).toBeLessThan(2_000);
});

it("reads the name at a click, without keywords and modifiers", () => {
  const line = "return total + Name;";
  expect([8, 10, 12, 13, 19, 2].map((at) => identifierAt(line, at))).toEqual(["total", "total", "total", null, "Name", null]);
  expect(identifiers("private readonly IOrderService _service;")).toEqual(["IOrderService", "_service"]);
});

it("reads the open file and files named after the symbol first", () => {
  expect(likelyFirst(["/a.ts", "/src/OrderService.cs", "/z.ts"], "OrderService", "/z.ts")).toEqual(["/z.ts", "/src/OrderService.cs", "/a.ts"]);
});
