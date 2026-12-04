/** Small WebGL2 layer: programs with typed uniforms, textures and targets. */

export const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  if (!gl) throw new Error('WebGL2 is not available in this browser.');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Float render targets are not available.');
  gl.getExtension('OES_texture_float_linear');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  gl.ext = {
    aniso,
    timer: gl.getExtension('EXT_disjoint_timer_query_webgl2'),
    parallel: gl.getExtension('KHR_parallel_shader_compile'),
  };
  gl.emptyVAO = gl.createVertexArray();
  return gl;
}

export class Program {
  constructor(gl, fs, vs = FULLSCREEN_VS, name = 'program') {
    this.gl = gl;
    this.name = name;
    this.vs = compile(gl, gl.VERTEX_SHADER, vs);
    this.fs = compile(gl, gl.FRAGMENT_SHADER, fs);
    this.handle = gl.createProgram();
    gl.attachShader(this.handle, this.vs);
    gl.attachShader(this.handle, this.fs);
    gl.linkProgram(this.handle);
    this.uniforms = null;
  }

  /** True once linked; never blocks where parallel compile is supported. */
  isReady() {
    const { gl } = this;
    if (this.uniforms) return true;
    if (gl.ext.parallel && !gl.getProgramParameter(this.handle, gl.ext.parallel.COMPLETION_STATUS_KHR)) return false;
    return true;
  }

  finish() {
    const { gl } = this;
    if (this.uniforms) return;
    if (!gl.getProgramParameter(this.handle, gl.LINK_STATUS)) {
      const logs = [gl.getShaderInfoLog(this.vs), gl.getShaderInfoLog(this.fs), gl.getProgramInfoLog(this.handle)];
      throw new Error(`Shader "${this.name}" failed:\n${logs.filter(Boolean).join('\n')}`);
    }
    this.uniforms = new Map();
    let unit = 0;
    const count = gl.getProgramParameter(this.handle, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(this.handle, i);
      const name = info.name.replace(/\[0\]$/, '');
      const loc = gl.getUniformLocation(this.handle, info.name);
      if (!loc) continue;
      const sampler = [gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW].includes(info.type);
      this.uniforms.set(name, { loc, type: info.type, unit: sampler ? unit++ : -1 });
    }
  }

  use(values = {}) {
    const { gl } = this;
    this.finish();
    gl.useProgram(this.handle);
    for (const [name, u] of this.uniforms) {
      const v = values[name];
      if (v === undefined) continue;
      switch (u.type) {
        case gl.FLOAT:
          typeof v === 'number' ? gl.uniform1f(u.loc, v) : gl.uniform1fv(u.loc, v);
          break;
        case gl.INT:
        case gl.BOOL:
          gl.uniform1i(u.loc, v);
          break;
        case gl.FLOAT_VEC2:
          gl.uniform2fv(u.loc, v);
          break;
        case gl.FLOAT_VEC3:
          gl.uniform3fv(u.loc, v);
          break;
        case gl.FLOAT_VEC4:
          gl.uniform4fv(u.loc, v);
          break;
        case gl.FLOAT_MAT3:
          gl.uniformMatrix3fv(u.loc, false, v);
          break;
        default:
          gl.activeTexture(gl.TEXTURE0 + u.unit);
          gl.bindTexture(v.target, v.tex);
          gl.uniform1i(u.loc, u.unit);
      }
    }
    return this;
  }
}

function compile(gl, type, source) {
  const s = gl.createShader(type);
  gl.shaderSource(s, source);
  gl.compileShader(s);
  return s;
}

export function drawFullscreen(gl) {
  gl.bindVertexArray(gl.emptyVAO);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

const FORMATS = {
  rgba8: ['RGBA8', 'RGBA', 'UNSIGNED_BYTE'],
  rgba16f: ['RGBA16F', 'RGBA', 'FLOAT'],
  r16f: ['R16F', 'RED', 'FLOAT'],
  srgb8a8: ['SRGB8_ALPHA8', 'RGBA', 'UNSIGNED_BYTE'],
  rg16f: ['RG16F', 'RG', 'FLOAT'],
};

/**
 * @param {'2d'|'3d'|'cube'} kind
 * @param {{w:number,h?:number,d?:number,format?:string,mips?:boolean,wrap?:string,data?:ArrayBufferView}} o
 */
export function texture(gl, kind, o) {
  const target = kind === '3d' ? gl.TEXTURE_3D : kind === 'cube' ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D;
  const [internal, format, type] = FORMATS[o.format || 'rgba16f'];
  const w = o.w;
  const h = o.h ?? o.w;
  const d = o.d ?? o.w;
  const levels = o.mips ? Math.floor(Math.log2(Math.max(w, h, kind === '3d' ? d : 1))) + 1 : 1;
  const tex = gl.createTexture();
  gl.bindTexture(target, tex);
  if (kind === '3d') gl.texStorage3D(target, levels, gl[internal], w, h, d);
  else gl.texStorage2D(target, levels, gl[internal], w, h);
  if (o.data) gl.texSubImage2D(target, 0, 0, 0, w, h, gl[format], gl[type], o.data);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  const wrap = o.wrap === 'repeat' ? gl.REPEAT : o.wrap === 'mirror' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
  if (kind !== '2d') gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap);
  if (o.mips && gl.ext.aniso && kind !== '3d') gl.texParameterf(target, gl.ext.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  if (o.mips && o.data) gl.generateMipmap(target);
  return { tex, target, w, h, d, mips: !!o.mips };
}

export function mipmap(gl, t) {
  gl.bindTexture(t.target, t.tex);
  gl.generateMipmap(t.target);
}

export class Target {
  constructor(gl, w, h, format = 'rgba16f') {
    this.gl = gl;
    this.tex = texture(gl, '2d', { w, h, format });
    this.w = w;
    this.h = h;
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex.tex, 0);
    this.depth = null;
  }

  withDepth() {
    const { gl } = this;
    this.depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, this.w, this.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    return this;
  }

  bind(w = this.w, h = this.h) {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.fbo);
    this.gl.viewport(0, 0, w, h);
  }

  dispose() {
    this.gl.deleteFramebuffer(this.fbo);
    this.gl.deleteTexture(this.tex.tex);
    if (this.depth) this.gl.deleteRenderbuffer(this.depth);
  }
}
