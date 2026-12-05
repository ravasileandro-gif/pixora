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

/**
 * Una pasada: compone uSrc sobre el acumulador uDst con opacidad, máscara (R8) y modo. Alfa no premultiplicado.
 * Con uKeepAlpha (capas recortadas) el alfa del resultado es el de abajo: la capa solo pinta donde hay base.
 */
export const COMPOSITE_FS = `#version 300 es
precision highp float;
precision highp int;
out vec4 o;
uniform sampler2D uDst, uSrc, uMask;
uniform float uOpacity;
uniform int uMode;
uniform ivec2 uOrigin;     // píxel del documento de la esquina del tile
uniform bool uKeepAlpha;
${BLEND_GLSL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 d = texelFetch(uDst, p, 0), s = texelFetch(uSrc, p, 0);
  float as = s.a * uOpacity * texelFetch(uMask, p, 0).r;
  if (uMode == 1) as = dissolveNoise(uOrigin + p) < as ? 1. : 0.;
  vec3 bl = uMode <= 1 ? s.rgb : blendRGB(uMode, d.rgb, s.rgb);
  if (uKeepAlpha) { o = vec4(mix(d.rgb, bl, as), d.a); return; }
  float ab = d.a, ao = as + ab * (1. - as);
  if (ao <= 0.) { o = vec4(0.); return; }
  vec3 cs = (1. - ab) * s.rgb + ab * bl;
  o = vec4((as * cs + ab * d.rgb * (1. - as)) / ao, ao);
}`

/** Copia el acumulador al destino, premultiplicando si es el compuesto de vista. */
export const COPY_FS = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uDst;
uniform bool uPremulOut;
void main() {
  vec4 d = texelFetch(uDst, ivec2(gl_FragCoord.xy), 0);
  o = uPremulOut ? vec4(d.rgb * d.a, d.a) : d;
}`

/** Mezcla «antes» y «después» de un grupo de paso a través según su opacidad y máscara (en premultiplicado). */
export const LERP_FS = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uA, uB, uMask;
uniform float uOpacity;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uA, p, 0), b = texelFetch(uB, p, 0);
  float t = uOpacity * texelFetch(uMask, p, 0).r;
  vec4 m = mix(vec4(a.rgb * a.a, a.a), vec4(b.rgb * b.a, b.a), t);
  o = m.a > 0. ? vec4(m.rgb / m.a, m.a) : vec4(0.);
}`

/** Capa de ajuste: transforma el color del acumulador. Tipo 0 = LUT por canal, 1 = tono/saturación, 2 = equilibrio. */
export const ADJUST_FS = `#version 300 es
precision highp float;
precision highp int;
out vec4 o;
uniform sampler2D uSrc, uLut;
uniform int uType;
uniform vec3 uHSL;            // tono (grados), saturación, luminosidad (-1..1)
uniform vec3 uShadows, uMidtones, uHighlights;
uniform bool uPreserve;
float lum(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
vec3 clipColor(vec3 c) {
  float l = lum(c), n = min(min(c.r, c.g), c.b), x = max(max(c.r, c.g), c.b);
  if (n < 0.) c = l + (c - l) * l / (l - n);
  if (x > 1.) c = l + (c - l) * (1. - l) / (x - l);
  return c;
}
vec3 rgb2hsl(vec3 c) {
  float mx = max(max(c.r, c.g), c.b), mn = min(min(c.r, c.g), c.b), l = (mx + mn) / 2.;
  if (mx == mn) return vec3(0., 0., l);
  float d = mx - mn, s = l > .5 ? d / (2. - mx - mn) : d / (mx + mn), h;
  if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6. : 0.);
  else if (mx == c.g) h = (c.b - c.r) / d + 2.;
  else h = (c.r - c.g) / d + 4.;
  return vec3(h / 6., s, l);
}
float hue2rgb(float p, float q, float t) {
  t = fract(t);
  if (t < 1. / 6.) return p + (q - p) * 6. * t;
  if (t < .5) return q;
  if (t < 2. / 3.) return p + (q - p) * (2. / 3. - t) * 6.;
  return p;
}
vec3 hsl2rgb(vec3 h) {
  if (h.y == 0.) return vec3(h.z);
  float q = h.z < .5 ? h.z * (1. + h.y) : h.z + h.y - h.z * h.y, p = 2. * h.z - q;
  return vec3(hue2rgb(p, q, h.x + 1. / 3.), hue2rgb(p, q, h.x), hue2rgb(p, q, h.x - 1. / 3.));
}
void main() {
  vec4 c = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0);
  vec3 r = c.rgb;
  if (uType == 0) {
    ivec3 i = ivec3(floor(clamp(c.rgb, 0., 1.) * 255. + .5));
    r = vec3(texelFetch(uLut, ivec2(i.r, 0), 0).r, texelFetch(uLut, ivec2(i.g, 0), 0).g, texelFetch(uLut, ivec2(i.b, 0), 0).b);
  } else if (uType == 1) {
    vec3 h = rgb2hsl(c.rgb);
    h.x += uHSL.x / 360.;
    h.y = clamp(uHSL.y >= 0. ? h.y + (1. - h.y) * uHSL.y * h.y : h.y * (1. + uHSL.y), 0., 1.);
    r = hsl2rgb(h);
    if (uHSL.z > 0.) r = r + (1. - r) * uHSL.z; else if (uHSL.z < 0.) r = r * (1. + uHSL.z);
  } else {
    float l = lum(c.rgb), ws = 1. - smoothstep(0., .5, l), wh = smoothstep(.5, 1., l), wm = 1. - ws - wh;
    r = clamp(c.rgb + (ws * uShadows + wm * uMidtones + wh * uHighlights) / 200., 0., 1.);
    if (uPreserve) r = clipColor(r + (l - lum(r)));
  }
  o = vec4(r, c.a);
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
precision highp sampler3D;
uniform sampler2D uTex;
uniform sampler3D uLut;   // prueba de color CMYK: sRGB → perfil → sRGB, 33³
uniform bool uProof;
uniform vec2 uUV;
void main() {
  vec4 c = texture(uTex, v * uUV);
  if (uProof && c.a > 0.) {
    vec3 rgb = clamp(c.rgb / c.a, 0., 1.);
    rgb = texture(uLut, rgb * (32. / 33.) + .5 / 33.).rgb;
    c = vec4(rgb * c.a, c.a);
  }
  o = c;
}`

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
