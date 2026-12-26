import type { FileCommit, PrChangedFile, PrThread } from "@/lib/azdoCommands";

// One demo pull request with something for every tool of the file review:
// code moved between files, a rename in many places, a test, Markdown, a lock file, an old
// comment of mine, a suggestion and findings of the automatic review.

export const SHOWCASE_PR = 98;

const TITLE_LINES = Array.from({ length: 6 }, (_, i) => `  const label${i + 1} = formatTitle(items[${i}].title);`);

const FORMAT_BODY = [
  "export function formatAmount(value: number, currency: string) {",
  "  const rounded = Math.round(value * 100) / 100;",
  "  const sign = rounded < 0 ? \"-\" : \"\";",
  "  return `${sign}${currency}${Math.abs(rounded).toFixed(2)}`;",
  "}",
];

const cardReaderHeader = (port: string) => text(
  "#pragma once", "#include <memory>", "#include \"Device.h\"", "",
  "class CardReader final : public Device {", "public:", "  explicit CardReader(const ReaderConfig& config);",
  "  void Open() override;", "", "private:", `  std::unique_ptr<${port}> port_;`, "};",
);
const cardReader = (port: string) => text(
  "#include \"CardReader.h\"", "",
  `CardReader::CardReader(const ReaderConfig& config) : port_{std::make_unique<${port}>(config.path)} {}`, "",
  "void CardReader::Open() {", "  port_->Connect();", "  Log::Write(\"opened\");", "}",
);

type Versions = { base: string | null; first: string | null; latest: string | null };
const text = (...lines: string[]) => `${lines.join("\n")}\n`;

const checkout = (gateway: string) => text(
  "namespace Checkout;",
  "",
  "public class PaymentService : ServiceBase, IPaymentService",
  "{",
  `    private readonly ${gateway} gateway = new();`,
  "    public void Pay() => gateway.Charge();",
  "}",
);

const FILES: Record<string, Versions & { changeType: string }> = {
  "/mobile/checkout/cart.ts": {
    changeType: "edit",
    base: text("import { api } from \"./api\";", "", "export function retry(count: number) {", "  for (let i = 0; i <= 3; i++) {", "    api.send(count);", "  }", "}", "", ...FORMAT_BODY),
    first: text("import { api } from \"./api\";", "import { formatAmount } from \"./money\";", "", "export function retry(count: number) {", "  for (let i = 0; i <= 3; i++) {", "    api.send(count, i);", "  }", "}"),
    latest: text("import { api } from \"./api\";", "import { log } from \"./log\";", "import { formatAmount } from \"./money\";", "", "export function retry(count: number) {", "  log.info(\"retrying\");", "  for (let i = 0; i < 3; i++) {", "    api.send(count, i);", "  }", "}"),
  },
  "/mobile/checkout/money.ts": {
    changeType: "add",
    base: null,
    first: text(...FORMAT_BODY),
    latest: text("/** Money helpers shared by the cart and the receipt. */", ...FORMAT_BODY.map((line) => line.replace("Math.round(value * 100) / 100", "Math.round(value * 1000) / 1000"))),
  },
  "/mobile/checkout/receipt.ts": {
    changeType: "edit",
    base: text("export function receipt(items: Item[]) {", ...TITLE_LINES, "  return [label1, label2, label3, label4, label5, label6];", "}"),
    first: null,
    latest: text("export function receipt(items: Item[]) {", ...TITLE_LINES.map((line, i) => line.replace("formatTitle", "formatLabel").replace("items[4].title", i === 4 ? "items[4].title, true" : "items[4].title")), "  return [label1, label2, label3, label4, label5, label6];", "}"),
  },
  "/mobile/checkout/tests/cart.test.ts": {
    changeType: "edit",
    base: text("test(\"retries\", () => {", "  expect(calls).toBe(4);", "});"),
    first: null,
    latest: text("test(\"retries\", () => {", "  expect(calls).toBe(3);", "});"),
  },
  "/mobile/docs/README.md": {
    changeType: "edit",
    base: text("# Checkout", "", "Payments are retried **four** times.", "", "| Setting | Value |", "| --- | --- |", "| retries | 4 |"),
    first: null,
    latest: text("# Checkout", "", "Payments are retried **three** times.", "", "| Setting | Value |", "| --- | --- |", "| retries | 3 |").trimEnd(),
  },
  "/mobile/package-lock.json": {
    changeType: "edit",
    base: text("{", "  \"lockfileVersion\": 2", "}"),
    first: null,
    latest: text("{", "  \"lockfileVersion\": 3", "}"),
  },
  "/server/PaymentService.cs": {
    changeType: "edit", base: checkout("LegacyGateway"), first: null, latest: checkout("CardGateway"),
  },
  "/server/Checkout.cs": {
    changeType: "edit", first: null,
    base: text("namespace Checkout;", "public abstract class ServiceBase {}", "public interface IPaymentService { void Pay(); }",
      "public class LegacyGateway { public void Charge() {} }",
      "public class CartController { private readonly PaymentService payments = new(); }"),
    latest: text("namespace Checkout;", "public abstract class ServiceBase {}", "public interface IPaymentService { void Pay(); }",
      "public class CardGateway { public void Charge() {} }",
      "public class CartController { private readonly PaymentService payments = new(); }"),
  },
  "/terminal/CardReader.cpp": {
    changeType: "edit", base: cardReader("SerialPort"), first: null, latest: cardReader("UsbPort"),
  },
  "/terminal/CardReader.h": {
    changeType: "edit", base: cardReaderHeader("SerialPort"), first: null, latest: cardReaderHeader("UsbPort"),
  },
};

export function showcaseFiles(): PrChangedFile[] {
  return Object.entries(FILES).map(([path, { changeType }], at) => ({
    path,
    changeType,
    originalPath: null,
    contentId: `blob${path}`,
    changeTrackingId: at + 1,
  }));
}

/** Commits from before the latest push show the file as it was then. */
const FIRST_PUSH = "c3d4e5f60718293a4b5c6d7e8f90123456789012";
const OLD_COMMIT = "0ld0000000000000000000000000000000000000";

export const dependencySources: Record<string, string> = {
  "/server/Checkout.csproj": text("<Project>", "  <ItemGroup>",
    '    <ProjectReference Include="../shared/Contracts.csproj" />',
    '    <PackageReference Include="Example.Json" Version="2.1.0" />',
    '    <Reference Include="Vendor.Pay"><HintPath>lib/Vendor.Pay.dll</HintPath></Reference>',
    "  </ItemGroup>", "</Project>"),
  "/shared/Contracts.csproj": "<Project />",
  "/server/CheckoutPage.cs": "public class CheckoutPage { private CartController cart = new(); }",
  "/terminal/Terminal.vcxproj": text("<Project>", "  <PropertyGroup><ConfigurationType>DynamicLibrary</ConfigurationType></PropertyGroup>",
    "  <ItemDefinitionGroup><Link><AdditionalDependencies>setupapi.lib;%(AdditionalDependencies)</AdditionalDependencies></Link></ItemDefinitionGroup>", "</Project>"),
  "/terminal/Device.h": text("struct ReaderConfig { std::string path; };", "class Device {", "public:", "  virtual ~Device() = default;", "  virtual void Open() = 0;", "};"),
  "/terminal/Ports.h": text("class SerialPort { public: void Connect(); };", "class UsbPort { public: void Connect(); };", "class Log { public: static void Write(const char* text); };"),
  "/terminal/Checkout.cpp": text("#include \"CardReader.h\"", "class Checkout {", "  CardReader reader_;", "public:", "  void Start() { reader_.Open(); }", "};"),
  "/server/RetryJob.cs": "public class RetryJob { private PaymentService payments = new(); public void Run() => payments.Pay(); }",
};

export function showcaseContent(path: string, commitId: string | null | undefined): string | null | undefined {
  if (Object.prototype.hasOwnProperty.call(dependencySources, path)) return dependencySources[path];
  const file = FILES[path];
  if (!file) return undefined;
  if (applied.has(path) && commitId === "demo-target") return applied.get(path)!;
  if (commitId === "demo-base" || commitId === OLD_COMMIT) return file.base;
  if (commitId === FIRST_PUSH || commitId === "demo-previous") return file.first ?? file.base;
  return file.latest;
}

const comment = (id: number, content: string, isMine: boolean) => ({
  id,
  parentCommentId: 0,
  content,
  author: isMine ? "Demo User" : "Riley Reviewer",
  publishedDate: "2026-05-21T09:00:00Z",
  isSystem: false,
  isMine,
  likesCount: 0,
  isLikedByMe: false,
});

export function showcaseThreads(): PrThread[] {
  const on = (id: number, filePath: string, rightLine: number): PrThread => ({
    id, status: "active", isResolved: false, filePath, rightLine, rightLineEnd: null, leftLine: null, leftLineEnd: null, comments: [],
  });
  return [
    {
      ...on(881, "/mobile/checkout/cart.ts", 7),
      origin: { iterationId: 1, filePath: "/mobile/checkout/cart.ts", rightLine: 5, leftLine: null },
      comments: [comment(1, "This runs four times, not three. Is that intended?", true)],
    },
    {
      ...on(882, "/mobile/checkout/money.ts", 3),
      comments: [comment(1, "Two decimals are enough here.\n\n```suggestion\n  const rounded = Math.round(value * 100) / 100;\n```", false)],
    },
  ];
}

const applied = new Map<string, string>();

export function demoApplySuggestion(input: { filePath: string; startLine: number; endLine: number; expected: string; replacement: string | null }): string {
  const lines = (showcaseContent(input.filePath, "demo-target") ?? "").split("\n");
  if (lines.slice(input.startLine - 1, input.endLine).join("\n") !== input.expected) {
    throw new Error("The lines have changed since this suggestion was shown. Reload and try again.");
  }
  lines.splice(input.startLine - 1, input.endLine - input.startLine + 1, ...(input.replacement?.split("\n") ?? []));
  applied.set(input.filePath, lines.join("\n"));
  return "5a99e57ed0000000000000000000000000000000";
}

export function demoFileCommits(): FileCommit[] {
  const commit = (commitId: string, text: string, authorDate: string, pullRequestId: number | null, pullRequestTitle: string | null): FileCommit => ({
    commitId, comment: text, authorName: "Avery Author", authorDate, pullRequestId, pullRequestTitle,
    webUrl: "https://dev.azure.com/contoso/platform/_git/android-app/commit/" + commitId,
  });
  return [
    commit("demo-target", "Stop after three tries", "2026-05-22T10:00:00Z", SHOWCASE_PR, "Migrate token signing to RS256"),
    commit(OLD_COMMIT, "Add payment retry", "2026-03-02T10:00:00Z", 61, "Retry failed payments"),
  ];
}

/** Links an automatic review leaves on its findings (see resultComment.ts). */
export const SHOWCASE_FINDINGS = [
  '<a href="https://dev.azure.com/contoso/platform/_git/android-app/pullrequest/98?_a=files&path=/mobile/checkout/cart.ts&line=8" data-ado-comment="api.send can reject; nothing catches it here.">cart.ts:8</a>',
].join("\n");
