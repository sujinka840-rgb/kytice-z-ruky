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
  if(u_mouseAmp > 0.001){
    vec2 d = p - u_mouse; float r = length(d); float R = 190.*u_px;
    float k = exp(-r*r/(R*R)) * u_mouseAmp;
    q += d/(r+1.) * k * 7.*u_px * sin(r/(11.*u_px) - u_time*7.);
    q += (hash22(floor(p/(3.*u_px)) + floor(u_time*20.)) - .5) * k * 5.*u_px;
  }
  return q;
}
vec4 fieldAt(vec2 p){ return u_hasField > .5 ? texture(u_field, p/u_res) : vec4(0.,0.,0.,1.); }
float sdArea(vec2 p){ return (fieldAt(p).r - .5)*2.*u_RA; }
float sdLine(vec2 p){ return (fieldAt(p).g - .5)*2.*u_RL; }
float lineFar(vec2 p){ return (1. - fieldAt(p).b)*u_RF; }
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
