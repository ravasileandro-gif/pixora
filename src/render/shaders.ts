// GLSL. Los índices de modo coinciden con BLEND_MODES (core/blend.ts), que es la referencia en CPU.

export const QUAD_VS = `#version 300 es
in vec2 a;
uniform vec4 uRect; // x, y, w, h en coordenadas de clip
out vec2 v;
void main() { v = a; gl_Position = vec4(uRect.xy + a * uRect.zw, 0., 1.); }`

const BLEND_GLSL = `
float colorBurnF(float b, float s) { return b >= 1. ? 1. : (s <= 0. ? 0. : 1. - min(1., (1. - b) / s)); }
float colorDodgeF(float b, float s) { return b <= 0. ? 0. : (s >= 1. ? 1. : min(1., b / (1. - s))); }
float hardLightF(float b, float s) { return s <= .5 ? b * 2. * s : b + (2. * s - 1.) - b * (2. * s - 1.); }
float softLightF(float b, float s) {
  if (s <= .5) return b - (1. - 2. * s) * b * (1. - b);
  float d = b <= .25 ? ((16. * b - 12.) * b + 4.) * b : sqrt(b);
  return b + (2. * s - 1.) * (d - b);
}
float sepF(int m, float b, float s) {
  switch (m) {
    case 2: return min(b, s);
    case 3: return b * s;
    case 4: return colorBurnF(b, s);
    case 5: return clamp(b + s - 1., 0., 1.);
    case 7: return max(b, s);
    case 8: return b + s - b * s;
    case 9: return colorDodgeF(b, s);
    case 10: return min(1., b + s);
    case 12: return hardLightF(s, b);
    case 13: return softLightF(b, s);
    case 14: return hardLightF(b, s);
    case 15: return s <= .5 ? colorBurnF(b, 2. * s) : colorDodgeF(b, 2. * s - 1.);
    case 16: return clamp(b + 2. * s - 1., 0., 1.);
    case 17: return s <= .5 ? min(b, 2. * s) : max(b, 2. * s - 1.);
    case 18: return b + s >= 1. - .5 / 255. ? 1. : 0.;
    case 19: return abs(b - s);
    case 20: return b + s - 2. * b * s;
    case 21: return max(0., b - s);
    case 22: return s <= 0. ? (b <= 0. ? 0. : 1.) : min(1., b / s);
  }
  return s;
}
float lum(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
vec3 clipColor(vec3 c) {
  float l = lum(c), n = min(min(c.r, c.g), c.b), x = max(max(c.r, c.g), c.b);
  if (n < 0.) c = l + (c - l) * l / (l - n);
  if (x > 1.) c = l + (c - l) * (1. - l) / (x - l);
  return c;
}
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lum(c))); }
float sat(vec3 c) { return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b); }
vec3 setSat(vec3 c, float s) {
  float mx = max(max(c.r, c.g), c.b), mn = min(min(c.r, c.g), c.b);
  return mx > mn ? (c - mn) * s / (mx - mn) : vec3(0.);
}
vec3 blendRGB(int m, vec3 b, vec3 s) {
  if (m == 23) return setLum(setSat(s, sat(b)), lum(b));
  if (m == 24) return setLum(setSat(b, sat(s)), lum(b));
  if (m == 25) return setLum(s, lum(b));
  if (m == 26) return setLum(b, lum(s));
  if (m == 6) return lum(s) < lum(b) ? s : b;
  if (m == 11) return lum(s) > lum(b) ? s : b;
  return vec3(sepF(m, b.r, s.r), sepF(m, b.g, s.g), sepF(m, b.b, s.b));
}
float dissolveNoise(ivec2 p) {
  uint h = (uint(p.x) * 73856093u) ^ (uint(p.y) * 19349663u);
  h = (h ^ (h >> 16u)) * 0x45d9f3bu;
  h = h ^ (h >> 16u);
  return float(h & 0xffffu) / 65536.;
}`

/** Una pasada: compone la capa (uSrc) sobre el acumulador (uDst). Todo en alfa no premultiplicado. */
export const COMPOSITE_FS = `#version 300 es
precision highp float;
precision highp int;
out vec4 o;
uniform sampler2D uDst, uSrc;
uniform float uOpacity;
uniform int uMode;
uniform ivec2 uOrigin;     // píxel del documento de la esquina del tile
uniform bool uPremulOut;   // la última pasada hacia el compuesto de vista sale premultiplicada (mipmaps sin halos)
${BLEND_GLSL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 d = texelFetch(uDst, p, 0), s = texelFetch(uSrc, p, 0);
  float as = s.a * uOpacity;
  if (uMode == 1) as = dissolveNoise(uOrigin + p) < as ? 1. : 0.;
  float ab = d.a, ao = as + ab * (1. - as);
  if (ao <= 0.) { o = vec4(0.); return; }
  vec3 bl = uMode <= 1 ? s.rgb : blendRGB(uMode, d.rgb, s.rgb);
  vec3 cs = (1. - ab) * s.rgb + ab * bl;
  vec3 c = (as * cs + ab * d.rgb * (1. - as)) / ao;
  o = uPremulOut ? vec4(c * ao, ao) : vec4(c, ao);
}`

/** Damero de transparencia, en espacio de pantalla. */
export const CHECKER_FS = `#version 300 es
precision highp float;
out vec4 o;
void main() {
  float k = mod(floor(gl_FragCoord.x / 8.) + floor(gl_FragCoord.y / 8.), 2.);
  o = vec4(vec3(k > .5 ? 1. : .8), 1.);
}`

/** Tile del compuesto (premultiplicado). */
export const TILE_FS = `#version 300 es
precision highp float;
in vec2 v;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uUV;
void main() { o = texture(uTex, v * uUV); }`

/** Hormigas de la selección: borde de la máscara (umbral 50 %) a resolución de pantalla, animado. */
export const ANTS_FS = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uSel;
uniform vec2 uDocSize, uPan;
uniform float uZoom, uScreenH, uTime;
float m(vec2 sp) {
  vec2 p = floor((sp - uPan) / uZoom);
  if (p.x < 0. || p.y < 0. || p.x >= uDocSize.x || p.y >= uDocSize.y) return 0.;
  return step(.5, texelFetch(uSel, ivec2(p), 0).r);
}
void main() {
  vec2 sp = vec2(gl_FragCoord.x, uScreenH - gl_FragCoord.y);
  float c = m(sp);
  if (c == m(sp + vec2(1., 0.)) && c == m(sp + vec2(0., 1.))) discard;
  float k = mod(floor((sp.x + sp.y + uTime) / 4.), 2.);
  o = vec4(vec3(k), 1.);
}`
