// Lanterndeep procedural textures.
//
// Every surface and sprite in the game is painted here, on offscreen
// canvases, at load time. There are no image files and no downloads: the
// whole game stays a handful of static text files that run offline.
//
// Two families:
//   - Tiling surfaces (stone, floor, rust, wood): painted to wrap, with
//     wrap-aware speckle so seams do not show under the lantern.
//   - Sprites (key, coin, portal, hand, foot, faces...): transparent
//     background, clamp-to-edge, drawn once and billboarded by main.js.
//
// A seeded RNG per texture keeps the art identical on every load, which
// keeps screenshots reproducible.

// ---------------------------------------------------------------- helpers

function upload(gl, canvas, repeat) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}

function paint(gl, size, repeat, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext('2d'), size);
  return upload(gl, canvas, repeat);
}

// Deterministic per-texture random source.
function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Scatter soft dots. With wrap=true each dot is also drawn shifted by one
// tile in every direction, so tiling surfaces have no visible seam.
function speckle(g, S, rand, count, colors, rMax, wrap) {
  for (let i = 0; i < count; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 0.6 + rand() * rMax;
    g.fillStyle = colors[Math.floor(rand() * colors.length)];
    const offsets = wrap
      ? [[0, 0], [-S, 0], [S, 0], [0, -S], [0, S], [-S, -S], [S, S], [-S, S], [S, -S]]
      : [[0, 0]];
    for (const [ox, oy] of offsets) {
      g.beginPath();
      g.arc(x + ox, y + oy, r, 0, Math.PI * 2);
      g.fill();
    }
  }
}

// Vertical rain runs: thin, slightly slanted, brighter at the top.
function rainStreaks(g, S, rand, count, alpha) {
  for (let i = 0; i < count; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const len = 20 + rand() * 90;
    g.strokeStyle = `rgba(150,180,240,${alpha * (0.4 + rand())})`;
    g.lineWidth = 0.8 + rand() * 1.8;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - 2 - rand() * 3, y + len);
    g.stroke();
  }
}

// Dark cracks: short random walks with a pale lip on one side.
function cracks(g, S, rand, count) {
  for (let i = 0; i < count; i++) {
    let x = rand() * S;
    let y = rand() * S;
    const steps = 4 + Math.floor(rand() * 7);
    g.strokeStyle = 'rgba(4,6,16,0.55)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < steps; k++) {
      x += (rand() - 0.5) * 26;
      y += rand() * 18;
      g.lineTo(x, y);
    }
    g.stroke();
  }
}

function radialGlow(g, cx, cy, r, inner, outer) {
  const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(cx - r, cy - r, r * 2, r * 2);
}

// A pale oval face with dark eye sockets and a small mouth. Shared by the
// puddle, wall and ceiling apparitions; each caller distorts it further.
function ghostFace(g, cx, cy, w, h, alpha) {
  g.save();
  g.globalAlpha = alpha;
  const grad = g.createRadialGradient(cx, cy, 2, cx, cy, w);
  grad.addColorStop(0, 'rgba(226,232,238,0.95)');
  grad.addColorStop(0.75, 'rgba(190,198,208,0.55)');
  grad.addColorStop(1, 'rgba(160,170,185,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(cx, cy, w, h, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(6,8,14,0.92)';
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(cx + side * w * 0.36, cy - h * 0.12, w * 0.16, h * 0.2, 0, 0, Math.PI * 2);
    g.fill();
    // tear track running down from each socket
    g.fillRect(cx + side * w * 0.36 - 1.5, cy, 3, h * 0.5);
  }
  g.beginPath();
  g.ellipse(cx, cy + h * 0.48, w * 0.18, h * 0.24, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

// Long black hair strands falling from a centre parting.
function hairCurtain(g, cx, top, width, length, rand, strands) {
  g.lineCap = 'round';
  for (let i = 0; i < strands; i++) {
    const t = strands === 1 ? 0.5 : i / (strands - 1);
    const x0 = cx + (t - 0.5) * width;
    const sway = (rand() - 0.5) * 14;
    g.strokeStyle = `rgba(8,8,12,${0.55 + rand() * 0.45})`;
    g.lineWidth = 1.6 + rand() * 2.6;
    g.beginPath();
    g.moveTo(x0, top);
    g.quadraticCurveTo(x0 + sway, top + length * 0.55, x0 + sway * 1.6, top + length);
    g.stroke();
  }
}

// ---------------------------------------------------------------- surfaces

function stoneTexture(gl) {
  return paint(gl, 256, true, (g, S) => {
    const rand = seeded(1234);
    g.fillStyle = '#232946';
    g.fillRect(0, 0, S, S);
    const bh = S / 4;
    const bw = S / 2;
    for (let row = 0; row < 4; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < 3; col++) {
        const x = col * bw + offset;
        const y = row * bh;
        const tone = 0.8 + rand() * 0.45;
        g.fillStyle = `rgb(${50 * tone | 0},${57 * tone | 0},${94 * tone | 0})`;
        g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        // wet top edge catching lantern light, dark damp foot
        g.fillStyle = 'rgba(205,220,255,0.20)';
        g.fillRect(x + 3, y + 3, bw - 6, 4);
        g.fillStyle = 'rgba(0,0,10,0.45)';
        g.fillRect(x + 3, y + bh - 9, bw - 6, 6);
        // chisel marks
        g.strokeStyle = 'rgba(10,14,34,0.35)';
        for (let k = 0; k < 5; k++) {
          const cx = x + 8 + rand() * (bw - 16);
          const cy = y + 8 + rand() * (bh - 16);
          g.beginPath();
          g.moveTo(cx, cy);
          g.lineTo(cx + 6 + rand() * 10, cy + 2);
          g.stroke();
        }
      }
    }
    speckle(g, S, rand, 1500, ['rgba(0,0,16,0.16)', 'rgba(170,190,255,0.08)', 'rgba(20,26,54,0.3)'], 1.6, true);
    rainStreaks(g, S, rand, 44, 0.1);
    cracks(g, S, rand, 7);
    // moss creeping up from the base of the wall
    for (let i = 0; i < 240; i++) {
      g.fillStyle = `rgba(28,66,44,${0.08 + rand() * 0.18})`;
      g.beginPath();
      g.arc(rand() * S, S - rand() * rand() * 58, 1 + rand() * 3.2, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function floorTexture(gl) {
  return paint(gl, 256, true, (g, S) => {
    const rand = seeded(777);
    g.fillStyle = '#141824';
    g.fillRect(0, 0, S, S);
    // cobbles: jittered grid of rounded stones with wet highlights
    const cell = S / 5;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        const cx = (col + 0.5) * cell + (rand() - 0.5) * 7;
        const cy = (row + 0.5) * cell + (rand() - 0.5) * 7;
        const r = cell * (0.4 + rand() * 0.09);
        const tone = 0.75 + rand() * 0.55;
        const grad = g.createRadialGradient(cx - r * 0.3, cy - r * 0.35, 2, cx, cy, r);
        grad.addColorStop(0, `rgb(${86 * tone | 0},${94 * tone | 0},${118 * tone | 0})`);
        grad.addColorStop(1, `rgb(${30 * tone | 0},${34 * tone | 0},${48 * tone | 0})`);
        g.fillStyle = grad;
        g.beginPath();
        g.ellipse(cx, cy, r, r * 0.82, rand() * 0.6 - 0.3, 0, Math.PI * 2);
        g.fill();
      }
    }
    // standing water sheen in the joints
    speckle(g, S, rand, 500, ['rgba(150,180,240,0.10)', 'rgba(0,0,8,0.25)'], 2.2, true);
    cracks(g, S, rand, 5);
  });
}

function rustTexture(gl) {
  return paint(gl, 256, true, (g, S) => {
    const rand = seeded(4242);
    g.fillStyle = '#3a2c28';
    g.fillRect(0, 0, S, S);
    // corrugated container ribs
    const rib = S / 6;
    for (let i = 0; i < 6; i++) {
      const x = i * rib;
      const grad = g.createLinearGradient(x, 0, x + rib, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.5)');
      grad.addColorStop(0.35, 'rgba(190,150,120,0.20)');
      grad.addColorStop(0.6, 'rgba(90,60,45,0.12)');
      grad.addColorStop(1, 'rgba(0,0,0,0.55)');
      g.fillStyle = grad;
      g.fillRect(x, 0, rib, S);
    }
    // rust blooms
    for (let i = 0; i < 90; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const r = 4 + rand() * 26;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(150,74,34,${0.25 + rand() * 0.4})`);
      grad.addColorStop(1, 'rgba(90,40,20,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    speckle(g, S, rand, 1200, ['rgba(200,110,55,0.25)', 'rgba(20,10,6,0.35)', 'rgba(230,200,170,0.08)'], 1.8, true);
    rainStreaks(g, S, rand, 30, 0.08);
  });
}

function woodTexture(gl) {
  return paint(gl, 256, true, (g, S) => {
    const rand = seeded(99);
    g.fillStyle = '#2e2118';
    g.fillRect(0, 0, S, S);
    const plank = S / 4;
    for (let i = 0; i < 4; i++) {
      const y = i * plank;
      const tone = 0.8 + rand() * 0.45;
      g.fillStyle = `rgb(${74 * tone | 0},${54 * tone | 0},${36 * tone | 0})`;
      g.fillRect(0, y + 2, S, plank - 4);
      // grain lines
      for (let k = 0; k < 16; k++) {
        const gy = y + 4 + rand() * (plank - 8);
        g.strokeStyle = `rgba(30,18,10,${0.2 + rand() * 0.3})`;
        g.lineWidth = 0.8 + rand();
        g.beginPath();
        g.moveTo(0, gy);
        g.bezierCurveTo(S * 0.3, gy + (rand() - 0.5) * 5, S * 0.7, gy + (rand() - 0.5) * 5, S, gy);
        g.stroke();
      }
      // knots
      for (let k = 0; k < 2; k++) {
        const kx = rand() * S;
        const ky = y + plank / 2 + (rand() - 0.5) * plank * 0.5;
        g.strokeStyle = 'rgba(24,14,8,0.7)';
        for (let ring = 5; ring > 0; ring--) {
          g.beginPath();
          g.ellipse(kx, ky, ring * 1.7, ring, 0, 0, Math.PI * 2);
          g.stroke();
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(0, y + plank - 2, S, 3);
    }
    speckle(g, S, rand, 500, ['rgba(0,0,0,0.25)', 'rgba(210,180,140,0.07)'], 1.5, true);
  });
}

// ---------------------------------------------------------------- sprites

function glowTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    radialGlow(g, S / 2, S / 2, S / 2, 'rgba(255,214,150,1)', 'rgba(255,160,60,0)');
  });
}

function keyTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    const cx = S / 2;
    g.strokeStyle = '#e8b64c';
    g.lineCap = 'round';
    // bow (ring)
    g.lineWidth = 9;
    g.beginPath();
    g.arc(cx, 34, 20, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = '#fff0c0';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(cx, 34, 20, Math.PI * 1.05, Math.PI * 1.55);
    g.stroke();
    // shaft
    g.strokeStyle = '#e8b64c';
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(cx, 52);
    g.lineTo(cx, 108);
    g.stroke();
    // teeth
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(cx, 88);
    g.lineTo(cx + 20, 88);
    g.moveTo(cx, 104);
    g.lineTo(cx + 16, 104);
    g.stroke();
    radialGlow(g, cx, 64, 62, 'rgba(255,200,90,0.20)', 'rgba(255,200,90,0)');
  });
}

function coinTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    const cx = S / 2;
    const cy = S / 2;
    radialGlow(g, cx, cy, 62, 'rgba(255,210,100,0.28)', 'rgba(255,210,100,0)');
    const grad = g.createRadialGradient(cx - 14, cy - 16, 4, cx, cy, 44);
    grad.addColorStop(0, '#ffe9a8');
    grad.addColorStop(0.6, '#e8b64c');
    grad.addColorStop(1, '#9a6d1e');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, 42, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(120,80,20,0.8)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(cx, cy, 34, 0, Math.PI * 2);
    g.stroke();
    // square hole, like an old cash coin
    g.fillStyle = 'rgba(60,40,10,0.9)';
    g.fillRect(cx - 9, cy - 9, 18, 18);
    g.strokeStyle = '#7a5514';
    g.strokeRect(cx - 9, cy - 9, 18, 18);
  });
}

function portalTexture(gl) {
  return paint(gl, 256, false, (g, S) => {
    const cx = S / 2;
    // arch of pale light
    const grad = g.createLinearGradient(0, 0, 0, S);
    grad.addColorStop(0, 'rgba(190,255,220,0.95)');
    grad.addColorStop(0.7, 'rgba(90,220,170,0.55)');
    grad.addColorStop(1, 'rgba(40,140,110,0.15)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(cx - 62, S);
    g.lineTo(cx - 62, 96);
    g.quadraticCurveTo(cx - 62, 26, cx, 22);
    g.quadraticCurveTo(cx + 62, 26, cx + 62, 96);
    g.lineTo(cx + 62, S);
    g.closePath();
    g.fill();
    // talisman strip down the middle
    g.fillStyle = '#e8c85a';
    g.fillRect(cx - 13, 30, 26, 120);
    g.strokeStyle = '#a02818';
    g.lineWidth = 2;
    g.strokeRect(cx - 13, 30, 26, 120);
    g.fillStyle = '#a02818';
    g.font = 'bold 20px serif';
    g.textAlign = 'center';
    g.fillText('封', cx, 62);
    g.fillText('印', cx, 92);
    g.fillText('开', cx, 122);
    radialGlow(g, cx, 120, 120, 'rgba(150,255,205,0.30)', 'rgba(150,255,205,0)');
  });
}

function handTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    const rand = seeded(31337);
    g.fillStyle = 'rgba(120,16,16,0.88)';
    // palm
    g.beginPath();
    g.ellipse(64, 84, 27, 32, 0.1, 0, Math.PI * 2);
    g.fill();
    // fingers, uneven lengths, one bent
    const fingers = [
      [38, 30, 9, 46, -0.22],
      [55, 16, 9, 58, -0.06],
      [72, 20, 9, 54, 0.08],
      [88, 34, 8, 42, 0.3],
      [96, 74, 8, 34, 0.9],
    ];
    for (const [x, y, w, len, tilt] of fingers) {
      g.save();
      g.translate(x, y + len);
      g.rotate(tilt);
      g.beginPath();
      g.ellipse(0, -len / 2, w / 2 + 2, len / 2, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // drips
    for (let i = 0; i < 7; i++) {
      const x = 38 + rand() * 54;
      g.fillRect(x, 104, 2.4, 8 + rand() * 16);
    }
    speckle(g, S, rand, 130, ['rgba(90,8,8,0.5)', 'rgba(160,30,24,0.4)'], 2.4, false);
  });
}

function footTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    g.fillStyle = 'rgba(16,20,30,0.85)';
    // sole
    g.beginPath();
    g.ellipse(58, 62, 20, 40, 0.08, 0, Math.PI * 2);
    g.fill();
    // heel
    g.beginPath();
    g.ellipse(56, 108, 15, 13, 0, 0, Math.PI * 2);
    g.fill();
    // toes
    const toes = [[40, 18, 8], [56, 12, 7], [70, 14, 6], [82, 20, 5], [90, 28, 4]];
    for (const [x, y, r] of toes) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // wet sheen
    g.fillStyle = 'rgba(170,200,255,0.16)';
    g.beginPath();
    g.ellipse(50, 52, 10, 26, 0.1, 0, Math.PI * 2);
    g.fill();
  });
}

function scratchTexture(gl) {
  return paint(gl, 256, false, (g, S) => {
    const rand = seeded(666);
    g.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const x0 = 52 + i * 46;
      const lean = 26 + rand() * 20;
      // pale gouge with a dark core
      for (const [width, color] of [[9, 'rgba(200,208,220,0.5)'], [4, 'rgba(30,32,42,0.9)']]) {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(x0, 26 + rand() * 20);
        g.quadraticCurveTo(x0 + lean * 0.4, 128, x0 + lean, 224 - rand() * 26);
        g.stroke();
      }
    }
    speckle(g, S, rand, 160, ['rgba(190,200,215,0.35)', 'rgba(20,22,32,0.4)'], 2, false);
  });
}

function writingTexture(gl) {
  return paint(gl, 256, false, (g, S) => {
    const rand = seeded(2024);
    // damp bloom behind the characters
    radialGlow(g, 128, 128, 118, 'rgba(24,30,48,0.55)', 'rgba(24,30,48,0)');
    g.fillStyle = 'rgba(150,18,18,0.92)';
    g.font = 'bold 92px serif';
    g.textAlign = 'center';
    g.fillText('别', 128, 104);
    g.fillText('回', 128, 202);
    // runs and spatter
    for (let i = 0; i < 12; i++) {
      const x = 66 + rand() * 124;
      const y = 40 + rand() * 170;
      g.fillRect(x, y, 2.6, 12 + rand() * 42);
    }
    speckle(g, S, rand, 200, ['rgba(140,16,16,0.5)', 'rgba(90,8,8,0.45)'], 2.2, false);
  });
}

function puddleFaceTexture(gl) {
  return paint(gl, 256, false, (g, S) => {
    const rand = seeded(5150);
    // dark water disc
    const grad = g.createRadialGradient(128, 128, 8, 128, 128, 122);
    grad.addColorStop(0, 'rgba(26,36,58,0.92)');
    grad.addColorStop(0.85, 'rgba(14,20,36,0.75)');
    grad.addColorStop(1, 'rgba(10,14,26,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(128, 128, 122, 96, 0, 0, Math.PI * 2);
    g.fill();
    ghostFace(g, 128, 126, 46, 62, 0.8);
    hairCurtain(g, 128, 66, 96, 108, rand, 26);
    // ripple rings breaking the reflection
    g.strokeStyle = 'rgba(170,200,245,0.35)';
    for (let i = 0; i < 5; i++) {
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(128, 132, 26 + i * 20, (26 + i * 20) * 0.72, 0, 0, Math.PI * 2);
      g.stroke();
    }
  });
}

function paperMoneyTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    const rand = seeded(888);
    g.save();
    g.translate(64, 64);
    g.rotate(-0.12);
    // joss paper sheet, gold foil centre
    g.fillStyle = '#d8c9a0';
    g.fillRect(-46, -34, 92, 68);
    g.strokeStyle = 'rgba(120,90,40,0.8)';
    g.strokeRect(-46, -34, 92, 68);
    const grad = g.createRadialGradient(0, 0, 2, 0, 0, 30);
    grad.addColorStop(0, '#f4dc8a');
    grad.addColorStop(1, '#c09a34');
    g.fillStyle = grad;
    g.fillRect(-24, -20, 48, 40);
    g.fillStyle = 'rgba(140,30,20,0.85)';
    g.font = 'bold 22px serif';
    g.textAlign = 'center';
    g.fillText('冥', 0, 8);
    // scorch creeping from one corner
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(30,20,12,${0.25 + rand() * 0.5})`;
      g.beginPath();
      g.arc(46 - rand() * rand() * 44, 34 - rand() * rand() * 32, 1 + rand() * 4, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  });
}

function wallFaceTexture(gl) {
  return paint(gl, 256, false, (g, S) => {
    const rand = seeded(1717);
    // bulge shading: lit crown, dark under-chin
    radialGlow(g, 128, 108, 116, 'rgba(120,132,160,0.5)', 'rgba(20,24,40,0)');
    ghostFace(g, 128, 124, 58, 80, 0.9);
    hairCurtain(g, 128, 44, 128, 150, rand, 34);
    cracks(g, S, rand, 9);
    speckle(g, S, rand, 300, ['rgba(0,0,14,0.3)', 'rgba(190,205,235,0.14)'], 2, false);
  });
}

function ceilFaceTexture(gl) {
  return paint(gl, 256, false, (g, S) => {
    const rand = seeded(2323);
    g.save();
    g.translate(128, 128);
    g.rotate(Math.PI); // she hangs upside down
    g.translate(-128, -128);
    ghostFace(g, 128, 118, 54, 76, 0.92);
    hairCurtain(g, 128, 42, 124, 168, rand, 38);
    g.restore();
    // drips falling toward the viewer
    for (let i = 0; i < 9; i++) {
      const x = 52 + rand() * 152;
      g.fillStyle = 'rgba(160,190,235,0.5)';
      g.fillRect(x, 196 + rand() * 30, 2.2, 10 + rand() * 22);
    }
  });
}

function shoesTexture(gl) {
  return paint(gl, 256, false, (g, S) => {
    const rand = seeded(60606);
    function shoe(cx, cy, tilt) {
      g.save();
      g.translate(cx, cy);
      g.rotate(tilt);
      // sole shadow
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.beginPath();
      g.ellipse(3, 8, 34, 74, 0, 0, Math.PI * 2);
      g.fill();
      // red silk body, pointed toe up
      const grad = g.createLinearGradient(0, -78, 0, 74);
      grad.addColorStop(0, '#c22430');
      grad.addColorStop(0.55, '#8e1420');
      grad.addColorStop(1, '#5c0c14');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, -80);
      g.quadraticCurveTo(34, -44, 30, 18);
      g.quadraticCurveTo(28, 66, 0, 74);
      g.quadraticCurveTo(-28, 66, -30, 18);
      g.quadraticCurveTo(-34, -44, 0, -80);
      g.fill();
      // dark opening where a foot should be
      g.fillStyle = '#160608';
      g.beginPath();
      g.ellipse(0, 30, 17, 34, 0, 0, Math.PI * 2);
      g.fill();
      // gold embroidery
      g.strokeStyle = 'rgba(232,196,96,0.9)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.ellipse(0, -34, 15, 22, 0, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(-16, 58);
      g.quadraticCurveTo(0, 46, 16, 58);
      g.stroke();
      g.restore();
    }
    shoe(84, 132, -0.1);
    shoe(172, 124, 0.13);
    speckle(g, S, rand, 120, ['rgba(160,190,240,0.16)'], 1.8, false);
  });
}

function effigyBodyTexture(gl) {
  return paint(gl, 256, false, (g, S) => {
    const rand = seeded(9090);
    // paper robe, pale and matte, darker at the hem
    const grad = g.createLinearGradient(0, 0, 0, S);
    grad.addColorStop(0, '#cfc4ae');
    grad.addColorStop(0.7, '#a99c82');
    grad.addColorStop(1, '#6f6350');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(88, 6);
    g.lineTo(168, 6);
    g.lineTo(196, S);
    g.lineTo(60, S);
    g.closePath();
    g.fill();
    // cross collar
    g.strokeStyle = 'rgba(90,74,52,0.9)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(96, 8);
    g.lineTo(140, 74);
    g.lineTo(178, 44);
    g.stroke();
    // sash
    g.fillStyle = '#7e1c22';
    g.fillRect(76, 128, 104, 17);
    g.fillStyle = 'rgba(232,196,96,0.85)';
    g.fillRect(76, 134, 104, 3);
    // paper seams and rain spots
    g.strokeStyle = 'rgba(90,78,58,0.4)';
    g.lineWidth = 1.4;
    for (let i = 0; i < 6; i++) {
      const x = 76 + i * 20;
      g.beginPath();
      g.moveTo(x, 20);
      g.lineTo(x - 8 + rand() * 16, S);
      g.stroke();
    }
    speckle(g, S, rand, 420, ['rgba(70,58,40,0.28)', 'rgba(240,234,216,0.2)'], 2.4, false);
    rainStreaks(g, S, rand, 18, 0.07);
  });
}

function effigyHeadBackTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    const rand = seeded(1212);
    // back of a paper head: hair mass, bun, no face at all
    const grad = g.createRadialGradient(64, 52, 6, 64, 66, 58);
    grad.addColorStop(0, '#2c2c34');
    grad.addColorStop(1, '#0c0c12');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(64, 68, 42, 52, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(64, 16, 17, 0, Math.PI * 2);
    g.fill();
    hairCurtain(g, 64, 18, 74, 104, rand, 30);
    // jade hairpin through the bun
    g.strokeStyle = '#7fc8a8';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(38, 10);
    g.lineTo(92, 24);
    g.stroke();
    g.fillStyle = '#a8e0c4';
    g.beginPath();
    g.arc(94, 25, 5, 0, Math.PI * 2);
    g.fill();
  });
}

function effigyHeadFaceTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    const rand = seeded(3434);
    // painted paper face: white ground, rouge, ink features
    const grad = g.createRadialGradient(64, 56, 6, 64, 66, 58);
    grad.addColorStop(0, '#f2ead8');
    grad.addColorStop(1, '#c9bda2');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(64, 68, 42, 52, 0, 0, Math.PI * 2);
    g.fill();
    hairCurtain(g, 64, 14, 82, 66, rand, 24);
    // rouge discs
    for (const side of [-1, 1]) {
      radialGlow(g, 64 + side * 24, 82, 15, 'rgba(200,60,60,0.55)', 'rgba(200,60,60,0)');
    }
    // ink eyes: two filled dots, brows arched high
    g.fillStyle = '#14141a';
    for (const side of [-1, 1]) {
      g.beginPath();
      g.ellipse(64 + side * 16, 62, 4.6, 6.4, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#14141a';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(64 + side * 16, 56, 11, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
    }
    // small red mouth, painted slightly too wide
    g.fillStyle = '#b01e28';
    g.beginPath();
    g.ellipse(64, 94, 11, 5, 0, 0, Math.PI * 2);
    g.fill();
    speckle(g, S, rand, 90, ['rgba(90,74,52,0.3)'], 1.8, false);
  });
}

function rippleTexture(gl) {
  return paint(gl, 128, false, (g, S) => {
    g.strokeStyle = 'rgba(180,205,250,0.8)';
    for (let i = 0; i < 4; i++) {
      g.lineWidth = 2.4 - i * 0.4;
      g.globalAlpha = 0.85 - i * 0.18;
      g.beginPath();
      g.ellipse(64, 64, 12 + i * 14, (12 + i * 14) * 0.66, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.globalAlpha = 1;
  });
}

// ---------------------------------------------------------------- entry

export function makeTextures(gl) {
  return {
    stone: stoneTexture(gl),
    floor: floorTexture(gl),
    rust: rustTexture(gl),
    wood: woodTexture(gl),
    glow: glowTexture(gl),
    key: keyTexture(gl),
    coin: coinTexture(gl),
    portal: portalTexture(gl),
    hand: handTexture(gl),
    foot: footTexture(gl),
    scratch: scratchTexture(gl),
    writing: writingTexture(gl),
    puddleFace: puddleFaceTexture(gl),
    paperMoney: paperMoneyTexture(gl),
    wallFace: wallFaceTexture(gl),
    ceilFace: ceilFaceTexture(gl),
    shoes: shoesTexture(gl),
    effigyBody: effigyBodyTexture(gl),
    effigyHeadBack: effigyHeadBackTexture(gl),
    effigyHeadFace: effigyHeadFaceTexture(gl),
    ripple: rippleTexture(gl),
  };
}
