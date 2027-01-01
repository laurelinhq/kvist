/**
 * One moving shape, three ways to print it. `main` for each style draws the
 * same field, so the melt, the tilt and the entrance are shared.
 */
const SHARED = `#version 300 es
precision highp float;

uniform sampler2D from, to, glyphs;
uniform vec2 resolution, centre, tilt, cell;
uniform float size, entrance, melt, attention, light, time, glyphCount;
uniform vec3 paper, ink, ink1, ink2, ink3, ink4;
uniform float glow;
out vec4 colour;

const float TEXELS = 256.;

vec2 stir(vec2 q) {
  return q + .09 * vec2(sin(q.y * 4. + time * .9), cos(q.x * 4.4 - time * .7))
    + .05 * vec2(sin(q.y * 9. - time * 1.3), sin(q.x * 8. + time));
}

vec3 blend(vec2 at) {
  vec2 spots[7] = vec2[7](vec2(.24, .24), vec2(.5, .16), vec2(.76, .26), vec2(.5, .52),
    vec2(.82, .52), vec2(.26, .78), vec2(.72, .82));
  vec3 inks[7] = vec3[7](ink1, mix(ink1, ink4, .55), ink2, mix(ink1, ink2, .55), ink1,
    mix(ink1, ink3, .35), ink3);
  vec2 q = stir(at);
  vec3 sum = vec3(0.);
  float weight = 0.;
  for (int i = 0; i < 7; i++) {
    vec2 d = q - spots[i];
    float w = exp(-dot(d, d) * 17.);
    sum += inks[i] * inks[i] * w;
    weight += w;
  }
  return sqrt(sum / max(weight, 1e-30));
}

/* A bicubic lookup. A linear one shows the edge of every texel on a dense screen. */
vec2 smoothly(sampler2D field, vec2 uv) {
  vec2 x = uv * TEXELS - .5, f = fract(x);
  x -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1. - 3. * f + 3. * f2 - f3) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6.;
  vec2 w2 = 1. - w0 - w1 - w3, a = w0 + w1, b = w2 + w3;
  vec2 low = (x - .5 + w1 / a) / TEXELS, high = (x + 1.5 + w3 / b) / TEXELS;
  return a.y * (a.x * texture(field, low).rg + b.x * texture(field, vec2(high.x, low.y)).rg)
    + b.y * (a.x * texture(field, vec2(low.x, high.y)).rg + b.x * texture(field, high).rg);
}

/* x: distance to the edge, negative inside. y: how far the surface swells. */
vec2 shape(vec2 uv) {
  vec2 q = clamp(uv, .008, .992);
  vec2 f = mix(smoothly(from, q), smoothly(to, q), melt);
  float spread = pow(1. - entrance, 2.2) * 2.2 + .022 * sin(3.14159 * melt);
  float swollen = smoothstep(0., .05, spread);
  f.x += length(uv - q) - spread;
  float dome = clamp(-f.x * 3.2, 0., 1.) * swollen;
  float seam = max(.22 - abs(f.y - dome), 0.) / .22;
  f.y = max(f.y, dome) + seam * seam * .055 * swollen;
  return f;
}

vec3 surface(vec2 uv, float height) {
  float e = 1.5 / TEXELS;
  vec2 slope = vec2(shape(uv + vec2(e, 0)).y - shape(uv - vec2(e, 0)).y,
    shape(uv + vec2(0, e)).y - shape(uv - vec2(0, e)).y) / (4. * e * sqrt(max(height, .004)));
  return normalize(vec3(-slope * .2, 1.));
}

vec2 toShape(vec2 pixel) {
  vec2 uv = (pixel - centre) / size;
  return uv + clamp(dot(uv, tilt), -.3, .3) * uv * .22 + .5;
}

float halo(vec2 uv) {
  float away = shape(uv - vec2(-tilt.x * .05, .05 - tilt.y * .03)).x;
  return exp(-6.5 * (away + sqrt(away * away + .002)));
}
`;

const STYLES = {
  glass: `
vec3 glass(vec2 uv, vec2 f) {
  float h = sqrt(max(f.y, .004));
  vec3 n = surface(uv, f.y);
  vec2 bend = n.xy * (.3 - .1 * h);
  vec3 c = vec3(blend(uv - bend * .9).r, blend(uv - bend).g, blend(uv - bend * 1.12).b);
  c = mix(c, vec3(1.), light * .16);
  c = mix(c * c * 1.05, c, .45 + .55 * h);
  vec3 lamp = normalize(vec3((.5 + tilt * .9 - uv) * 1.6 + vec2(-.35, -.55), .75));
  float facing = max(dot(n, normalize(lamp + vec3(0, 0, 1))), 0.);
  vec3 r = reflect(vec3(0, 0, -1), n);
  float window = -r.y + r.x * .25 + tilt.x * .3;
  c += (pow(facing, 140.) + pow(facing, 18.) * .18) * smoothstep(.3, .9, entrance);
  c += smoothstep(.48, .66, window) * smoothstep(1., .8, window) * .32;
  c += smoothstep(.35, .95, r.y) * .32 * blend(uv + bend * 1.6);
  c += pow(max(1. - n.z, 0.), 2.4) * .2;
  return c * (1. + .1 * attention);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y), uv = toShape(pixel);
  vec2 f = shape(uv);
  float edge = .75 / size;
  vec3 spill = blend(clamp(uv, .1, .9));
  vec3 c = mix(paper, mix(spill * .75, spill, light), halo(uv) * glow * (1. + .5 * attention));
  if (f.x < edge) c = mix(c, glass(uv, f), 1. - smoothstep(-edge, edge, f.x));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 110.;
  colour = vec4(c, 1.);
}`,

  glyph: `
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y);
  vec2 uv = toShape((floor(pixel / cell) + .5) * cell), f = shape(uv);
  float glyph = 0.;
  vec3 c = paper;
  if (f.x < 0.) {
    vec3 lamp = normalize(vec3(tilt * 1.6 - vec2(.45, .65), .62));
    float lit = clamp(dot(surface(uv, f.y), lamp), 0., 1.);
    glyph = 2. + floor((.4 + .6 * pow(lit, 1.3)) * (glyphCount - 2.01));
    c = blend(uv);
    c = mix(c * mix(.72, 1., light), mix(min(c * 1.12, 1.), c * .72, light), lit);
  } else {
    float near = halo(uv);
    glyph = near > .7 ? 1. : 0.;
    c = mix(paper, blend(clamp(uv, .1, .9)), near * .5);
  }
  vec2 inCell = fract(pixel / cell);
  float mask = glyph > 0. ? texture(glyphs, vec2((glyph + inCell.x) / glyphCount, inCell.y)).a : 0.;
  colour = vec4(mix(paper, c, mask), 1.);
}`,

  print: `
float dots(vec2 uv, vec2 spot, float reach, vec2 inCell, float edge) {
  float r = smoothstep(reach, .1, distance(stir(uv), spot)) * (.74 + edge) - edge;
  return 1. - smoothstep(r - edge, r + edge, length(inCell));
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y), uv = toShape(pixel);
  vec2 f = shape(uv);
  float edge = .75 / size, outline = .0085, shadow = f.x;
  const float DEPTH = .034;
  if (f.x > 0. && f.x < DEPTH * 1.5 + outline)
    for (int i = 1; i <= 12; i++) shadow = min(shadow, shape(uv - DEPTH * float(i) / 12.).x);
  vec3 c = mix(paper, ink, 1. - smoothstep(-edge, edge, shadow - outline));
  if (f.x < edge) {
    float screen = size * .0105;
    vec2 inCell = fract(mat2(.7071, .7071, -.7071, .7071) * pixel / screen) - .5;
    vec3 fill = mix(ink1, ink2, dots(uv, vec2(.82, .22), .55, inCell, .75 / screen));
    fill = mix(fill, ink3, dots(uv, vec2(.78, .88), .62, inCell, .75 / screen));
    vec3 r = reflect(vec3(0, 0, -1), surface(uv, f.y));
    float shine = -r.y * .8 - r.x * .6 + (tilt.x + tilt.y) * .25;
    fill = mix(fill, vec3(1.), smoothstep(.7, .72, shine) * smoothstep(.97, .95, shine));
    c = mix(c, fill, 1. - smoothstep(-edge, edge, f.x + outline * .35));
  }
  colour = vec4(c, 1.);
}`,
};

export const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0, 1); }`;

export const fragment = (style) => SHARED + STYLES[style];
