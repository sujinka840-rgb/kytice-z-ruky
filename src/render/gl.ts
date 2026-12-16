// Tenký WebGL2 wrapper: programy, textury, framebuffery, fullscreen trojúhelník.

export const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
uniform float u_flip;
void main(){
  v_uv = a_pos*0.5+0.5;
  if(u_flip>0.5) v_uv.y = 1.0-v_uv.y;
  gl_Position = vec4(a_pos,0.0,1.0);
}`;

export interface Prog {
  p: WebGLProgram;
  u: Map<string, WebGLUniformLocation | null>;
}

export interface Tex {
  t: WebGLTexture;
  w: number;
  h: number;
}

export interface FBO extends Tex {
  fb: WebGLFramebuffer;
}

export class GL {
  gl: WebGL2RenderingContext;
  private vao: WebGLVertexArrayObject;
  private progs = new Map<string, Prog>();

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true,
    });
    if (!gl) {
      // rozliší „vypnutá akcelerace / blokované GPU“ (nejde ani WebGL1) od starého prohlížeče
      const t = document.createElement('canvas');
      const any = !!(t.getContext('webgl') || t.getContext('experimental-webgl'));
      throw Object.assign(new Error('WebGL2 není k dispozici.'), { webgl1: any });
    }
    this.gl = gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;
  }

  get maxTex(): number { return this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE); }

  program(key: string, frag: string): Prog {
    const hit = this.progs.get(key);
    if (hit) return hit;
    const gl = this.gl;
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        const lines = src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');
        console.error(lines);
        throw new Error(`Shader ${key}: ${log}`);
      }
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'a_pos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Link ${key}: ${gl.getProgramInfoLog(p)}`);
    const prog: Prog = { p, u: new Map() };
    this.progs.set(key, prog);
    return prog;
  }

  use(pr: Prog) { this.gl.useProgram(pr.p); }

  loc(pr: Prog, name: string) {
    let l = pr.u.get(name);
    if (l === undefined) { l = this.gl.getUniformLocation(pr.p, name); pr.u.set(name, l); }
    return l;
  }
  f(pr: Prog, n: string, v: number) { const l = this.loc(pr, n); if (l) this.gl.uniform1f(l, v); }
  i(pr: Prog, n: string, v: number) { const l = this.loc(pr, n); if (l) this.gl.uniform1i(l, v); }
  v2(pr: Prog, n: string, a: number, b: number) { const l = this.loc(pr, n); if (l) this.gl.uniform2f(l, a, b); }
  v3(pr: Prog, n: string, v: [number, number, number]) { const l = this.loc(pr, n); if (l) this.gl.uniform3f(l, v[0], v[1], v[2]); }
  tex(pr: Prog, n: string, unit: number, t: Tex | null) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t ? t.t : null);
    this.i(pr, n, unit);
  }

  texture(w: number, h: number, opts: { nearest?: boolean } = {}): Tex {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    const f = opts.nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, Math.max(1, w), Math.max(1, h), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return { t, w, h };
  }

  upload(t: Tex, src: TexImageSource, premultiply = false) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t.t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    const s = src as { width: number; height: number };
    t.w = s.width; t.h = s.height;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  uploadBytes(t: Tex, w: number, h: number, data: Uint8Array) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t.t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    t.w = w; t.h = h;
  }

  fbo(w: number, h: number): FBO {
    const gl = this.gl;
    const tex = this.texture(w, h);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { ...tex, fb };
  }

  freeTex(t: Tex | null) { if (t) this.gl.deleteTexture(t.t); }
  freeFbo(f: FBO | null) { if (f) { this.gl.deleteFramebuffer(f.fb); this.gl.deleteTexture(f.t); } }

  /** vykreslí fullscreen trojúhelník do cíle (null = obrazovka) */
  draw(target: FBO | null, w: number, h: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
    gl.viewport(0, 0, w, h);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
