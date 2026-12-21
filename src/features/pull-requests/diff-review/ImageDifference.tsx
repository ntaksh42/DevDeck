import { useEffect, useRef, useState } from "react";

/** Color steps that differ by less are compression noise. */
const TOLERANCE = 24;

/**
 * Compares two RGBA buffers of the same size. Returns the after image faded
 * to gray with every changed pixel in magenta, and how many there are.
 */
export function pixelDifference(before: Uint8ClampedArray, after: Uint8ClampedArray) {
  const pixels = new Uint8ClampedArray(after.length);
  let changed = 0;
  for (let i = 0; i < after.length; i += 4) {
    const differs = [0, 1, 2, 3].some((channel) => Math.abs(before[i + channel] - after[i + channel]) > TOLERANCE);
    if (differs) {
      changed += 1;
      pixels.set([230, 0, 150, 255], i);
    } else {
      const gray = (after[i] + after[i + 1] + after[i + 2]) / 3;
      const faded = 255 - (255 - gray) * 0.35;
      pixels.set([faded, faded, faded, after[i + 3]], i);
    }
  }
  return { pixels, changed };
}

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The image could not be read."));
    image.src = url;
  });
}

/** Images of any size are compared at full size up to this many pixels, then scaled down. */
const MAX_PIXELS = 8_000_000;

/** The after image with the pixels that changed marked, for changes too small to spot side by side. */
export function ImageDifference({ beforeUrl, afterUrl, path }: { beforeUrl: string; afterUrl: string; path: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [result, setResult] = useState<string>("Comparing…");

  useEffect(() => {
    let current = true;
    setResult("Comparing…");
    const canvas = canvasRef.current!;
    canvas.width = 0;
    Promise.all([load(beforeUrl), load(afterUrl)])
      .then(([before, after]) => {
        if (!current) return;
        const fullWidth = Math.max(before.naturalWidth, after.naturalWidth);
        const fullHeight = Math.max(before.naturalHeight, after.naturalHeight);
        if (!fullWidth || !fullHeight) throw new Error("The image has no size of its own to compare.");
        const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (fullWidth * fullHeight)));
        const width = Math.max(1, Math.round(fullWidth * scale));
        const height = Math.max(1, Math.round(fullHeight * scale));
        const read = (image: HTMLImageElement) => {
          const buffer = document.createElement("canvas");
          buffer.width = width;
          buffer.height = height;
          const context = buffer.getContext("2d", { willReadFrequently: true })!;
          context.drawImage(image, 0, 0, image.naturalWidth * scale, image.naturalHeight * scale);
          return context.getImageData(0, 0, width, height).data;
        };
        const { pixels, changed } = pixelDifference(read(before), read(after));
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d")!.putImageData(new ImageData(pixels, width, height), 0, 0);
        const share = (changed / (width * height)) * 100;
        const resized = before.naturalWidth !== after.naturalWidth || before.naturalHeight !== after.naturalHeight;
        setResult(
          `${changed === 0 ? "No visible difference" : `${share < 0.1 ? "Less than 0.1" : share.toFixed(1)}% of the pixels changed`}${
            resized ? ` · size ${before.naturalWidth}×${before.naturalHeight} → ${after.naturalWidth}×${after.naturalHeight}` : ""
          }`,
        );
      })
      .catch((error: unknown) => {
        if (current) setResult(error instanceof Error ? error.message : "The images could not be compared.");
      });
    return () => {
      current = false;
    };
  }, [beforeUrl, afterUrl]);

  return (
    <figure className="space-y-2">
      <figcaption role="status" className="text-xs text-muted-foreground">{result}</figcaption>
      <canvas ref={canvasRef} role="img" aria-label={`Changed pixels of ${path}`} className="max-h-[70vh] max-w-full rounded border border-border bg-background" />
    </figure>
  );
}
