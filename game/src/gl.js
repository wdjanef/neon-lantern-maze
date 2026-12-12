// Tiny hand-written WebGL engine: shaders, mat4 math, procedural geometry
// builders (box / cylinder / sphere / cone). No libraries, no assets.

export function compileProgram(gl, vsSrc, fsSrc) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const uniforms = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    uniforms[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { prog: p, u: uniforms };
}

// --- column-major mat4 ---
export const M = {
  ident: () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
  mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
    }
    return o;
  },
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return [f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,2*far*near*nf,0];
  },
  translate(x, y, z) { const m = M.ident(); m[12]=x; m[13]=y; m[14]=z; return m; },
  scale(x, y, z) { return [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1]; },
  rotX(a) { const c=Math.cos(a), s=Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; },
  rotY(a) { const c=Math.cos(a), s=Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; },
  rotZ(a) { const c=Math.cos(a), s=Math.sin(a); return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; },
  // compose T * Ry * Rx * Rz * S — the one model-matrix recipe used everywhere
  compose(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    let m = M.translate(x, y, z);
    if (ry) m = M.mul(m, M.rotY(ry));
    if (rx) m = M.mul(m, M.rotX(rx));
    if (rz) m = M.mul(m, M.rotZ(rz));
    if (sx !== 1 || sy !== 1 || sz !== 1) m = M.mul(m, M.scale(sx, sy, sz));
    return m;
  },
  // view matrix from eye position + yaw/pitch (FPS camera)
  view(x, y, z, yaw, pitch, roll = 0) {
    let m = M.rotZ(-roll);
    m = M.mul(m, M.rotX(-pitch));
    m = M.mul(m, M.rotY(-yaw));
    m = M.mul(m, M.translate(-x, -y, -z));
    return m;
  },
};

// --- geometry builder: positions, normals, uvs, vertex colours ---
export class Geo {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; }
  vert(x, y, z, nx, ny, nz, u, v, c) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz);
    this.uv.push(u, v); this.col.push(c[0], c[1], c[2]);
  }
  tri(a, b, c, n, uvs, col) {
    this.vert(...a, ...n, uvs[0], uvs[1], col);
    this.vert(...b, ...n, uvs[2], uvs[3], col);
    this.vert(...c, ...n, uvs[4], uvs[5], col);
  }
  quad(a, b, c, d, n, u0, v0, u1, v1, col) {
    this.tri(a, b, c, n, [u0, v0, u1, v0, u1, v1], col);
    this.tri(a, c, d, n, [u0, v0, u1, v1, u0, v1], col);
  }
  // axis-aligned box centred at (x,y,z), uv scaled so textures tile by size
  box(x, y, z, w, h, d, col = [1,1,1], uvScale = 1) {
    const x0=x-w/2, x1=x+w/2, y0=y-h/2, y1=y+h/2, z0=z-d/2, z1=z+d/2;
    const s = uvScale;
    this.quad([x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],[0,0,1],0,0,w*s,h*s,col);
    this.quad([x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0],[0,0,-1],0,0,w*s,h*s,col);
    this.quad([x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[1,0,0],0,0,d*s,h*s,col);
    this.quad([x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0],[-1,0,0],0,0,d*s,h*s,col);
    this.quad([x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0],[0,1,0],0,0,w*s,d*s,col);
    this.quad([x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],[0,-1,0],0,0,w*s,d*s,col);
    return this;
  }
  // tapered cylinder along +Y, base at y0. Optionally transformed by a matrix.
  cylinder(x, y, z, rBot, rTop, h, col = [1,1,1], seg = 10, mat = null, capTop = true) {
    const P = (px, py, pz) => {
      if (!mat) return [x+px, y+py, z+pz];
      const m = mat;
      return [
        m[0]*px + m[4]*py + m[8]*pz + m[12],
        m[1]*px + m[5]*py + m[9]*pz + m[13],
        m[2]*px + m[6]*py + m[10]*pz + m[14],
      ];
    };
    const N = (nx, ny, nz) => {
      if (!mat) return [nx, ny, nz];
      const m = mat;
      const vx = m[0]*nx + m[4]*ny + m[8]*nz;
      const vy = m[1]*nx + m[5]*ny + m[9]*nz;
      const vz = m[2]*nx + m[6]*ny + m[10]*nz;
      const l = Math.hypot(vx, vy, vz) || 1;
      return [vx/l, vy/l, vz/l];
    };
    for (let i = 0; i < seg; i++) {
      const a0 = (i/seg)*Math.PI*2, a1 = ((i+1)/seg)*Math.PI*2;
      const c0=Math.cos(a0), s0=Math.sin(a0), c1=Math.cos(a1), s1=Math.sin(a1);
      const slope = (rBot - rTop) / h;
      const n0 = N(c0, slope, s0), n1 = N(c1, slope, s1);
      const b0=P(c0*rBot,0,s0*rBot), b1=P(c1*rBot,0,s1*rBot);
      const t0=P(c0*rTop,h,s0*rTop), t1=P(c1*rTop,h,s1*rTop);
      this.vert(...b0, ...n0, i/seg*2, 0, col);
      this.vert(...b1, ...n1, (i+1)/seg*2, 0, col);
      this.vert(...t1, ...n1, (i+1)/seg*2, h, col);
      this.vert(...b0, ...n0, i/seg*2, 0, col);
      this.vert(...t1, ...n1, (i+1)/seg*2, h, col);
      this.vert(...t0, ...n0, i/seg*2, h, col);
      if (capTop && rTop > 0.001) {
        const ctr = P(0, h, 0), up = N(0, 1, 0);
        this.vert(...ctr, ...up, 0.5, 0.5, col);
        this.vert(...t0, ...up, c0*0.5+0.5, s0*0.5+0.5, col);
        this.vert(...t1, ...up, c1*0.5+0.5, s1*0.5+0.5, col);
      }
    }
    return this;
  }
  sphere(x, y, z, r, col = [1,1,1], seg = 12, rings = 9, squashY = 1) {
    for (let j = 0; j < rings; j++) {
      const p0 = (j/rings)*Math.PI, p1 = ((j+1)/rings)*Math.PI;
      for (let i = 0; i < seg; i++) {
        const a0 = (i/seg)*Math.PI*2, a1 = ((i+1)/seg)*Math.PI*2;
        const pt = (p, a) => [
          x + r*Math.sin(p)*Math.cos(a),
          y + r*Math.cos(p)*squashY,
          z + r*Math.sin(p)*Math.sin(a),
        ];
        const nm = (p, a) => [Math.sin(p)*Math.cos(a), Math.cos(p), Math.sin(p)*Math.sin(a)];
        const A=pt(p0,a0), B=pt(p0,a1), C=pt(p1,a1), D=pt(p1,a0);
        this.vert(...A, ...nm(p0,a0), i/seg, j/rings, col);
        this.vert(...C, ...nm(p1,a1), (i+1)/seg, (j+1)/rings, col);
        this.vert(...B, ...nm(p0,a1), (i+1)/seg, j/rings, col);
        this.vert(...A, ...nm(p0,a0), i/seg, j/rings, col);
        this.vert(...D, ...nm(p1,a0), i/seg, (j+1)/rings, col);
        this.vert(...C, ...nm(p1,a1), (i+1)/seg, (j+1)/rings, col);
      }
    }
    return this;
  }
  // torus lying in XY plane facing +Z (portal ring)
  torus(x, y, z, R, r, col = [1,1,1], seg = 28, tube = 10) {
    for (let i = 0; i < seg; i++) {
      const a0=(i/seg)*Math.PI*2, a1=((i+1)/seg)*Math.PI*2;
      for (let j = 0; j < tube; j++) {
        const b0=(j/tube)*Math.PI*2, b1=((j+1)/tube)*Math.PI*2;
        const pt=(a,b)=>[x+(R+r*Math.cos(b))*Math.cos(a), y+(R+r*Math.cos(b))*Math.sin(a), z+r*Math.sin(b)];
        const nm=(a,b)=>[Math.cos(b)*Math.cos(a), Math.cos(b)*Math.sin(a), Math.sin(b)];
        const A=pt(a0,b0),B=pt(a1,b0),C=pt(a1,b1),D=pt(a0,b1);
        this.vert(...A,...nm(a0,b0),i/seg,j/tube,col);
        this.vert(...B,...nm(a1,b0),(i+1)/seg,j/tube,col);
        this.vert(...C,...nm(a1,b1),(i+1)/seg,(j+1)/tube,col);
        this.vert(...A,...nm(a0,b0),i/seg,j/tube,col);
        this.vert(...C,...nm(a1,b1),(i+1)/seg,(j+1)/tube,col);
        this.vert(...D,...nm(a0,b1),i/seg,(j+1)/tube,col);
      }
    }
    return this;
  }
  build(gl) {
    const mk = (arr, size) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      return { buf, size };
    };
    return {
      count: this.pos.length / 3,
      pos: mk(this.pos, 3), nor: mk(this.nor, 3),
      uv: mk(this.uv, 2), col: mk(this.col, 3),
    };
  }
}

export function bindMesh(gl, prog, mesh) {
  const bind = (name, part) => {
    const loc = gl.getAttribLocation(prog, name);
    if (loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, part.buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, part.size, gl.FLOAT, false, 0, 0);
  };
  bind('aPos', mesh.pos); bind('aNor', mesh.nor);
  bind('aUv', mesh.uv); bind('aCol', mesh.col);
}

// Lit shader shared by textured world geometry and coloured creature parts.
// Lantern point light + moon ambient + exit glow + exponential fog.
export const LIT_VS = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec2 aUv; attribute vec3 aCol;
uniform mat4 uMvp; uniform mat4 uModel;
varying vec3 vWorld; varying vec3 vNor; varying vec2 vUv; varying vec3 vCol;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNor = normalize(mat3(uModel) * aNor);
  vUv = aUv; vCol = aCol;
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;
export const LIT_FS = `
precision mediump float;
uniform sampler2D uTex; uniform float uUseTex;
uniform vec3 uCam; uniform vec3 uLantern; uniform float uFlicker;
uniform vec3 uFlame; // lantern colour: warm paper, or corpse-green
uniform vec3 uExit; uniform float uExitGlow; uniform float uEmissive;
uniform vec3 uFogColor; uniform float uFogDensity; uniform float uWet;
uniform float uFlash; uniform float uSilhouette;
varying vec3 vWorld; varying vec3 vNor; varying vec2 vUv; varying vec3 vCol;
void main() {
  vec3 base = vCol;
  if (uUseTex > 0.5) base *= texture2D(uTex, vUv).rgb;
  vec3 n = normalize(vNor);
  vec3 toL = uLantern - vWorld;
  float dist = length(toL);
  vec3 l = toL / max(dist, 0.001);
  float atten = uFlicker * 3.1 / (1.0 + dist * dist * 0.95);
  float diff = max(dot(n, l), 0.0);
  vec3 v = normalize(uCam - vWorld);
  vec3 hv = normalize(l + v);
  float spec = pow(max(dot(n, hv), 0.0), 42.0) * uWet * atten * 0.9;
  vec3 moon = vec3(0.030, 0.040, 0.075) * (0.30 + 0.70 * max(n.y, 0.0));
  float ed = length(uExit - vWorld);
  vec3 exitLight = vec3(0.15, 0.9, 0.75) * uExitGlow * 3.2 / (1.0 + ed * ed * 0.8)
                 * (0.3 + 0.7 * max(dot(n, normalize(uExit - vWorld)), 0.0));
  // lightning: a cold blue-white wash from the sky, so anything the
  // flash catches stands out as a black cut-out against it
  vec3 skyDir = normalize(vec3(-0.35, 0.85, -0.40));
  vec3 flashLight = vec3(0.42, 0.50, 0.72) * uFlash
                  * (0.55 + 0.65 * max(dot(n, skyDir), 0.0));
  vec3 col = base * (moon + flashLight + uFlame * diff * atten + exitLight)
           + uFlame * spec
           + base * uEmissive;
  float camDist = length(uCam - vWorld);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
  vec3 fogCol = mix(uFogColor, vec3(0.34, 0.40, 0.56), uFlash * 0.55);
  col = mix(col, fogCol, clamp(fog, 0.0, 1.0));
  // silhouette pass: crush to near-black AFTER fog, so she stays a
  // solid black shape even at corridor distance during the flash
  col = mix(col, vec3(0.003, 0.004, 0.010), clamp(uSilhouette, 0.0, 1.0) * 0.96);
  gl_FragColor = vec4(col, 1.0);
}`;

export const SPRITE_VS = `
attribute vec3 aPos; attribute vec2 aUv;
uniform mat4 uVp;
varying vec2 vUv; varying float vDist;
uniform vec3 uCam;
void main() {
  vUv = aUv;
  vDist = length(uCam - aPos);
  gl_Position = uVp * vec4(aPos, 1.0);
}`;
export const SPRITE_FS = `
precision mediump float;
uniform sampler2D uTex; uniform float uAlpha; uniform vec3 uTint;
uniform vec3 uFogColor; uniform float uFogDensity;
varying vec2 vUv; varying float vDist;
void main() {
  vec4 t = texture2D(uTex, vUv);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
  vec3 col = mix(t.rgb * uTint, uFogColor, clamp(fog, 0.0, 1.0) * 0.85);
  gl_FragColor = vec4(col, t.a * uAlpha);
}`;
