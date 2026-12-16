import type { ParamDef } from '../schema';

/** Deklarace uniform z parametrů schématu. */
export function uniformDecls(defs: ParamDef[]): string {
  return defs.map(d => {
    switch (d.type) {
      case 'color': return `uniform vec3 u_${d.key};`;
      case 'choice': return `uniform int u_${d.key};`;
      case 'text': return '';
      default: return `uniform float u_${d.key};`;
    }
  }).join('\n');
}

export const NOISE = `
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }
float luma(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
`;

/** Prelude pro vrstvy (podklad, plocha, linka). */
export const LAYER_PRELUDE = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_dst;
uniform sampler2D u_field;
uniform sampler2D u_lineTex;
uniform sampler2D u_glowTex;
uniform sampler2D u_aux;
uniform vec2 u_auxSize;
uniform vec2 u_res;
uniform float u_px;
uniform float u_time;
uniform float u_opacity;
uniform int u_blend;
uniform float u_RA;
uniform float u_RL;
uniform float u_RF;
uniform vec2 u_mouse;
uniform float u_mouseAmp;
uniform float u_idle;
uniform float u_bloom;
uniform float u_revealOn;
uniform float u_hasField;
uniform float u_nChars;
uniform sampler2D u_part;
uniform float u_partOn;
uniform float u_partShow;
uniform vec3 u_partC;
uniform vec3 u_partRef;
uniform float u_partMix;
uniform float u_partThr;
uniform float u_fOn;
uniform float u_fAmt;
uniform float u_fScale;
uniform float u_fOct;
uniform float u_fWarp;
uniform float u_fSpeed;
uniform int u_mouseMode;
uniform float u_mouseR;
${NOISE}
vec2 warpP(vec2 p){
  vec2 q = p;
  if(u_idle > 0.001){
    float s = 180.*u_px;
    vec2 n = vec2(fbm(p/s + vec2(u_time*.11, 0.)), fbm(p/s + vec2(7.3, -u_time*.09))) - .5;
    q += n * u_idle * 9. * u_px;
    // dýchání kolem středu
    q = (q - u_res*.5) * (1. - .006*u_idle*sin(u_time*1.1)) + u_res*.5;
  }
  return q;
}
// ---- fractal noise deformace vrstvy ----
float fnoise(vec2 p, float t){
  float a = .5, s = 0., n = 0.;
  mat2 R = mat2(1.6, 1.2, -1.2, 1.6);
  for(int i = 0; i < 8; i++){
    if(float(i) >= u_fOct) break;
    float fi = float(i);
    s += a*vnoise(p + t*vec2(.31 + .07*fi, -.23 + .11*fi));
    n += a; p = R*p + 17.1; a *= .5;
  }
  return s/max(n, 1e-3);
}
vec2 fracWarp(vec2 p){
  if(u_fOn < .5 || u_fAmt < .01) return p;
  vec2 b = p/(u_fScale*u_px) + 3.7;
  float t = u_time*u_fSpeed;
  vec2 q = vec2(fnoise(b, t), fnoise(b + vec2(5.2, 1.3), t)) - .5;
  if(u_fWarp > .001){
    vec2 r = vec2(fnoise(b + 4.*q + vec2(1.7, 9.2), t*1.3), fnoise(b + 4.*q + vec2(8.3, 2.8), t*1.3)) - .5;
    q = mix(q, r, u_fWarp);
  }
  return p + q*4.*u_fAmt*u_px;
}
// ---- kurzor: síla v oblasti a deformace (vlnění / pixely / rozpad); rozmazání je v main ----
float mouseK(vec2 p){
  if(u_mouseAmp < .001) return 0.;
  vec2 d = p - u_mouse; float R = u_mouseR*u_px;
  return exp(-dot(d, d)/(R*R)) * u_mouseAmp;
}
vec2 mouseWarp(vec2 p){
  float k = mouseK(p);
  if(k < .003) return p;
  if(u_mouseMode == 0){
    vec2 d = p - u_mouse; float r = length(d);
    p += d/(r + 1.) * k * 16.*u_px * sin(r/(13.*u_px) - u_time*7.);
    p += (hash22(floor(p/(3.*u_px)) + floor(u_time*20.)) - .5) * k * 8.*u_px;
  } else if(u_mouseMode == 1){
    float lv = floor(clamp(k, 0., 2.)*3.5);
    if(lv >= 1.){ float c = 3.*u_px*exp2(lv); p = (floor(p/c) + .5)*c; }
  } else if(u_mouseMode == 3){
    // voroného střepy: každý kus se odsune od kurzoru a pootočí
    float cs = 36.*u_px;
    vec2 g = floor(p/cs), best = vec2(0.), bid = vec2(0.); float bd = 1e9;
    for(int j = -1; j <= 1; j++) for(int i = -1; i <= 1; i++){
      vec2 id = g + vec2(i, j);
      vec2 c = (id + .15 + .7*hash22(id))*cs;
      float dd = dot(p - c, p - c);
      if(dd < bd){ bd = dd; best = c; bid = id; }
    }
    float kc = mouseK(best);
    vec2 dir = best - u_mouse; dir /= max(length(dir), 1.);
    vec2 h = hash22(bid*1.7) - .5;
    float ang = h.x*1.4*kc;
    vec2 rel = p - best;
    rel = mat2(cos(ang), -sin(ang), sin(ang), cos(ang))*rel;
    p = best + rel - (dir*(.6 + .8*h.y + .4) )*kc*72.*u_px;
  }
  return p;
}
// ---- květ / stonek: jiná barva pro tenké části ----
vec4 partTint(vec4 c, vec2 p){
  if((u_partOn < .5 && u_partShow < .5) || c.a < 1e-4) return c;
  vec4 pt = texture(u_part, p/u_res);
  float th = pt.a > 1e-3 ? pt.r/pt.a : 1.;
  float stem = (1. - smoothstep(u_partThr - .035, u_partThr + .035, th)) * smoothstep(.2, .8, pt.a);
  vec3 S = c.rgb/c.a;
  if(u_partShow > .5){
    S = mix(S, mix(vec3(1., .35, .45), vec3(.35, 1., .45), stem), .65);
  } else {
    float l = luma(S)/max(luma(u_partRef), .05);
    vec3 T = clamp(u_partC*l, 0., 1.);
    S = mix(S, T, stem*u_partMix);
  }
  return vec4(S*c.a, c.a);
}
vec4 fieldAt(vec2 p){ return u_hasField > .5 ? texture(u_field, p/u_res) : vec4(0.,0.,0.,1.); }
float sdArea(vec2 p){ return (fieldAt(p).r - .5)*2.*u_RA; }
float sdLine(vec2 p){ return (fieldAt(p).g - .5)*2.*u_RL; }
float lineFar(vec2 p){ return (1. - fieldAt(p).b)*u_RF; }
// plocha se SDF i daleko za rozsahem R kanálu (přes vzdálenost od tahů) – pro velké rozšíření
float sdAreaX(vec2 p){
  float d = sdArea(p);
  float w = smoothstep(-.7*u_RA, -.95*u_RA, d);
  return w > 0. ? mix(d, min(d, -lineFar(p)), w) : d;
}
float bloomMask(vec2 p){
  if(u_bloom > 1e5) return 1.;
  float d = lineFar(p);
  return 1. - smoothstep(u_bloom - 40.*u_px, u_bloom, d);
}
vec3 blendMode(vec3 b, vec3 s, int m){
  if(m==1) return b*s;
  if(m==2) return 1. - (1.-b)*(1.-s);
  if(m==3) return min(b+s, vec3(1.));
  return s;
}
vec4 compose(vec4 src){
  vec4 dst = texture(u_dst, v_uv);
  float a = clamp(src.a*u_opacity, 0., 1.);
  vec3 S = src.a > 1e-4 ? src.rgb/src.a : vec3(0.);
  vec3 B = dst.a > 1e-4 ? dst.rgb/dst.a : vec3(0.);
  vec3 mixed = mix(S, blendMode(B, S, u_blend), dst.a);
  return vec4(mixed*a + dst.rgb*(1.-a), a + dst.a*(1.-a));
}
`;

/** main pro linku a plochu: fractal noise, kurzor, barva stonku */
export const LAYER_MAIN_FX = `
vec4 sampleStyle(vec2 p){ return style(fracWarp(p)); }
void main(){
  vec2 p = v_uv*u_res;
  vec2 q = mouseWarp(p);
  vec4 c;
  float k = u_mouseMode == 2 ? mouseK(p) : 0.;
  if(k > .02){
    c = vec4(0.);
    float R = min(k, 2.)*30.*u_px;
    for(int i = 0; i < 16; i++){
      float a = float(i)*2.39996, r = R*sqrt((float(i) + .5)/16.);
      c += sampleStyle(q + vec2(cos(a), sin(a))*r);
    }
    c /= 16.;
  } else c = sampleStyle(q);
  fragColor = compose(partTint(c, p));
}`;

export const LAYER_MAIN = `
void main(){
  vec2 p = v_uv*u_res;
  fragColor = compose(style(p));
}`;

/** Prelude pro globální efekty */
export const FX_PRELUDE = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_src;
uniform sampler2D u_blurTex;
uniform vec2 u_res;
uniform float u_px;
uniform float u_time;
${NOISE}
`;
export const FX_MAIN = `
void main(){ fragColor = fx(v_uv); }`;
