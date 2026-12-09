import { describe, expect, it } from "vite-plus/test";
import { type Bitmap, composite, placeAt } from "./composite";

/** A bitmap filled with one BGRA pixel. */
const fill = (width: number, height: number, pixel: ReadonlyArray<number>): Bitmap => ({
  width,
  height,
  data: Uint8Array.from({ length: width * height * 4 }, (_, i) => pixel[i % 4]!),
});

const pixelAt = (bitmap: Bitmap, x: number, y: number) => {
  const at = (y * bitmap.width + x) * 4;

  return Array.from(bitmap.data.subarray(at, at + 4));
};

describe("composite", () => {
  const blue = [255, 0, 0, 255];

  it("paints an opaque layer over the base at its offset", () => {
    const out = composite(fill(4, 4, [0, 0, 0, 255]), [{ bitmap: fill(2, 2, blue), x: 1, y: 2 }]);

    expect(pixelAt(out, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(out, 1, 2)).toEqual(blue);
    expect(pixelAt(out, 2, 3)).toEqual(blue);
    expect(pixelAt(out, 3, 3)).toEqual([0, 0, 0, 255]);
  });

  it("lets the base show through a transparent layer", () => {
    const base = fill(2, 2, [10, 20, 30, 255]);

    expect(composite(base, [{ bitmap: fill(2, 2, [0, 0, 0, 0]), x: 0, y: 0 }]).data).toEqual(
      base.data,
    );
  });

  it("blends a half-transparent layer, premultiplied", () => {
    const out = composite(fill(1, 1, [0, 0, 200, 255]), [
      { bitmap: fill(1, 1, [100, 0, 0, 128]), x: 0, y: 0 },
    ]);

    expect(pixelAt(out, 0, 0)).toEqual([100, 0, 100, 255]);
  });

  it("clips a layer that hangs off the edge", () => {
    const out = composite(fill(2, 2, [0, 0, 0, 255]), [{ bitmap: fill(2, 2, blue), x: -1, y: 1 }]);

    expect(pixelAt(out, 0, 1)).toEqual(blue);
    expect(pixelAt(out, 1, 1)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(out, 0, 0)).toEqual([0, 0, 0, 255]);
  });

  it("leaves the base untouched", () => {
    const base = fill(1, 1, [0, 0, 0, 255]);

    composite(base, [{ bitmap: fill(1, 1, blue), x: 0, y: 0 }]);
    expect(pixelAt(base, 0, 0)).toEqual([0, 0, 0, 255]);
  });
});

describe("placeAt", () => {
  it("scales DIP bounds to device pixels", () => {
    expect(placeAt({ x: 10, y: 33.5 }, 2)).toEqual({ x: 20, y: 67 });
    expect(placeAt({ x: 10, y: 33 }, 1.5)).toEqual({ x: 15, y: 50 });
  });
});
