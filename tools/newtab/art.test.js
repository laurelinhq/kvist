import { expect, test } from "vite-plus/test";
import { figureField, SIZE } from "../../public/newtab/art/fields.js";
import { BOX, flatten, logoFigure, timeFigure } from "../../public/newtab/art/figures.js";
import { createMelt } from "../../public/newtab/art/melt.js";
import { fragment } from "../../public/newtab/art/shader.js";
import { STYLE_NAMES } from "../../public/newtab/art/styles.js";

const UNIT = BOX / SIZE;
const CIRCLE = { segments: [[512, 512, 512.001, 512]], radius: 200 };

/** Runs `check` with each texel's centre and its distance in box units. */
function forEachTexel(field, check) {
  for (let row = 0; row < SIZE; row++)
    for (let column = 0; column < SIZE; column++)
      check(
        (column + 0.5) * UNIT,
        (row + 0.5) * UNIT,
        field[(row * SIZE + column) * 2] * BOX,
        field[(row * SIZE + column) * 2 + 1],
      );
}

test("distances stay exact far from the edge, where outlines and shadows are drawn", () => {
  let worst = 0;

  forEachTexel(figureField(CIRCLE), (x, y, distance) => {
    worst = Math.max(worst, Math.abs(distance - (Math.hypot(x - 512, y - 512) - 200)));
  });

  expect(worst).toBeLessThan(0.01);
});

test("the surface swells inside a figure and stays flat outside it", () => {
  let peak = 0;

  forEachTexel(figureField(CIRCLE), (_x, _y, distance, height) => {
    peak = Math.max(peak, height);

    if (distance > 3 * UNIT) expect(height).toBe(0);
  });

  expect(peak).toBeCloseTo(1, 5);
});

test("an outline is negative inside and positive outside", () => {
  const square = { segments: flatten("M 300 300 L 700 300 L 700 700 L 300 700 Z"), outline: "" };
  const isInside = (x, y) => x > 300 && x < 700 && y > 300 && y < 700;

  forEachTexel(figureField(square, isInside), (x, y, distance) => {
    expect(distance < 0).toBe(isInside(x, y));
  });
});

test("curves become pieces too short to show corners", () => {
  for (const [ax, ay, bx, by] of logoFigure().segments)
    expect(Math.hypot(bx - ax, by - ay)).toBeLessThan(12);
});

test.each([70, 95])("every digit fits its box with a pen of %i", (pen) => {
  for (const time of ["01:23", "45:67", "89:00"]) {
    const { segments, radius } = timeFigure(time, pen);
    const all = segments.flat();

    expect(radius).toBe(pen / 2);
    expect(Math.min(...all) - radius).toBeGreaterThan(100);
    expect(Math.max(...all) + radius).toBeLessThan(BOX - 100);
  }
});

test("each art style has a shader", () => {
  for (const name of STYLE_NAMES) expect(fragment(name)).toContain("void main()");
});

const moving = () => false;

test("a melt told to go back turns around where it is", () => {
  const melt = createMelt("09:41", moving);

  melt.start("logo", 1000);
  melt.step(300);
  const before = melt.amount();

  melt.start("09:41", 1000);
  expect(melt.figures()).toEqual(["logo", "09:41"]);
  expect(melt.amount()).toBeCloseTo(1 - before, 10);
  expect(melt.step(300)).toBe(false);
});

test("a melt to a third figure waits for the running one", () => {
  const melt = createMelt("logo", moving);

  melt.start("09:41", 1000);
  melt.step(500);
  melt.start("09:42", 1000);
  expect(melt.figures()).toEqual(["logo", "09:41"]);
  expect(melt.target()).toBe("09:42");

  expect(melt.step(500)).toBe(true);
  expect(melt.figures()).toEqual(["09:41", "09:42"]);
  expect(melt.amount()).toBe(0);
  expect(melt.step(1000)).toBe(false);
});

test("settling shows the last figure asked for, and a still melt never moves", () => {
  const melt = createMelt("logo", moving);

  melt.start("09:41", 1000);
  melt.step(500);
  melt.start("09:42", 1000);
  melt.settle();
  expect(melt.figures()).toEqual(["09:42", "09:42"]);
  expect(melt.amount()).toBe(1);

  const still = createMelt("logo", () => true);

  still.start("09:41", 1000);
  expect(still.figures()).toEqual(["09:41", "09:41"]);
  expect(still.amount()).toBe(1);
});
