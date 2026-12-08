/** Raw pixels as Electron's `toBitmap` gives them: BGRA, premultiplied, row by row. */
export interface Bitmap {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** A child view's bitmap and where its top-left corner lands, in device pixels. */
export interface Layer {
  readonly bitmap: Bitmap;
  readonly x: number;
  readonly y: number;
}

interface Bounds {
  readonly x: number;
  readonly y: number;
}

/** A view's offset in device pixels, from its bounds in DIPs. */
export const placeAt = (bounds: Bounds, scale: number): Bounds => ({
  x: Math.round(bounds.x * scale),
  y: Math.round(bounds.y * scale),
});

/**
 * Paints each layer over `base`, in order, clipped to it. Premultiplied
 * alpha, so a pixel is the layer's colour plus what shows through it.
 */
export function composite(base: Bitmap, layers: ReadonlyArray<Layer>): Bitmap {
  const out = new Uint8Array(base.data);

  for (const { bitmap, x, y } of layers) {
    for (let row = Math.max(0, -y); row < bitmap.height && row + y < base.height; row++) {
      for (let col = Math.max(0, -x); col < bitmap.width && col + x < base.width; col++) {
        const from = (row * bitmap.width + col) * 4;
        const to = ((row + y) * base.width + col + x) * 4;
        const through = 255 - bitmap.data[from + 3]!;

        for (let channel = 0; channel < 4; channel++) {
          out[to + channel] =
            bitmap.data[from + channel]! + Math.round((out[to + channel]! * through) / 255);
        }
      }
    }
  }

  return { width: base.width, height: base.height, data: out };
}
