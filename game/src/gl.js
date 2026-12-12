// gl.js — the tiny WebGL1 toolkit Lanterndeep is built on.
// Everything here is hand-rolled: shader compilation with uniform
// discovery, column-major 4x4 matrices, and a CPU geometry builder
// that emits interleaved position/normal/colour/uv triangles.
// No libraries, no assets, nothing fetched over the network.

// ------------------------------------------------------------------
// Shader programs
// ------------------------------------------------------------------

// Compile one shader stage; on failure we keep the info log in the
// console so a broken edit is debuggable from the browser alone.
function stage(gl, kind, source) {
  const sh = gl.createShader(kind);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error('shader compile failed:', gl.getShaderInfoLog(sh));
    console.error(source);
  }
  return sh;
}

// Link a vertex/fragment pair and harvest every uniform location by
// scanning the sources, so callers write prog.u.uMvp instead of
// repeating getUniformLocation boilerplate for each program.
export function compileProgram(gl, vsSrc, fsSrc) {
  const prog = gl.createProgram();
  gl.attachShader(prog, stage(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(prog, stage(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error('program link failed:', gl.getProgramInfoLog(prog));
  }
  const uniforms = {};
  const seen = new Set();
  const pattern = /uniform\s+\w+\s+(\w+)\s*;/g;
  for (const src of [vsSrc, fsSrc]) {
    let hit;
    while ((hit = pattern.exec(src)) !== null) {
      const name = hit[1];
      if (seen.has(name)) continue;
      seen.add(name);
      uniforms[name] = gl.getUniformLocation(prog, name);
    }
  }
  return { prog, u: uniforms };
}

// ------------------------------------------------------------------
// Matrices (column-major, matching uniformMatrix4fv transpose
// false). Angles are radians; yaw turns around Y, pitch around X,
// roll around Z, applied yaw-then-pitch-then-roll for models.
// ------------------------------------------------------------------

function blank() {
  return new Float32Array(16);
}

export const M = {
  ident() {
    const m = blank();
    m[0] = 1; m[5] = 1; m[10] = 1; m[15] = 1;
    return m;
  },

  // out = a * b, so b's transform happens first in model space.
  mul(a, b) {
    const o = blank();
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
        o[col * 4 + row] = sum;
      }
    }
    return o;
  },

  translate(x, y, z) {
    const m = M.ident();
    m[12] = x; m[13] = y; m[14] = z;
    return m;
  },

  rotY(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const m = M.ident();
    m[0] = c; m[2] = -s;
    m[8] = s; m[10] = c;
    return m;
  },

  rotX(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const m = M.ident();
    m[5] = c; m[6] = s;
    m[9] = -s; m[10] = c;
    return m;
  },

  rotZ(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const m = M.ident();
    m[0] = c; m[1] = s;
    m[4] = -s; m[5] = c;
    return m;
  },

  scale(s) {
    const m = M.ident();
    m[0] = s; m[5] = s; m[10] = s;
    return m;
  },

  // Place a model: uniform scale, roll, pitch, yaw, then move.
  // Yaw zero leaves the model's +Z face pointing at +Z world;
  // positive yaw swings that face toward +X.
  compose(x, y, z, yaw = 0, pitch = 0, roll = 0, s = 1) {
    let m = M.translate(x, y, z);
    if (yaw) m = M.mul(m, M.rotY(yaw));
    if (pitch) m = M.mul(m, M.rotX(pitch));
    if (roll) m = M.mul(m, M.rotZ(roll));
    if (s !== 1) m = M.mul(m, M.scale(s));
    return m;
  },

  perspective(fovY, aspect, near, far) {
    const f = 1 / Math.tan(fovY / 2);
    const m = blank();
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  },

  // Camera matrix. The game passes yaw already offset by PI, so
  // view forward for argument a is (-sin a, sin pitch, -cos a):
  // at a = PI the camera looks down +Z, matching heading zero.
  view(x, y, z, yaw, pitch = 0, roll = 0) {
    const cp = Math.cos(pitch);
    const fwd = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    let right = cross(fwd, [0, 1, 0]);
    const rl = Math.hypot(right[0], right[1], right[2]) || 1;
    right = [right[0] / rl, right[1] / rl, right[2] / rl];
    let up = cross(right, fwd);
    if (roll) {
      const c = Math.cos(roll), s = Math.sin(roll);
      const r2 = [
        right[0] * c + up[0] * s,
        right[1] * c + up[1] * s,
        right[2] * c + up[2] * s,
      ];
      const u2 = [
        up[0] * c - right[0] * s,
        up[1] * c - right[1] * s,
        up[2] * c - right[2] * s,
      ];
      right = r2; up = u2;
    }
    const m = M.ident();
    m[0] = right[0]; m[4] = right[1]; m[8] = right[2];
    m[1] = up[0]; m[5] = up[1]; m[9] = up[2];
    m[2] = -fwd[0]; m[6] = -fwd[1]; m[10] = -fwd[2];
    m[12] = -(right[0] * x + right[1] * y + right[2] * z);
    m[13] = -(up[0] * x + up[1] * y + up[2] * z);
    m[14] = fwd[0] * x + fwd[1] * y + fwd[2] * z;
    return m;
  },
};

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function xformPoint(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

function xformDir(m, d) {
  const v = [
    m[0] * d[0] + m[4] * d[1] + m[8] * d[2],
    m[1] * d[0] + m[5] * d[1] + m[9] * d[2],
    m[2] * d[0] + m[6] * d[1] + m[10] * d[2],
  ];
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

// ------------------------------------------------------------------
// Geometry builder. Vertices interleave as
//   position(3) normal(3) colour(3) uv(2)  = 11 floats.
// Shapes append triangles in local space; an optional matrix
// bakes a transform into vertices (hair strands, arms, teeth).
// ------------------------------------------------------------------

const STRIDE = 11;

export class Geo {
  constructor() {
    this.data = [];
  }

  vert(p, n, colour, u, v) {
    this.data.push(
      p[0], p[1], p[2],
      n[0], n[1], n[2],
      colour[0], colour[1], colour[2],
      u, v,
    );
  }

  tri(a, b, c, n, colour, uvs) {
    const uv = uvs || [[0, 0], [1, 0], [0, 1]];
    this.vert(a, n, colour, uv[0][0], uv[0][1]);
    this.vert(b, n, colour, uv[1][0], uv[1][1]);
    this.vert(c, n, colour, uv[2][0], uv[2][1]);
  }

  quad(a, b, c, d, n, colour, uvScale = 1) {
    const s = uvScale;
    this.tri(a, b, c, n, colour, [[0, 0], [s, 0], [s, s]]);
    this.tri(a, c, d, n, colour, [[0, 0], [s, s], [0, s]]);
  }

  // Axis-aligned box centred at (cx,cy,cz) with full sizes.
  box(cx, cy, cz, sx, sy, sz, colour, uvScale = 1) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2;
    const y0 = cy - sy / 2, y1 = cy + sy / 2;
    const z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
      [0, 0, 1], colour, uvScale);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0],
      [0, 0, -1], colour, uvScale);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1],
      [1, 0, 0], colour, uvScale);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0],
      [-1, 0, 0], colour, uvScale);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0],
      [0, 1, 0], colour, uvScale);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [0, -1, 0], colour, uvScale);
    return this;
  }

  // Vertical tapered tube: rBot at bottom rim, rTop at top rim,
  // height h centred on cy. Optional matrix; caps=false opens it.
  cylinder(cx, cy, cz, rTop, rBot, h, colour, seg = 10, matrix = null, caps = true) {
    const yBot = cy - h / 2, yTop = cy + h / 2;
    const ring = (y, r, i) => {
      const a = (i / seg) * Math.PI * 2;
      return [cx + Math.sin(a) * r, y, cz + Math.cos(a) * r];
    };
    const emit = (a, b, c, n, uvs) => {
      if (matrix) {
        this.tri(xformPoint(matrix, a), xformPoint(matrix, b),
          xformPoint(matrix, c), xformDir(matrix, n), colour, uvs);
      } else {
        this.tri(a, b, c, n, colour, uvs);
      }
    };
    for (let i = 0; i < seg; i++) {
      const b0 = ring(yBot, rBot, i), b1 = ring(yBot, rBot, i + 1);
      const t0 = ring(yTop, rTop, i), t1 = ring(yTop, rTop, i + 1);
      const aMid = ((i + 0.5) / seg) * Math.PI * 2;
      const n = [Math.sin(aMid), 0, Math.cos(aMid)];
      const u0 = i / seg, u1 = (i + 1) / seg;
      emit(b0, b1, t1, n, [[u0, 0], [u1, 0], [u1, 1]]);
      emit(b0, t1, t0, n, [[u0, 0], [u1, 1], [u0, 1]]);
      if (caps) {
        emit([cx, yTop, cz], t0, t1, [0, 1, 0], [[0.5, 0.5], [u0, 1], [u1, 1]]);
        emit([cx, yBot, cz], b1, b0, [0, -1, 0], [[0.5, 0.5], [u1, 0], [u0, 0]]);
      }
    }
    return this;
  }

  // Ellipsoid: radius r, vertical squash/stretch via yScale.
  sphere(cx, cy, cz, r, colour, seg = 12, rings = 8, yScale = 1) {
    const point = (i, j) => {
      const theta = (i / seg) * Math.PI * 2;
      const phi = (j / rings) * Math.PI;
      const sp = Math.sin(phi);
      return [
        cx + Math.sin(theta) * sp * r,
        cy + Math.cos(phi) * r * yScale,
        cz + Math.cos(theta) * sp * r,
      ];
    };
    const normalAt = (p) => {
      const v = [(p[0] - cx) / (r || 1),
        (p[1] - cy) / ((r * yScale) || 1),
        (p[2] - cz) / (r || 1)];
      const len = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / len, v[1] / len, v[2] / len];
    };
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        const a = point(i, j), b = point(i + 1, j);
        const c = point(i + 1, j + 1), d = point(i, j + 1);
        const u0 = i / seg, u1 = (i + 1) / seg;
        const v0 = j / rings, v1 = (j + 1) / rings;
        this.vert(a, normalAt(a), colour, u0, v0);
        this.vert(b, normalAt(b), colour, u1, v0);
        this.vert(c, normalAt(c), colour, u1, v1);
        this.vert(a, normalAt(a), colour, u0, v0);
        this.vert(c, normalAt(c), colour, u1, v1);
        this.vert(d, normalAt(d), colour, u0, v1);
      }
    }
    return this;
  }

  // Flat ring in the XZ plane: sash, collar, halo.
  torus(cx, cy, cz, ringR, tubeR, colour, seg = 16, tubeSeg = 8) {
    const point = (i, j) => {
      const a = (i / seg) * Math.PI * 2;
      const b = (j / tubeSeg) * Math.PI * 2;
      const rr = ringR + Math.cos(b) * tubeR;
      return [
        cx + Math.sin(a) * rr,
        cy + Math.sin(b) * tubeR,
        cz + Math.cos(a) * rr,
      ];
    };
    const normalAt = (i, j) => {
      const a = (i / seg) * Math.PI * 2;
      const b = (j / tubeSeg) * Math.PI * 2;
      return [Math.sin(a) * Math.cos(b), Math.sin(b),
        Math.cos(a) * Math.cos(b)];
    };
    for (let i = 0; i < seg; i++) {
      for (let j = 0; j < tubeSeg; j++) {
        const a = point(i, j), b = point(i + 1, j);
        const c = point(i + 1, j + 1), d = point(i, j + 1);
        this.vert(a, normalAt(i, j), colour, i / seg, j / tubeSeg);
        this.vert(b, normalAt(i + 1, j), colour, (i + 1) / seg, j / tubeSeg);
        this.vert(c, normalAt(i + 1, j + 1), colour,
          (i + 1) / seg, (j + 1) / tubeSeg);
        this.vert(a, normalAt(i, j), colour, i / seg, j / tubeSeg);
        this.vert(c, normalAt(i + 1, j + 1), colour,
          (i + 1) / seg, (j + 1) / tubeSeg);
        this.vert(d, normalAt(i, j + 1), colour, i / seg, (j + 1) / tubeSeg);
      }
    }
    return this;
  }

  build(gl) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER,
      new Float32Array(this.data), gl.STATIC_DRAW);
    return { buf, count: this.data.length / STRIDE };
  }
}

export function bindMesh(gl, prog, mesh) {
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
  const bytes = STRIDE * 4;
  const wire = (name, size, offsetFloats) => {
    const loc = gl.getAttribLocation(prog, name);
    if (loc < 0) return;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false,
      bytes, offsetFloats * 4);
  };
  wire('aPos', 3, 0);
  wire('aNorm', 3, 3);
  wire('aColor', 3, 6);
  wire('aUv', 2, 9);
}

// Lit shader: flickering lantern point light, faint exit glow,
// wet specular sheen, lightning flash, silhouette mode for the
// Warden in a flash, exponential fog swallowing distance.
export const LIT_VS = `
attribute vec3 aPos;
attribute vec3 aNorm;
attribute vec3 aColor;
attribute vec2 aUv;
uniform mat4 uMvp;
uniform mat4 uModel;
varying vec3 vWorld;
varying vec3 vNorm;
varying vec3 vColor;
varying vec2 vUv;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNorm = normalize(mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz) * aNorm);
  vColor = aColor;
  vUv = aUv;
  gl_Position = uMvp * vec4(aPos, 1.0);
}
`;

export const LIT_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform float uUseTex;
uniform vec3 uCam;
uniform vec3 uLantern;
uniform float uFlicker;
uniform vec3 uFlame;
uniform vec3 uExit;
uniform float uExitGlow;
uniform float uEmissive;
uniform float uWet;
uniform float uFlash;
uniform float uSilhouette;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vWorld;
varying vec3 vNorm;
varying vec3 vColor;
varying vec2 vUv;
void main() {
  vec3 albedo = vColor;
  if (uUseTex > 0.5) albedo *= texture2D(uTex, vUv).rgb;
  vec3 n = normalize(vNorm);
  vec3 toLantern = uLantern - vWorld;
  float lanternDist = length(toLantern);
  vec3 ldir = toLantern / max(lanternDist, 0.001);
  float diffuse = max(dot(n, ldir), 0.0);
  float falloff = uFlicker / (1.0 + 0.16 * lanternDist * lanternDist);
  vec3 lit = albedo * (0.035 + diffuse * falloff) * uFlame;
  vec3 viewDir = normalize(uCam - vWorld);
  vec3 halfVec = normalize(ldir + viewDir);
  float spec = pow(max(dot(n, halfVec), 0.0), 42.0);
  lit += uFlame * spec * uWet * falloff * 0.55;
  float exitDist = length(uExit - vWorld);
  float exitFall = uExitGlow / (1.0 + 0.30 * exitDist * exitDist);
  lit += albedo * vec3(0.25, 0.85, 0.45) * exitFall * 0.8;
  lit += albedo * vec3(0.55, 0.62, 0.85) * uFlash
    * (0.35 + 0.65 * max(n.y, 0.0));
  lit += albedo * uEmissive;
  lit = mix(lit, vec3(0.0), uSilhouette * 0.92);
  float camDist = length(uCam - vWorld);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
  vec3 colour = mix(lit, uFogColor, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(colour, 1.0);
}
`;

// Sprite shader: textured quads (rain, paper slips, puddle faces)
// sharing the same fog so they drown in it at distance.
export const SPRITE_VS = `
attribute vec3 aPos;
attribute vec2 aUv;
uniform mat4 uVp;
uniform vec3 uCam;
varying vec2 vUv;
varying float vDist;
void main() {
  vUv = aUv;
  vDist = length(uCam - aPos);
  gl_Position = uVp * vec4(aPos, 1.0);
}
`;

export const SPRITE_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
uniform vec3 uTint;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec2 vUv;
varying float vDist;
void main() {
  vec4 tex = texture2D(uTex, vUv);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
  vec3 colour = mix(tex.rgb * uTint, uFogColor, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(colour, tex.a * uAlpha * (1.0 - fog * 0.85));
}
`;
