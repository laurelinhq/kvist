import { SIZE } from "./fields.js";
import { fragment, VERTEX } from "./shader.js";

/** From empty, through the dot of the halo, to the densest. */
const RAMP = " ·=+xX#%@";
const CELL = { width: 8, height: 15 };

function compile(gl, style) {
  const program = gl.createProgram();

  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment(style)],
  ]) {
    const shader = gl.createShader(type);

    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }

  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? "the clock shader did not link");

  return program;
}

function drawGlyphs(scale, font) {
  const width = Math.round(CELL.width * scale);
  const height = Math.round(CELL.height * scale);
  const canvas = new OffscreenCanvas(width * RAMP.length, height);
  const pen = canvas.getContext("2d");

  const setFont = (family) => {
    pen.font = `700 ${12.5 * scale}px ${family}`;
  };

  setFont(font);

  // A proportional font would spill out of its cells.
  if (pen.measureText("@").width !== pen.measureText("=").width) setFont("monospace");
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  RAMP.split("").forEach((glyph, i) => pen.fillText(glyph, (i + 0.5) * width, height * 0.53));

  return { canvas, width, height };
}

/**
 * Draws a frame off screen and hands it over as a bitmap. The page keeps the
 * last one, so a still clock needs no GPU context. Chromium allows only a few.
 */
export function createRenderer(style, font) {
  const surface = new OffscreenCanvas(1, 1);

  const gl = surface.getContext("webgl2", {
    alpha: false,
    antialias: false,
    failIfMajorPerformanceCaveat: true,
  });

  if (!gl) return undefined;

  const program = compile(gl, style);
  const textures = new Map();
  let glyphs;

  const uniform = (name) => gl.getUniformLocation(program, name);

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, "corner"), 2, gl.FLOAT, false, 0, 0);

  function bind(unit, texture, filter) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);

    if (filter === undefined) return;

    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, name, filter);

    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
  }

  function bindField(unit, field) {
    const known = textures.get(field);

    if (known) {
      bind(unit, known);

      return;
    }

    const texture = gl.createTexture();

    textures.set(field, texture);
    bind(unit, texture, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, SIZE, SIZE, 0, gl.RG, gl.FLOAT, field);
  }

  function forgetFieldsExcept(kept) {
    for (const [field, texture] of textures) {
      if (kept.includes(field)) continue;
      gl.deleteTexture(texture);
      textures.delete(field);
    }
  }

  function bindGlyphs(scale) {
    if (glyphs?.scale !== scale) {
      const { canvas, width, height } = drawGlyphs(scale, font);

      glyphs = { scale, width, height, texture: glyphs?.texture ?? gl.createTexture() };
      bind(2, glyphs.texture, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    } else bind(2, glyphs.texture);

    gl.uniform2f(uniform("cell"), glyphs.width, glyphs.height);
    gl.uniform1f(uniform("glyphCount"), RAMP.length);
  }

  return {
    draw({ width, height, scale, fields, palette, numbers, pairs }) {
      if (gl.isContextLost()) return undefined;

      surface.width = width;
      surface.height = height;
      gl.viewport(0, 0, width, height);
      forgetFieldsExcept(fields);
      bindField(0, fields[0]);
      bindField(1, fields[1]);
      bindGlyphs(scale);
      ["from", "to", "glyphs"].forEach((name, unit) => gl.uniform1i(uniform(name), unit));
      gl.uniform2f(uniform("resolution"), width, height);

      for (const [name, value] of Object.entries(numbers)) gl.uniform1f(uniform(name), value);

      for (const [name, value] of Object.entries(pairs)) gl.uniform2f(uniform(name), ...value);

      for (const [name, value] of Object.entries(palette)) gl.uniform3f(uniform(name), ...value);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      return surface.transferToImageBitmap();
    },
    dispose() {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
