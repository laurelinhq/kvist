/** Every shape lives in a square of this many units. */
export const BOX = 1024;

const LOGO =
  "M 770.66 224.11 C 741.27 226.94 714.19 229.50 687.22 235.55 C 657.35 242.25 627.63 253.24 603.53 272.13 C 576.89 293.02 557.14 323.58 540.53 353.25 C 524.50 381.91 511.41 409.75 489.17 435.79 C 477.33 449.65 462.90 463.01 446.46 469.44 C 439.65 472.11 432.49 473.59 426.14 471.50 C 419.27 469.23 413.35 462.77 410.53 455.60 C 405.36 442.48 410.58 426.95 416.73 413.54 C 423.31 399.22 430.95 387.32 435.70 373.10 C 440.07 360.04 441.99 345.01 439.25 331.05 C 436.15 315.33 427.15 300.96 415.05 290.85 C 393.14 272.54 361.11 268.22 333.02 275.39 C 300.81 283.62 273.78 306.96 256.03 334.74 C 240.16 359.55 231.70 387.90 230.41 418.16 C 229.81 432.12 230.74 446.48 232.83 460.10 C 234.97 474.05 238.34 487.21 240.71 501.07 C 242.98 514.29 244.35 528.14 243.99 541.88 C 243.60 556.02 241.38 570.06 238.39 583.32 C 235.19 597.53 231.13 610.85 227.34 624.90 C 223.74 638.27 220.39 652.30 219.16 666.49 C 216.64 695.72 223.12 725.66 239.18 749.50 C 257.12 776.14 287.03 795.16 319.34 797.87 C 349.76 800.42 382.30 788.51 399.35 763.29 C 407.68 750.97 412.31 735.46 412.38 720.80 C 412.44 706.83 408.37 693.63 403.09 680.09 C 397.65 666.12 390.93 651.79 395.18 638.43 C 397.58 630.90 403.45 623.68 410.94 620.96 C 417.07 618.74 424.28 619.52 430.80 621.67 C 447.76 627.26 460.05 642.07 470.55 656.43 C 480.40 669.89 488.67 682.94 497.30 696.55 C 515.56 725.33 535.43 756.58 563.73 776.38 C 587.53 793.04 617.29 801.59 646.51 799.25 C 678.21 796.71 709.26 781.34 727.35 755.73 C 744.08 732.04 749.71 699.58 740.16 672.02 C 734.78 656.48 724.56 642.50 712.10 631.89 C 700.03 621.62 685.84 614.52 671.17 608.80 C 644.19 598.30 615.55 592.49 587.84 585.60 C 573.84 582.12 560.07 578.36 546.21 572.70 C 530.81 566.42 515.30 557.79 508.17 543.23 C 505.02 536.79 503.50 529.19 504.84 522.16 C 506.38 514.12 511.64 506.83 517.66 500.88 C 528.99 489.67 542.98 483.21 557.95 478.96 C 571.35 475.15 585.55 473.11 600.08 472.86 C 613.61 472.62 627.43 473.92 640.88 473.62 C 671.46 472.93 700.11 463.94 724.36 447.06 C 751.93 427.87 773.83 398.51 786.18 367.68 C 796.57 341.73 800.20 314.75 803.06 285.17 C 804.40 271.29 805.57 256.84 802.07 243.55 C 799.99 235.64 796.26 228.15 789.91 225.20 C 784.64 222.76 777.59 223.44 770.66 224.11 Z";

/**
 * The digits as pen strokes in a unit square, so they look the same on every
 * platform and the clock-weight token can set how thick the pen is.
 */
const DIGITS = [
  "M .5 0 C .84 0 1 .2 1 .5 C 1 .8 .84 1 .5 1 C .16 1 0 .8 0 .5 C 0 .2 .16 0 .5 0",
  "M .2 .2 L .7 0 L .7 1",
  "M .03 .24 C .1 .08 .27 0 .5 0 C .8 0 .97 .12 .97 .29 C .97 .5 .62 .66 .02 1 L 1 1",
  "M .04 .14 C .14 .05 .3 0 .48 0 C .78 0 .95 .1 .95 .24 C .95 .39 .78 .47 .42 .47 C .82 .47 1 .58 1 .74 C 1 .9 .8 1 .5 1 C .28 1 .1 .95 0 .84",
  "M .4 0 L 0 .67 L 1 .67 M .74 .36 L .74 1",
  "M .92 0 L .17 0 L .08 .45 C .2 .38 .33 .35 .48 .35 C .8 .35 1 .47 1 .67 C 1 .88 .8 1 .48 1 C .28 1 .1 .95 0 .85",
  "M .9 .1 C .8 .03 .68 0 .55 0 C .17 0 0 .24 0 .58 C 0 .86 .17 1 .5 1 C .82 1 1 .88 1 .69 C 1 .5 .82 .39 .52 .39 C .24 .39 .04 .5 0 .64",
  "M 0 0 L 1 0 C .7 .3 .46 .64 .36 1",
  "M .5 .47 C .2 .47 .07 .37 .07 .235 C .07 .09 .22 0 .5 0 C .78 0 .93 .09 .93 .235 C .93 .37 .8 .47 .5 .47 C .17 .47 0 .59 0 .735 C 0 .9 .18 1 .5 1 C .82 1 1 .9 1 .735 C 1 .59 .83 .47 .5 .47",
  "M .1 .9 C .2 .97 .32 1 .45 1 C .83 1 1 .76 1 .42 C 1 .14 .83 0 .5 0 C .18 0 0 .12 0 .31 C 0 .5 .18 .61 .48 .61 C .76 .61 .96 .5 1 .36",
];

const DIGIT = { width: 256, height: 338, columnGap: 290, rowGap: 382 };

/** Short enough that a curve shows no corners at any window size. */
const CURVE_STEP = 8;

const gap = ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay);

/** Line segments, as [x0, y0, x1, y1], for a path of absolute M, L, C and Z commands. */
export function flatten(path, place = (x, y) => [x, y]) {
  const segments = [];
  let from = [0, 0];
  let start = from;

  const lineTo = (to) => {
    if (from[0] !== to[0] || from[1] !== to[1]) segments.push([...from, ...to]);
    from = to;
  };

  for (const [, command, rest] of path.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const numbers = rest.trim() === "" ? [] : rest.trim().split(/\s+/).map(Number);
    const points = [];

    for (let i = 0; i < numbers.length; i += 2) points.push(place(numbers[i], numbers[i + 1]));

    if (command === "M") {
      [from] = points;
      start = from;
    } else if (command === "L") {
      for (const point of points) lineTo(point);
    } else if (command === "Z") {
      lineTo(start);
    } else {
      const a = from;
      const [b, c, d] = points;
      const length = gap(a, b) + gap(b, c) + gap(c, d);
      const steps = Math.max(2, Math.ceil(length / CURVE_STEP));

      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const s = 1 - t;

        const at = (k) =>
          s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k];

        lineTo([at(0), at(1)]);
      }
    }
  }

  return segments;
}

/** A shape is an outline to fill, or strokes to draw with a pen of the given radius. */
export const logoFigure = () => ({ segments: flatten(LOGO), outline: LOGO });

/** Hours over minutes, for a time like "09:41". */
export function timeFigure(time, pen) {
  const radius = pen / 2;
  const digits = [...time].filter((c) => c >= "0" && c <= "9").slice(0, 4);

  const segments = digits.flatMap((digit, i) => {
    const x = BOX / 2 + ((i % 2) - 0.5) * DIGIT.columnGap - DIGIT.width / 2 + radius;
    const y = BOX / 2 + (Math.floor(i / 2) - 0.5) * DIGIT.rowGap - DIGIT.height / 2 + radius;

    return flatten(DIGITS[Number(digit)], (u, v) => [
      x + u * (DIGIT.width - pen),
      y + v * (DIGIT.height - pen),
    ]);
  });

  return { segments, radius };
}
