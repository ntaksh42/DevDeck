import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { PrDiffImageView, isImageFilePath } from "./PrDiffImageView";
import { ImageDifference } from "./ImageDifference";

const images = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", async original => ({
  ...await original<typeof import("@/lib/azdoCommands")>(), getPullRequestFileImages: images,
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  images.mockReset();
});

const file = { path: "/logo.PNG", changeType: "rename", originalPath: "/old.png" };
function show() {
  const changes = { files: [file], baseCommitId: "base", targetCommitId: "head", iterationId: 1, compareTo: null };
  return render(<QueryClientProvider client={new QueryClient()}>
    <PrDiffImageView pr={demoReviewPullRequests()[0]} file={file} changes={changes} fileUrl={null} />
  </QueryClientProvider>);
}

function canvas(width = 1, height = 1, changed = false) {
  const pending: HTMLImageElement[] = [];
  vi.stubGlobal("Image", class {
    naturalWidth = width;
    naturalHeight = height;
    constructor() { pending.push(this as unknown as HTMLImageElement); }
  });
  vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray) {} });
  const data = new Uint8ClampedArray(width * height * 4);
  const after = data.slice();
  if (changed) after[0] = 255;
  const context = {
    drawImage: vi.fn(), putImageData: vi.fn(),
    getImageData: vi.fn().mockReturnValueOnce({ data }).mockReturnValue({ data: after }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const finish = async (fail = false) => act(async () => {
    for (const image of pending.splice(0)) {
      if (fail) image.onerror?.(new Event("error"));
      else image.onload?.(new Event("load"));
    }
  });
  return { pending, context, finish };
}

it("recognizes extensions case insensitively but not bare file names", () => {
  expect(isImageFilePath(file.path)).toBe(true);
  expect(isImageFilePath("png")).toBe(false);
  expect(isImageFilePath("/logo.png.txt")).toBe(false);
});

it("compares renamed images side by side, overlaid and by pixel", async () => {
  const { finish, context } = canvas(2, 1, true);
  images.mockResolvedValue({ baseDataUrl: "before", targetDataUrl: "after" });
  show();
  fireEvent.click(await screen.findByText("Overlay"));
  expect(images).toHaveBeenCalledWith(expect.objectContaining({ filePath: file.path, originalPath: file.originalPath }));
  fireEvent.change(screen.getByRole("slider"), { target: { value: "75" } });
  expect(screen.getByAltText("After: /logo.PNG").style.opacity).toBe("0.75");
  fireEvent.click(screen.getByText("Differences"));
  await finish();
  expect(screen.getByText("50.0% of the pixels changed")).toBeTruthy();
  expect(context.putImageData.mock.calls[0][0].data.slice(0, 4)).toEqual(new Uint8ClampedArray([230, 0, 150, 255]));
  fireEvent.click(screen.getByText("Side by side"));
  expect(screen.getAllByRole("img")).toHaveLength(2);
});

it.each(["baseDataUrl", "targetDataUrl"])("shows just %s when the other side is missing", async key => {
  images.mockResolvedValue({ [key]: "data" });
  show();
  expect(await screen.findByRole("img")).toBeTruthy();
  expect(screen.queryByRole("group")).toBeNull();
});

it.each([
  [{ targetUnavailableReason: "tooLarge" }, /too large/],
  [{ baseUnavailableReason: "missing" }, /not in this version/],
  [{}, /binary file/],
] as const)("explains missing image data", async (data, message) => {
  images.mockResolvedValue(data);
  show();
  expect(await screen.findByText(message)).toBeTruthy();
});

it("surfaces fetch failures", async () => {
  images.mockRejectedValue(new Error("offline"));
  show();
  expect(await screen.findByText("offline")).toBeTruthy();
});

const comparison = (path = "first") => <ImageDifference path={path} beforeUrl={path} afterUrl="after" />;

it("does not keep the previous comparison while the next file loads or fails", async () => {
  const { finish } = canvas();
  const { rerender } = render(comparison());
  await finish();
  expect(screen.getByText("No visible difference")).toBeTruthy();
  expect((screen.getByRole("img") as HTMLCanvasElement).width).toBe(1);
  rerender(comparison("second"));
  expect((screen.getByRole("img") as HTMLCanvasElement).width).toBe(0);
  expect(screen.getByRole("status").textContent).toBe("Comparing…");
  await finish(true);
  expect(screen.getByText("The image could not be read.")).toBeTruthy();
});

it("reports a tiny change and both dimensions", async () => {
  const { pending, finish } = canvas(2000, 1, true);
  render(comparison());
  Object.defineProperty(pending[0], "naturalHeight", { value: 2 });
  await finish();
  expect(screen.getByText("Less than 0.1% of the pixels changed · size 2000×2 → 2000×1")).toBeTruthy();
});

it.each([[0, 1], [1, 0]])("rejects empty dimensions", async (width, height) => {
  const { finish } = canvas(width, height);
  render(comparison());
  await finish();
  expect(screen.getByText(/no size/)).toBeTruthy();
});

it("handles unexpected canvas failures", async () => {
  const { finish, context } = canvas();
  context.drawImage.mockImplementation(() => { throw "unavailable"; });
  render(comparison());
  await finish();
  expect(screen.getByText("The images could not be compared.")).toBeTruthy();
});

it("renders pre-computed dataUrls without calling getPullRequestFileImages", () => {
  const changes = { files: [file], baseCommitId: "base", targetCommitId: "head", iterationId: 1, compareTo: null };
  const svgFile = { path: "/icon.svg", changeType: "add", originalPath: null };
  render(<QueryClientProvider client={new QueryClient()}>
    <PrDiffImageView pr={demoReviewPullRequests()[0]} file={svgFile} changes={changes} fileUrl={null} dataUrls={{ baseDataUrl: null, targetDataUrl: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E" }} />
  </QueryClientProvider>);
  expect(images).not.toHaveBeenCalled();
  expect(screen.getByAltText("After: /icon.svg")).toBeTruthy();
  expect(screen.queryByRole("group")).toBeNull();
});

it.each([true, false])("ignores late image completion after closing", async failed => {
  const { finish, context } = canvas();
  render(comparison()).unmount();
  await finish(failed);
  expect(context.drawImage).not.toHaveBeenCalled();
});
