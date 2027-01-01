import { figureField } from "./fields.js";
import { logoFigure, timeFigure } from "./figures.js";
import { createRenderer } from "./renderer.js";
import { LOGO } from "./styles.js";

const fields = new Map();
let renderer;

function buildField(name, pen) {
  if (name !== LOGO) return figureField(timeFigure(name, pen));
  const figure = logoFigure();
  const outline = new Path2D(figure.outline);
  const context = new OffscreenCanvas(1, 1).getContext("2d");

  return figureField(figure, (x, y) => context.isPointInPath(outline, x, y));
}

function fieldOf(name, pen) {
  if (!fields.has(name)) fields.set(name, buildField(name, pen));

  return fields.get(name);
}

/** Answers each frame with a bitmap, or with nothing when this computer cannot draw it. */
self.onmessage = ({ data }) => {
  const { style, font, pen, figures, next, frame } = data;

  try {
    renderer ??= createRenderer(style, font);

    const bitmap = renderer?.draw({ ...frame, fields: figures.map((name) => fieldOf(name, pen)) });

    self.postMessage({ bitmap }, bitmap ? [bitmap] : []);
  } catch (error) {
    console.warn("the clock falls back to text", error);
    self.postMessage({});

    return;
  }

  // Ready before the melt needs it, so the melt starts without a hitch.
  if (next !== undefined) fieldOf(next, pen);

  for (const name of fields.keys())
    if (name !== next && !figures.includes(name)) fields.delete(name);
};
