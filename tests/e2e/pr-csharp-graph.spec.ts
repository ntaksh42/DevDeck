import { test, expect, type Page } from "@playwright/test";

async function openPanel(page: Page, file?: string) {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { name: /Migrate token signing/ }).click();
  await page.keyboard.press("v");
  const review = page.getByRole("dialog", { name: /Review files of pull request 98/ });
  await expect(review).toBeFocused();
  if (file) await review.locator(`[data-diff-file="${file}"]`).click();
  await page.keyboard.press("Shift+u");
  const panel = review.getByRole("complementary", { name: "C# / C++ dependencies" });
  await expect(panel).toBeFocused();
  return {
    review, panel, picker: panel.getByRole("combobox", { name: "Center type" }),
    node: (name: string) => panel.locator(`[data-node="${name}"]`),
    current: review.locator('[data-diff-file][aria-current="true"]'),
  };
}

const PAYMENT = "/server/PaymentService.cs";

test("shows what the open file links to, layer by layer", async ({ page }) => {
  const { panel, node, picker } = await openPanel(page, PAYMENT);
  await expect(node("PaymentService")).toHaveAttribute("data-center", "true");
  for (const type of ["ServiceBase", "IPaymentService", "CartController", "RetryJob"]) await expect(node(type)).toBeVisible();
  await expect(node("CardGateway")).toHaveAttribute("data-status", "added");
  await expect(node("LegacyGateway")).toHaveAttribute("data-status", "removed");
  await expect(node("CheckoutPage")).toHaveCount(0);
  const y = async (name: string) => (await node(name).boundingBox())!.y;
  expect(await y("CartController")).toBeLessThan(await y("PaymentService"));
  expect(await y("PaymentService")).toBeLessThan(await y("CardGateway"));

  await node("PaymentService").press("ArrowUp");
  await expect(panel.locator("[data-node]:focus")).toHaveCount(1);
  await expect(node("PaymentService")).toHaveAttribute("aria-pressed", "false");

  await node("CartController").click();
  await expect(panel.locator('[data-more="CheckoutPage"]')).toBeVisible();
  await node("CartController").press("Enter");
  await expect(picker).toHaveValue("CartController");
  await expect(node("CartController")).toBeFocused();
  await expect(node("CheckoutPage")).toBeVisible();
  await expect(node("CardGateway")).toHaveCount(0);
  await panel.getByRole("button", { name: "Back to previous type" }).press("Space");
  await expect(picker).toHaveValue("PaymentService");
});

test("tells members from types that are only used", async ({ page }) => {
  const { panel, node } = await openPanel(page, PAYMENT);
  await node("CartController").click();
  await expect(panel.getByRole("button", { name: /CartController has PaymentService as \w+/ })).toBeVisible();
  await expect(panel.locator('path[marker-start*="holds"]')).not.toHaveCount(0);
});

test("opens references and declarations, in the diff or outside it", async ({ page }) => {
  const { review, panel, node, current } = await openPanel(page, PAYMENT);
  await node("RetryJob").click();
  await panel.getByRole("button", { name: "RetryJob calls PaymentService · open reference" }).press("Enter");
  await expect(panel.getByRole("region", { name: "Outside diff" })).toContainText("payments.Pay()");
  await page.keyboard.press("Escape");
  await node("CardGateway").press("Shift+Enter");
  await expect(review).toBeFocused();
  await expect(current).toHaveAttribute("data-diff-file", /Checkout.cs/);
  await node("PaymentService").dblclick();
  await node("PaymentService").press("Enter");
  await expect(current).toHaveAttribute("data-diff-file", /PaymentService.cs/);
  await node("LegacyGateway").click();
  await panel.getByRole("button", { name: /calls LegacyGateway.*open reference/ }).click();
  await expect(panel).toBeVisible();
  await expect(review).toBeFocused();
});

test("leaves the keyboard in the diff once a type has been centered", async ({ page }) => {
  const { review, panel, node, picker } = await openPanel(page, PAYMENT);
  await node("CardGateway").press("Enter");
  await expect(node("CardGateway")).toBeFocused();
  await panel.getByRole("button", { name: "DLLs" }).click();
  await expect(panel.getByRole("button", { name: "DLLs" })).toBeFocused();
  await panel.getByRole("button", { name: "Classes" }).click();
  await node("PaymentService").press("Enter");
  await expect(picker).toHaveValue("PaymentService");
  await node("CardGateway").press("Shift+Enter");
  await expect(picker).toHaveValue("CardGateway");
  await expect(review).toBeFocused();
});

test("brings up the file of a type that is centered", async ({ page }) => {
  const { panel, node, picker, current } = await openPanel(page, PAYMENT);
  await node("CardGateway").dblclick();
  await expect(current).toHaveAttribute("data-diff-file", /Checkout.cs/);
  await expect(picker).toHaveValue("CardGateway");
  await expect(node("CardGateway")).toBeFocused();
  await node("PaymentService").press("Enter");
  await expect(current).toHaveAttribute("data-diff-file", /PaymentService.cs/);
  await expect(node("PaymentService")).toBeFocused();
  await node("RetryJob").dblclick();
  await expect(picker).toHaveValue("RetryJob");
  await expect(panel.getByRole("region", { name: "Outside diff" })).toContainText("class RetryJob");
  await expect(current).toHaveAttribute("data-diff-file", /PaymentService.cs/);
  const back = panel.getByRole("button", { name: "Back to previous type" });
  await back.click();
  await expect(picker).toHaveValue("PaymentService");
  await expect(panel.getByRole("region", { name: "Outside diff" })).toHaveCount(0);
  await back.click();
  await expect(picker).toHaveValue("CardGateway");
  await expect(current).toHaveAttribute("data-diff-file", /Checkout.cs/);
});

test("follows the open file", async ({ page }) => {
  const { review, panel, picker, node } = await openPanel(page);
  await expect(panel.getByText("Select a C# or C++ file to see its dependencies.")).toBeVisible();
  await page.keyboard.press("Control+p");
  await page.getByRole("combobox", { name: "File name" }).fill("PaymentService.cs");
  await page.keyboard.press("Enter");
  await expect(picker).toHaveValue("PaymentService");
  await node("CartController").press("Enter");
  await expect(picker).toHaveValue("CartController");
  await review.locator('[data-diff-file="/server/PaymentService.cs"]').click();
  await expect(panel.getByText("Following · PaymentService.cs")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Back to previous type" })).toBeDisabled();
  await review.locator('[data-diff-file="/mobile/checkout/cart.ts"]').click();
  await expect(panel.getByText("Select a C# or C++ file to see its dependencies.")).toBeVisible();
  await expect(panel.locator("[data-node]")).toHaveCount(0);
});

test("moves types and zooms, then puts everything back", async ({ page }) => {
  const { panel, node } = await openPanel(page, PAYMENT);
  await expect(panel.getByText(/\b[1-9]\d* unchanged files loaded/)).toBeVisible();
  await panel.getByRole("button", { name: "Everything", exact: true }).click();
  const card = node("CardGateway");
  // Selecting a type also changes the footer and can resize the diagram.
  // Follow the type's position in the diagram, independent of that scaling.
  const x = () => card.evaluate((el) => Number.parseFloat(el.style.left));
  await card.hover();
  const before = await x();
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 30, { steps: 4 });
  await page.mouse.up();
  await expect.poll(x).toBeGreaterThan(before + 30);
  await panel.getByTitle("Show everything").click();
  await expect.poll(x).toBeCloseTo(before, 0);
  await card.press("Shift+ArrowRight");
  await expect.poll(x).toBeCloseTo(before + 10, 0);
  const width = (await card.boundingBox())!.width;
  await panel.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(width);
});

test("shows everything with changed links only, and DLL references", async ({ page }) => {
  const { panel, node } = await openPanel(page, PAYMENT);
  await panel.getByRole("button", { name: "Everything" , exact: true }).click();
  await expect(node("CheckoutPage")).toBeVisible();
  await expect(panel.locator('[data-edge="added"]').first()).toBeAttached();
  await expect(panel.locator('[data-edge="same"]')).toHaveCount(0);
  await node("PaymentService").click();
  await expect(panel.locator('[data-edge="same"]')).not.toHaveCount(0);
  await node("PaymentService").press("ArrowDown");
  await expect(node("PaymentService")).toHaveAttribute("aria-pressed", "false");
  await panel.getByRole("button", { name: "Nearby", exact: true }).first().click();
  await panel.getByRole("button", { name: "DLLs" }).click();
  for (const name of ["Projects", "NuGet", "Assemblies"]) await expect(panel.locator(`[data-group="${name}"]`)).toBeVisible();
});

test("resizes by drag and keyboard, and fills the window", async ({ page }) => {
  const { panel } = await openPanel(page);
  const handle = panel.getByRole("separator", { name: "Resize dependencies panel" });
  const width = async () => (await panel.boundingBox())!.width;
  const start = await width();
  await handle.press("ArrowLeft");
  await expect.poll(width).toBeCloseTo(start + 16, 0);
  await handle.press("Escape");
  await expect.poll(width).toBeCloseTo(start, 0);
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x - 40, box.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect.poll(width).toBeGreaterThan(start + 30);
  await panel.getByRole("button", { name: "Fill the window" }).click();
  await expect.poll(width).toBeGreaterThan(1000);
  await page.keyboard.press("Escape");
  await expect.poll(width).toBeLessThan(800);
});

test("draws a C++ class with the members of its source file, and its project", async ({ page }) => {
  const { review, panel, node, picker, current } = await openPanel(page, "/terminal/CardReader.cpp");
  await expect(picker).toHaveValue("CardReader");
  for (const type of ["Device", "ReaderConfig", "Log", "Checkout"]) await expect(node(type)).toBeVisible();
  await expect(node("CardReader")).toHaveAttribute("data-status", "changed");
  await node("UsbPort").click();
  await expect(panel.getByRole("button", { name: /CardReader has UsbPort as port_/ })).toBeVisible();
  await panel.getByRole("button", { name: /CardReader calls UsbPort/ }).press("Enter");
  await expect(current).toHaveAttribute("data-diff-file", "/terminal/CardReader.cpp");
  await expect(review).toBeFocused();
  await panel.getByRole("button", { name: "DLLs" }).click();
  await expect(node("/terminal/Terminal.vcxproj")).toHaveAttribute("data-center", "true");
  await expect(panel.locator('[data-group="Native libraries"]')).toBeVisible();
});
