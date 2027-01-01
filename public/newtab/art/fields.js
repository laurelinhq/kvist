import { BOX } from "./figures.js";

/** Texels along each side of a field. */
export const SIZE = 256;

const BLOCK = 8;
const UNIT = BOX / SIZE;
const COARSE_PASSES = 80;
const FINE_PASSES = 24;
const RIM_BLUR_PASSES = 2;

/** Squared, because the nearest segment is the same and the root can wait. */
function squaredDistance(segments, at, x, y) {
  const ax = segments[at];
  const ay = segments[at + 1];
  const dx = segments[at + 2];
  const dy = segments[at + 3];
  const along = ((x - ax) * dx + (y - ay) * dy) * segments[at + 4];
  const t = along < 0 ? 0 : along > 1 ? 1 : along;
  const px = x - ax - t * dx;
  const py = y - ay - t * dy;

  return px * px + py * py;
}

const STRIDE = 5;

/** Each segment as its start, its direction and one over its squared length. */
const pack = (segments) =>
  Float64Array.from(
    segments.flatMap(([ax, ay, bx, by]) => {
      const dx = bx - ax;
      const dy = by - ay;

      return [ax, ay, dx, dy, 1 / (dx * dx + dy * dy)];
    }),
  );

/** Exact distance to the nearest segment, looking only at those that can win in each block. */
function distances(segments) {
  const packed = pack(segments);
  const found = new Float32Array(SIZE * SIZE);
  const fromCentre = new Float64Array(segments.length);
  const near = new Uint16Array(segments.length);
  const reach = BLOCK * UNIT * Math.SQRT2;

  for (let top = 0; top < SIZE; top += BLOCK) {
    for (let left = 0; left < SIZE; left += BLOCK) {
      const x = (left + BLOCK / 2) * UNIT;
      const y = (top + BLOCK / 2) * UNIT;
      let closest = Infinity;
      let count = 0;

      for (let i = 0; i < segments.length; i++) {
        fromCentre[i] = Math.sqrt(squaredDistance(packed, i * STRIDE, x, y));
        closest = Math.min(closest, fromCentre[i]);
      }

      for (let i = 0; i < segments.length; i++)
        if (fromCentre[i] <= closest + reach) near[count++] = i * STRIDE;

      for (let row = top; row < top + BLOCK; row++) {
        for (let column = left; column < left + BLOCK; column++) {
          let nearest = Infinity;

          for (let i = 0; i < count; i++) {
            const squared = squaredDistance(
              packed,
              near[i],
              (column + 0.5) * UNIT,
              (row + 0.5) * UNIT,
            );

            if (squared < nearest) nearest = squared;
          }

          found[row * SIZE + column] = Math.sqrt(nearest);
        }
      }
    }
  }

  return found;
}

/** Signs distances to an outline. The side can only change next to it, so only those ask. */
function signInside(distance, isInside) {
  for (let row = 0; row < SIZE; row++) {
    let inside = false;

    for (let column = 0; column < SIZE; column++) {
      const i = row * SIZE + column;

      if (distance[i] < 1.5 * UNIT) inside = isInside((column + 0.5) * UNIT, (row + 0.5) * UNIT);

      if (inside) distance[i] = -distance[i];
    }
  }
}

/** A three-texel box blur, one axis at a time. Shapes never touch the border. */
function blur(values) {
  for (const step of [1, SIZE]) {
    const copy = values.slice();

    for (let i = step; i < values.length - step; i++)
      values[i] = (copy[i - step] + copy[i] + copy[i + step]) / 3;
  }
}

/**
 * How far the shape would swell if it were a balloon: a Poisson solve with the
 * edge pinned to zero. Coarse grids go first, so the fine one needs few passes.
 */
function inflate(distance) {
  let height = new Float32Array(16 * 16);

  for (let size = 32; size <= SIZE; size *= 2) {
    const next = new Float32Array(size * size);
    const inside = new Uint8Array(size * size);
    const step = SIZE / size;
    const push = 1 / (size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;

        inside[i] = distance[(y * step + (step >> 1)) * SIZE + x * step + (step >> 1)] < 0 ? 1 : 0;

        if (inside[i]) next[i] = height[(y >> 1) * (size / 2) + (x >> 1)];
      }
    }

    for (let pass = 0; pass < (size === SIZE ? FINE_PASSES : COARSE_PASSES); pass++) {
      for (let y = 1; y < size - 1; y++) {
        for (let x = 1; x < size - 1; x++) {
          const i = y * size + x;

          if (!inside[i]) continue;
          const around = next[i - 1] + next[i + 1] + next[i - size] + next[i + size];

          next[i] += 1.7 * ((around + push) / 4 - next[i]);
        }
      }
    }

    height = next;
  }

  // Texels are either in or out, so the rim is a staircase that the light would show.
  for (let pass = 0; pass < RIM_BLUR_PASSES; pass++) blur(height);

  return height;
}

/**
 * Per texel: the distance to the edge in box widths, negative inside, and the
 * inflated height from 0 to 1. The distance is exact because outlines and
 * shadows sit away from the edge, where a rasterised one wobbles.
 */
export function figureField(figure, isInside) {
  const distance = distances(figure.segments);

  if (figure.outline === undefined)
    for (let i = 0; i < distance.length; i++) distance[i] -= figure.radius;
  else signInside(distance, isInside);

  const height = inflate(distance);
  const peak = height.reduce((a, b) => Math.max(a, b), 1e-9);
  const field = new Float32Array(SIZE * SIZE * 2);

  for (let i = 0; i < distance.length; i++) {
    field[i * 2] = distance[i] / BOX;
    field[i * 2 + 1] = height[i] / peak;
  }

  return field;
}
