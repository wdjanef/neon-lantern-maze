// Procedural canvas textures: wet stone, cobbled dock floor, rusted
// container metal, and sprite art (key / coin / portal / glow). All
// generated in code at load — zero image assets, zero network.

function canvasTex(gl, size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function speckle(g, S, rand, n, colors, rMax) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(rand() * colors.length)];
    const r = 1 + rand() * rMax;
    g.beginPath(); g.arc(rand() * S, rand() * S, r, 0, 7); g.fill();
  }
}

export function makeTextures(gl) {
  const stone = canvasTex(gl, 256, (g, S) => {
    const rand = rng(1234);
    g.fillStyle = '#39406b'; g.fillRect(0, 0, S, S);
    const bh = S / 4, bw = S / 2;
    for (let row = 0; row < 4; row++) {
      const off = (row % 2) * bw / 2;
      for (let col = -1; col < 3; col++) {
        const x = col * bw + off, y = row * bh;
        const tone = 0.82 + rand() * 0.4;
        g.fillStyle = `rgb(${52*tone|0},${58*tone|0},${96*tone|0})`;
        g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        g.fillStyle = 'rgba(200,215,255,0.20)';
        g.fillRect(x + 3, y + 3, bw - 6, 4); // wet top edge catching light
        g.fillStyle = 'rgba(0,0,10,0.45)';
        g.fillRect(x + 3, y + bh - 8, bw - 6, 5);
      }
    }
    speckle(g, S, rand, 1600, ['rgba(0,0,16,0.16)', 'rgba(170,190,255,0.08)', 'rgba(20,26,54,0.32)'], 1.6);
    // rain streaks running down the stone
    for (let i = 0; i < 46; i++) {
      const x = rand() * S, y = rand() * S, l = 24 + rand() * 90;
      g.strokeStyle = `rgba(150,180,240,${0.05 + rand() * 0.12})`;
      g.lineWidth = 1 + rand() * 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 3, y + l); g.stroke();
    }
    // moss creeping from the bottom
    for (let i = 0; i < 220; i++) {
      g.fillStyle = `rgba(28,66,44,${0.08 + rand() * 0.18})`;
      g.beginPath(); g.arc(rand() * S, S - rand() * rand() * 56, 1 + rand() * 3.2, 0, 7); g.fill();
    }
  });

  const floor = canvasTex(gl, 256, (g, S) => {
    const rand = rng(777);
    g.fillStyle = '#1c2138'; g.fillRect(0, 0, S, S);
    const n = 4, cell = S / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const tone = 0.8 + rand() * 0.5;
      g.fillStyle = `rgb(${34*tone|0},${40*tone|0},${66*tone|0})`;
      g.beginPath();
      g.roundRect(x * cell + 3, y * cell + 3, cell - 6, cell - 6, 12);
      g.fill();
      g.strokeStyle = 'rgba(190,210,255,0.16)'; g.lineWidth = 2;
      g.beginPath(); g.arc(x * cell + cell/2, y * cell + cell/2, cell * 0.34, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
    }
    speckle(g, S, rand, 700, ['rgba(0,0,12,0.3)', 'rgba(160,185,255,0.10)'], 2.5);
    // puddles: pale mirror blobs the lantern specular will light up
    for (let i = 0; i < 7; i++) {
      const x = rand() * S, y = rand() * S, r = 16 + rand() * 34;
      const grad = g.createRadialGradient(x, y, 2, x, y, r);
      grad.addColorStop(0, 'rgba(150,190,255,0.34)');
      grad.addColorStop(1, 'rgba(90,120,200,0)');
      g.fillStyle = grad;
      g.beginPath(); g.ellipse(x, y, r, r * 0.55, rand(), 0, 7); g.fill();
    }
  });

  const rust = canvasTex(gl, 256, (g, S) => {
    const rand = rng(4242);
    g.fillStyle = '#5a3a30'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 8; i++) { // corrugated container ribs
      const x = i * S / 8;
      const grad = g.createLinearGradient(x, 0, x + S / 8, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.45)');
      grad.addColorStop(0.45, 'rgba(255,220,190,0.20)');
      grad.addColorStop(1, 'rgba(0,0,0,0.45)');
      g.fillStyle = grad; g.fillRect(x, 0, S / 8, S);
    }
    speckle(g, S, rand, 1100, ['rgba(122,58,28,0.5)', 'rgba(70,34,20,0.55)', 'rgba(190,110,60,0.35)', 'rgba(30,18,14,0.5)'], 4);
    for (let i = 0; i < 30; i++) { // rust weep streaks
      const x = rand() * S;
      g.strokeStyle = `rgba(96,44,22,${0.2 + rand() * 0.35})`;
      g.lineWidth = 2 + rand() * 5;
      g.beginPath(); g.moveTo(x, rand() * S * 0.4); g.lineTo(x, S); g.stroke();
    }
  });

  const wood = canvasTex(gl, 128, (g, S) => {
    const rand = rng(99);
    g.fillStyle = '#6b4a2c'; g.fillRect(0, 0, S, S);
    for (let p = 0; p < 4; p++) {
      g.fillStyle = `rgba(${40+rand()*40|0},${24+rand()*26|0},10,0.35)`;
      g.fillRect(0, p * S / 4, S, S / 4 - 3);
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, (p + 1) * S / 4 - 3, S, 3);
    }
    speckle(g, S, rand, 260, ['rgba(0,0,0,0.25)', 'rgba(230,190,140,0.14)'], 2);
  });

  const glow = canvasTex(gl, 128, (g, S) => {
    const grad = g.createRadialGradient(S/2, S/2, 2, S/2, S/2, S/2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, S, S);
  }, false);

  const key = canvasTex(gl, 128, (g, S) => {
    g.clearRect(0, 0, S, S);
    g.translate(S/2, S/2); g.rotate(-0.6);
    g.strokeStyle = '#ffd34d'; g.lineWidth = 11; g.lineCap = 'round';
    g.shadowColor = 'rgba(255,180,40,0.9)'; g.shadowBlur = 14;
    g.beginPath(); g.arc(-26, 0, 20, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(-6, 0); g.lineTo(44, 0); g.stroke();
    g.beginPath(); g.moveTo(28, 0); g.lineTo(28, 20); g.stroke();
    g.beginPath(); g.moveTo(44, 0); g.lineTo(44, 26); g.stroke();
  }, false);

  const coin = canvasTex(gl, 128, (g, S) => {
    g.clearRect(0, 0, S, S);
    const grad = g.createRadialGradient(S/2 - 12, S/2 - 14, 6, S/2, S/2, 46);
    grad.addColorStop(0, '#fff3b0'); grad.addColorStop(0.7, '#ffd34d'); grad.addColorStop(1, '#b8860b');
    g.fillStyle = grad; g.shadowColor = 'rgba(255,200,60,0.8)'; g.shadowBlur = 12;
    g.beginPath(); g.arc(S/2, S/2, 44, 0, 7); g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = '#8a5a00'; g.lineWidth = 5;
    g.beginPath(); g.arc(S/2, S/2, 34, 0, 7); g.stroke();
    g.fillStyle = '#8a5a00'; g.font = 'bold 44px Georgia';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('¢', S/2, S/2 + 2);
  }, false);

  const portal = canvasTex(gl, 256, (g, S) => {
    // not a sci-fi ring: a paper door sealed with talismans, black
    // behind it, dried-blood ink. Open = the seals burn amber.
    g.clearRect(0, 0, S, S);
    const grad = g.createRadialGradient(S/2, S/2, 4, S/2, S/2, S/2);
    grad.addColorStop(0, 'rgba(8,4,4,0.97)');
    grad.addColorStop(0.55, 'rgba(38,10,8,0.92)');
    grad.addColorStop(0.85, 'rgba(96,26,14,0.55)');
    grad.addColorStop(1, 'rgba(60,12,8,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(S/2, S/2, S/2, 0, 7); g.fill();
    g.strokeStyle = 'rgba(150,42,24,0.85)';
    for (let i = 0; i < 3; i++) { // ink rings, hand-drawn wobble
      g.lineWidth = 4 - i;
      g.beginPath();
      for (let a = 0; a <= 64; a++) {
        const th = a / 64 * Math.PI * 2, r = 52 + i * 30 + Math.sin(th * 5 + i * 2) * 3;
        const x = S/2 + Math.cos(th) * r, y = S/2 + Math.sin(th) * r;
        a ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 6; i++) { // talisman strips around the rim
      const th = i / 6 * Math.PI * 2 + 0.4;
      g.save();
      g.translate(S/2 + Math.cos(th) * 104, S/2 + Math.sin(th) * 104);
      g.rotate(th + Math.PI / 2);
      g.fillStyle = 'rgba(196,152,52,0.92)'; g.fillRect(-9, -26, 18, 52);
      g.fillStyle = 'rgba(120,16,12,0.95)';
      for (let j = 0; j < 4; j++) g.fillRect(j % 2 ? 1 : -6, -20 + j * 12, 6, 3);
      g.restore();
    }
  }, false);

  const hand = canvasTex(gl, 128, (g, S) => {
    g.clearRect(0, 0, S, S);
    g.translate(S/2, S/2); g.rotate(Math.PI); g.translate(-S/2, -S/2); // sprite UVs flip Y
    g.fillStyle = 'rgba(96,6,11,0.88)';
    g.shadowColor = 'rgba(80,0,6,0.9)'; g.shadowBlur = 5;
    g.beginPath(); g.ellipse(S/2, S*0.62, 24, 30, 0.12, 0, 7); g.fill();
    const fingers = [[-34,0.30,9,34,-0.35],[-17,0.18,9,44,-0.14],[1,0.14,9,48,0.02],[19,0.20,8,40,0.18],[35,0.36,8,28,0.55]];
    for (const [dx, y, w, len, rot] of fingers) {
      g.save(); g.translate(S/2 + dx, S*y + len/2); g.rotate(rot);
      g.beginPath(); g.ellipse(0, 0, w/2, len/2, 0, 0, 7); g.fill(); g.restore();
    }
    g.shadowBlur = 0; g.fillStyle = 'rgba(90,4,10,0.75)';
    for (const [x, len] of [[46,26],[62,38],[78,20]]) g.fillRect(x, S*0.82, 4, len);
  }, false);

  // a bare wet footprint, toes at the top of the canvas: too long,
  // too narrow, and the toes are not quite where toes should be
  const foot = canvasTex(gl, 128, (g, S) => {
    g.clearRect(0, 0, S, S);
    g.fillStyle = 'rgba(36,3,6,0.94)';
    g.shadowColor = 'rgba(40,0,4,0.95)'; g.shadowBlur = 6;
    // sole: ball of the foot tapering to a dragged heel smear
    g.beginPath();
    g.ellipse(S * 0.50, S * 0.40, 27, 34, 0.05, 0, 7); g.fill();
    g.beginPath();
    g.ellipse(S * 0.52, S * 0.74, 19, 24, -0.04, 0, 7); g.fill();
    g.beginPath(); // heel drag, as if the foot never quite lifted
    g.ellipse(S * 0.54, S * 0.93, 9, 13, 0, 0, 7); g.fill();
    // five toes, the smallest one set too far out
    const toes = [[0.28, 0.14, 11], [0.42, 0.09, 10], [0.55, 0.08, 9],
      [0.67, 0.10, 8], [0.80, 0.16, 6.5]];
    for (const [x, y, r] of toes) {
      g.beginPath(); g.ellipse(S * x, S * y, r, r * 1.35, 0.15, 0, 7); g.fill();
    }
    g.shadowBlur = 0;
    // wet sheen down the middle, so lantern light catches it first
    g.fillStyle = 'rgba(190,210,255,0.08)';
    g.beginPath(); g.ellipse(S * 0.47, S * 0.42, 11, 20, 0.05, 0, 7); g.fill();
    // spatter around the print
    const rand = rng(31337);
    g.fillStyle = 'rgba(70,6,10,0.8)';
    for (let i = 0; i < 26; i++) {
      g.beginPath();
      g.arc(S * (0.2 + rand() * 0.6), S * rand(), 1 + rand() * 2.4, 0, 7); g.fill();
    }
  }, false);

  // four nail gouges dragged down stone: pale fresh score, dark
  // blood settling in the groove, one nail snapped shorter
  const scratch = canvasTex(gl, 128, (g, S) => {
    g.clearRect(0, 0, S, S);
    g.lineCap = 'round';
    const nails = [[34, 6, 112], [52, 2, 124], [70, 4, 118], [88, 14, 92]];
    for (const [x, y0, y1] of nails) {
      g.strokeStyle = 'rgba(205,198,182,0.80)'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(x, y0);
      g.quadraticCurveTo(x + 7, (y0 + y1) / 2, x + 13, y1); g.stroke();
      g.strokeStyle = 'rgba(96,6,11,0.85)'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(x + 1, y0 + 8);
      g.quadraticCurveTo(x + 8, (y0 + y1) / 2, x + 14, y1); g.stroke();
    }
    const rand = rng(777);
    g.fillStyle = 'rgba(80,5,9,0.85)';
    for (let i = 0; i < 20; i++) {
      g.beginPath();
      g.arc(28 + rand() * 76, 70 + rand() * 54, 1 + rand() * 2.6, 0, 7); g.fill();
    }
  }, false);

  // wet writing seeping out of the stone itself: three blood-dark
  // characters, written top to bottom the way a warning on a wall
  // should be, drips still running. Nobody wrote it. It is writing
  // itself, for whoever is reading.
  const writing = canvasTex(gl, 256, (g, S) => {
    g.clearRect(0, 0, S, S);
    // sprite UVs flip Y only (self-play caught rotate(PI) mirroring
    // the characters): scale(1,-1) keeps 别回头 readable
    g.translate(S/2, S/2); g.scale(1, -1); g.translate(-S/2, -S/2);
    const rand = rng(60606);
    // damp bloom behind the characters: the stone sweats first
    const bloom = g.createRadialGradient(S/2, S/2, 8, S/2, S/2, S * 0.52);
    bloom.addColorStop(0, 'rgba(24,10,14,0.55)');
    bloom.addColorStop(0.7, 'rgba(18,8,12,0.32)');
    bloom.addColorStop(1, 'rgba(12,6,10,0)');
    g.fillStyle = bloom; g.fillRect(0, 0, S, S);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const chars = ['别', '回', '头'];
    chars.forEach((ch, i) => {
      const y = 46 + i * 78, x = S/2 + (rand() - 0.5) * 10;
      g.save(); g.translate(x, y); g.rotate((rand() - 0.5) * 0.09);
      g.font = 'bold 66px "Noto Serif CJK SC", "Songti SC", serif';
      g.shadowColor = 'rgba(90,0,8,0.95)'; g.shadowBlur = 9;
      g.fillStyle = 'rgba(112,8,16,0.94)';
      g.fillText(ch, 0, 0);
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(168,26,30,0.55)'; // wet sheen, still fresh
      g.fillText(ch, -1.5, -2);
      g.restore();
      // drips running down from each character
      for (let d = 0; d < 4; d++) {
        const dx = x + (rand() - 0.5) * 52, len = 18 + rand() * 46;
        g.strokeStyle = `rgba(96,6,13,${0.5 + rand() * 0.4})`;
        g.lineWidth = 2 + rand() * 2.4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(dx, y + 26);
        g.quadraticCurveTo(dx + (rand() - 0.5) * 6, y + 26 + len / 2, dx, y + 26 + len);
        g.stroke();
        g.fillStyle = 'rgba(120,10,18,0.85)';
        g.beginPath(); g.arc(dx, y + 28 + len, 2.6, 0, 7); g.fill();
      }
    });
    // a smaller hand, same warning, for whoever cannot read the first
    g.font = 'bold 17px Georgia, serif';
    g.fillStyle = 'rgba(150,32,36,0.78)';
    g.save(); g.translate(30, S/2); g.rotate(-Math.PI / 2);
    g.fillText("DON'T TURN AROUND", 0, 0); g.restore();
    g.save(); g.translate(S - 30, S/2); g.rotate(Math.PI / 2);
    g.fillText("DON'T TURN AROUND", 0, 0); g.restore();
    for (let i = 0; i < 34; i++) { // spatter
      g.fillStyle = `rgba(84,5,11,${0.3 + rand() * 0.5})`;
      g.beginPath();
      g.arc(S/2 + (rand() - 0.5) * 130, rand() * S, 0.8 + rand() * 2.2, 0, 7);
      g.fill();
    }
  }, false);

  // her face, upside down in a puddle: she is standing behind you
  // and the water is the only thing honest enough to show her.
  // Pale oval face, hair spreading through the water, red eyes,
  // bloody tears running toward the viewer, mouth open mid-scream,
  // ripple rings breaking the reflection at the edges.
  const puddleFace = canvasTex(gl, 256, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rand = rng(31337);
    // the puddle itself: dark glassy oval, lighter where lantern hits
    const pool = g.createRadialGradient(S/2, S/2, 10, S/2, S/2, S * 0.5);
    pool.addColorStop(0, 'rgba(38,48,66,0.92)');
    pool.addColorStop(0.65, 'rgba(20,28,44,0.88)');
    pool.addColorStop(1, 'rgba(10,14,26,0)');
    g.fillStyle = pool;
    g.beginPath(); g.ellipse(S/2, S/2, S * 0.49, S * 0.40, 0, 0, 7); g.fill();
    // hair spreading through the water, strand by strand
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const a = rand() * Math.PI * 2, r0 = 34 + rand() * 26;
      const x0 = S/2 + Math.cos(a) * r0 * 0.72, y0 = S/2 + Math.sin(a) * r0;
      const len = 34 + rand() * 62;
      g.strokeStyle = `rgba(6,6,10,${0.55 + rand() * 0.4})`;
      g.lineWidth = 1.6 + rand() * 2.6;
      g.beginPath(); g.moveTo(x0, y0);
      g.quadraticCurveTo(x0 + Math.cos(a + 0.5) * len * 0.6,
        y0 + Math.sin(a + 0.5) * len * 0.6,
        x0 + Math.cos(a) * len * 0.8, y0 + Math.sin(a) * len);
      g.stroke();
    }
    // inverted face: chin toward the top of the canvas, forehead low.
    // (floor-quad UVs put canvas top away from the viewer, so the
    // reflection reads upside down from where you stand.)
    const face = g.createRadialGradient(S/2, S * 0.46, 6, S/2, S/2, 74);
    face.addColorStop(0, 'rgba(216,208,196,0.96)');
    face.addColorStop(0.75, 'rgba(178,172,162,0.92)');
    face.addColorStop(1, 'rgba(140,138,136,0)');
    g.fillStyle = face;
    g.beginPath(); g.ellipse(S/2, S/2, 47, 66, 0, 0, 7); g.fill();
    // sunken eye sockets, red points inside — one lower than the other
    for (const [ex, ey] of [[S/2 - 19, S * 0.58], [S/2 + 19, S * 0.605]]) {
      g.fillStyle = 'rgba(16,12,14,0.92)';
      g.beginPath(); g.ellipse(ex, ey, 10, 13, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,32,22,0.98)';
      g.shadowColor = 'rgba(255,0,0,0.9)'; g.shadowBlur = 8;
      g.beginPath(); g.arc(ex, ey + 2, 3.1, 0, 7); g.fill();
      g.shadowBlur = 0;
      // bloody tears run UP the inverted face, toward the viewer
      g.strokeStyle = 'rgba(122,8,14,0.88)'; g.lineWidth = 3.4;
      g.beginPath(); g.moveTo(ex, ey - 8);
      g.quadraticCurveTo(ex + (rand() - 0.5) * 8, ey - 34, ex, ey - 58);
      g.stroke();
    }
    // screaming mouth, above the eyes because she is upside down
    g.fillStyle = 'rgba(28,4,8,0.96)';
    g.beginPath(); g.ellipse(S/2, S * 0.335, 13, 20, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(140,16,20,0.85)';
    g.beginPath(); g.ellipse(S/2, S * 0.315, 8, 11, 0, 0, 7); g.fill();
    // yellow talisman plastered across the forehead (low in frame)
    g.save(); g.translate(S/2 + 4, S * 0.735); g.rotate(0.10);
    g.fillStyle = 'rgba(196,158,44,0.95)'; g.fillRect(-13, -30, 26, 60);
    g.strokeStyle = 'rgba(120,8,12,0.9)'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(-6, -20); g.lineTo(6, -20);
    g.moveTo(0, -20); g.lineTo(0, 16); g.moveTo(-7, -4); g.lineTo(7, -4);
    g.moveTo(-5, 16); g.lineTo(5, 24); g.stroke(); g.restore();
    // ripple rings: rain keeps touching the water, she does not move
    for (let i = 0; i < 7; i++) {
      const rx = S/2 + (rand() - 0.5) * 170, ry = S/2 + (rand() - 0.5) * 130;
      g.strokeStyle = `rgba(170,190,220,${0.16 + rand() * 0.22})`;
      g.lineWidth = 1.4;
      g.beginPath(); g.ellipse(rx, ry, 7 + rand() * 20, 4 + rand() * 10, 0, 0, 7);
      g.stroke();
    }
  }, false);

  // funeral paper money: a pale slip with a punched coin-hole and
  // red seal marks, edges already darkening as if it burned once
  // and thought better of it. She leaves these where she wants you.
  const paperMoney = canvasTex(gl, 128, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rand = rng(777001);
    g.save(); g.translate(S / 2, S / 2); g.rotate(0.06);
    const grad = g.createLinearGradient(-34, -52, 34, 52);
    grad.addColorStop(0, 'rgba(226,214,178,0.97)');
    grad.addColorStop(0.6, 'rgba(196,178,138,0.97)');
    grad.addColorStop(1, 'rgba(120,96,64,0.97)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(-34, -52); g.lineTo(30, -54); g.lineTo(36, 48);
    g.lineTo(8, 54); g.lineTo(-30, 50); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(90,64,34,0.8)'; g.lineWidth = 2; g.stroke();
    // punched square coin-hole, dark through the middle
    g.fillStyle = 'rgba(8,8,10,0.95)';
    g.fillRect(-9, -9, 18, 18);
    g.strokeStyle = 'rgba(140,20,18,0.85)'; g.lineWidth = 2.4;
    g.strokeRect(-15, -15, 30, 30);
    // red seal strokes above and below the hole
    g.strokeStyle = 'rgba(148,18,16,0.9)'; g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-12, -40); g.lineTo(12, -40); g.moveTo(0, -46); g.lineTo(0, -24);
    g.moveTo(-10, -30); g.lineTo(10, -30);
    g.moveTo(-12, 34); g.lineTo(12, 34); g.moveTo(0, 24); g.lineTo(0, 46);
    g.moveTo(-8, 42); g.lineTo(9, 28); g.stroke();
    // scorched, wet edges
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(30,20,12,${0.25 + rand() * 0.5})`;
      const edge = rand();
      const x = edge < 0.5 ? -34 + rand() * 8 : 28 + rand() * 8;
      g.beginPath(); g.arc(x, -52 + rand() * 104, 2 + rand() * 5, 0, 7); g.fill();
    }
    g.restore();
  }, false);

  // a face pressing out of the wall from inside: stone stretched
  // over a skull, cracks radiating from the strain, hair plastered
  // to the wet rock, red eyes already open under the surface
  const wallFace = canvasTex(gl, 256, (g, S) => {
    g.clearRect(0, 0, S, S);
    g.translate(0, S); g.scale(1, -1); // sprite UVs flip Y (self-play: she was upside down)
    const rand = rng(424242);
    const cx = S / 2, cy = S / 2 + 6;
    // radial stone bulge, fading into the wall at the edges
    const grad = g.createRadialGradient(cx, cy - 18, 12, cx, cy, 118);
    grad.addColorStop(0, 'rgba(172,164,152,0.98)');
    grad.addColorStop(0.45, 'rgba(112,110,108,0.96)');
    grad.addColorStop(0.78, 'rgba(74,76,92,0.82)');
    grad.addColorStop(1, 'rgba(40,42,60,0)');
    g.fillStyle = grad;
    g.beginPath(); g.ellipse(cx, cy, 86, 112, 0, 0, 7); g.fill();
    // cracks radiating from the face where the stone is giving
    g.strokeStyle = 'rgba(12,12,18,0.75)'; g.lineCap = 'round';
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + rand() * 0.3;
      let x = cx + Math.cos(a) * 52, y = cy + Math.sin(a) * 70;
      g.lineWidth = 1 + rand() * 2.2;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += Math.cos(a + (rand() - 0.5) * 0.9) * (14 + rand() * 16);
        y += Math.sin(a + (rand() - 0.5) * 0.9) * (14 + rand() * 16);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // wet hair plastered down both sides of the face
    for (let i = 0; i < 90; i++) {
      const side = i % 2 ? 1 : -1;
      const x0 = cx + side * (34 + rand() * 38);
      const y0 = cy - 96 + rand() * 46;
      g.strokeStyle = `rgba(8,8,12,${0.55 + rand() * 0.4})`;
      g.lineWidth = 1.4 + rand() * 2.4;
      g.beginPath(); g.moveTo(x0, y0);
      g.quadraticCurveTo(x0 + side * (6 + rand() * 10), y0 + 80,
        x0 + side * (2 + rand() * 14), y0 + 140 + rand() * 60);
      g.stroke();
    }
    // brow ridge shadow, sunken sockets, red needle eyes (one lower)
    g.fillStyle = 'rgba(30,28,34,0.55)';
    g.beginPath(); g.ellipse(cx, cy - 34, 52, 20, 0, 0, 7); g.fill();
    for (const [ex, ey] of [[cx - 27, cy - 26], [cx + 27, cy - 19]]) {
      g.fillStyle = 'rgba(5,5,9,0.96)';
      g.beginPath(); g.ellipse(ex, ey, 15, 10, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,32,22,0.98)';
      g.beginPath(); g.ellipse(ex, ey, 3.2, 5.2, 0, 0, 7); g.fill();
      // bloody tear track running down the stone cheek
      g.strokeStyle = 'rgba(120,14,14,0.8)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(ex, ey + 8);
      g.quadraticCurveTo(ex + 3, ey + 34, ex - 2, ey + 58); g.stroke();
    }
    // nose ridge and a mouth slit stretched too wide, teeth dark
    g.strokeStyle = 'rgba(60,56,58,0.7)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(cx, cy - 18); g.lineTo(cx - 5, cy + 18);
    g.lineTo(cx + 7, cy + 24); g.stroke();
    g.fillStyle = 'rgba(8,6,8,0.97)';
    g.beginPath(); g.ellipse(cx, cy + 52, 30, 13, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(190,182,160,0.9)';
    for (let i = 0; i < 7; i++) g.fillRect(cx - 24 + i * 8, cy + 42, 5, 9);
    speckle(g, S, rand, 500, ['rgba(0,0,10,0.18)', 'rgba(210,220,255,0.10)'], 1.5);
  }, false);

  // she hangs upside down over the corridor: chin at the top, hair
  // falling past her face toward your lantern, talisman dangling
  // from her forehead toward the floor. Drawn upright here; the
  // sprite UV flip is what turns her over on screen.
  const ceilFace = canvasTex(gl, 256, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rand = rng(909090);
    const cx = S / 2, cy = S * 0.42;
    // hair falling in wet ropes on both sides, past the face
    g.lineCap = 'round';
    for (let i = 0; i < 150; i++) {
      const side = i % 2 ? 1 : -1;
      const x0 = cx + side * (18 + rand() * 52);
      const y0 = cy - 74 + rand() * 40;
      const len = 120 + rand() * 105;
      g.strokeStyle = rand() < 0.22
        ? `rgba(96,102,128,${0.5 + rand() * 0.4})` // wet strands catch lantern light
        : `rgba(7,7,11,${0.6 + rand() * 0.4})`;
      g.lineWidth = 1.6 + rand() * 3;
      g.beginPath(); g.moveTo(x0, y0);
      g.quadraticCurveTo(x0 + side * (8 + rand() * 14), y0 + len * 0.55,
        x0 + side * (rand() * 18 - 4), y0 + len);
      g.stroke();
    }
    // pale inverted face: forehead low, chin high once flipped
    const face = g.createRadialGradient(cx, cy - 14, 8, cx, cy, 84);
    face.addColorStop(0, 'rgba(220,212,200,0.98)');
    face.addColorStop(0.7, 'rgba(182,176,166,0.95)');
    face.addColorStop(1, 'rgba(130,128,126,0)');
    g.fillStyle = face;
    g.beginPath(); g.ellipse(cx, cy, 52, 72, 0, 0, 7); g.fill();
    // hair curtain over the top of the skull, parting at the middle
    for (let i = 0; i < 70; i++) {
      const x0 = cx + (rand() - 0.5) * 92;
      g.strokeStyle = `rgba(8,8,12,${0.65 + rand() * 0.35})`;
      g.lineWidth = 1.8 + rand() * 2.6;
      g.beginPath(); g.moveTo(x0, cy - 78 + rand() * 18);
      g.quadraticCurveTo(x0 + (x0 - cx) * 0.3, cy - 30,
        x0 + (x0 - cx) * 0.55, cy + 26 + rand() * 70);
      g.stroke();
    }
    // sunken sockets, red needle eyes, one lower; tears run down
    for (const [ex, ey] of [[cx - 24, cy - 16], [cx + 24, cy - 8]]) {
      g.fillStyle = 'rgba(6,6,10,0.96)';
      g.beginPath(); g.ellipse(ex, ey, 14, 10, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,32,22,0.98)';
      g.shadowColor = 'rgba(255,0,0,0.9)'; g.shadowBlur = 7;
      g.beginPath(); g.ellipse(ex, ey, 3.2, 5.4, 0, 0, 7); g.fill();
      g.shadowBlur = 0;
      g.strokeStyle = 'rgba(122,10,14,0.85)'; g.lineWidth = 3.2;
      g.beginPath(); g.moveTo(ex, ey + 8);
      g.quadraticCurveTo(ex + 3, ey + 34, ex - 2, ey + 58); g.stroke();
    }
    // mouth stretched open, dark teeth
    g.fillStyle = 'rgba(10,4,7,0.97)';
    g.beginPath(); g.ellipse(cx, cy + 38, 24, 17, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(188,180,158,0.92)';
    for (let i = 0; i < 6; i++) g.fillRect(cx - 18 + i * 7, cy + 26, 4.5, 8);
    // yellow talisman dangling from the forehead, crooked
    g.save(); g.translate(cx + 7, cy - 84); g.rotate(0.16);
    g.fillStyle = 'rgba(198,158,44,0.96)'; g.fillRect(-12, -34, 24, 68);
    g.strokeStyle = 'rgba(122,10,12,0.92)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-6, -24); g.lineTo(6, -24);
    g.moveTo(0, -24); g.lineTo(0, 20); g.moveTo(-7, -6); g.lineTo(7, -6);
    g.moveTo(-5, 20); g.lineTo(5, 28); g.stroke(); g.restore();
    speckle(g, S, rand, 260, ['rgba(0,0,10,0.16)', 'rgba(210,220,255,0.08)'], 1.4);
  }, false);

  // a pair of empty red embroidered shoes, seen from above, toes at
  // the canvas top. They are too small, too clean, and pointed at
  // whoever is holding the lantern. The openings stay black: nobody
  // is standing in them, which is exactly the problem.
  const shoes = canvasTex(gl, 256, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rand = rng(20261213);
    // wet sheen and a dark stain spreading under the pair
    const stain = g.createRadialGradient(S / 2, S * 0.55, 8, S / 2, S * 0.55, 112);
    stain.addColorStop(0, 'rgba(28,2,6,0.72)');
    stain.addColorStop(0.62, 'rgba(18,4,10,0.42)');
    stain.addColorStop(1, 'rgba(8,2,6,0)');
    g.fillStyle = stain;
    g.beginPath(); g.ellipse(S / 2, S * 0.55, 108, 92, 0, 0, 7); g.fill();

    const drawShoe = (cx, tilt, lift) => {
      g.save();
      g.translate(cx, S * 0.52 + lift);
      g.rotate(tilt);
      g.shadowColor = 'rgba(0,0,0,0.92)';
      g.shadowBlur = 13;
      // pointed toe, narrow waist, squared heel: a bridal shoe shape
      const body = g.createLinearGradient(-34, -92, 36, 92);
      body.addColorStop(0, '#c51f2d');
      body.addColorStop(0.42, '#8f0f22');
      body.addColorStop(1, '#4d0714');
      g.fillStyle = body;
      g.beginPath();
      g.moveTo(0, -104);
      g.bezierCurveTo(25, -88, 38, -48, 34, -4);
      g.bezierCurveTo(31, 34, 29, 66, 24, 94);
      g.lineTo(-24, 94);
      g.bezierCurveTo(-29, 62, -32, 28, -34, -8);
      g.bezierCurveTo(-37, -50, -24, -89, 0, -104);
      g.closePath(); g.fill();
      g.shadowBlur = 0;
      // pale sole edge peeking out, wet and grey
      g.strokeStyle = 'rgba(202,190,164,0.88)';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(-25, 91); g.quadraticCurveTo(0, 103, 25, 91); g.stroke();
      // black opening where a foot should be
      const opening = g.createRadialGradient(0, 34, 3, 0, 38, 48);
      opening.addColorStop(0, '#000');
      opening.addColorStop(0.72, '#090207');
      opening.addColorStop(1, 'rgba(52,4,14,0.95)');
      g.fillStyle = opening;
      g.beginPath(); g.ellipse(0, 38, 21, 48, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(232,190,92,0.92)';
      g.lineWidth = 3;
      g.beginPath(); g.ellipse(0, 38, 23, 50, 0, 0, 7); g.stroke();
      // gold embroidery: a flower at the toe and vines down the sides
      g.strokeStyle = 'rgba(240,196,86,0.96)';
      g.fillStyle = 'rgba(240,196,86,0.96)';
      g.lineWidth = 2.6; g.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        g.beginPath();
        g.ellipse(Math.cos(a) * 10, -68 + Math.sin(a) * 10, 7, 4, a, 0, 7);
        g.stroke();
      }
      g.beginPath(); g.arc(0, -68, 4.5, 0, 7); g.fill();
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(side * 25, -54);
        g.bezierCurveTo(side * 13, -30, side * 27, -8, side * 17, 18);
        g.bezierCurveTo(side * 10, 38, side * 20, 58, side * 15, 82);
        g.stroke();
        for (let i = 0; i < 5; i++) {
          const y = -42 + i * 27;
          g.beginPath();
          g.ellipse(side * (19 + (i % 2) * 4), y, 6, 3, side * 0.7, 0, 7);
          g.stroke();
        }
      }
      // wet highlights and dark flecks: the rain has been in them
      g.strokeStyle = 'rgba(255,214,196,0.38)';
      g.lineWidth = 4;
      g.beginPath(); g.moveTo(-17, -82); g.quadraticCurveTo(-25, -34, -20, 18); g.stroke();
      for (let i = 0; i < 34; i++) {
        g.fillStyle = `rgba(18,2,6,${0.25 + rand() * 0.45})`;
        g.beginPath();
        g.arc((rand() - 0.5) * 58, -92 + rand() * 178, 1 + rand() * 3, 0, 7);
        g.fill();
      }
      g.restore();
    };
    drawShoe(S * 0.36, -0.10, 7);
    drawShoe(S * 0.64, 0.08, -5);
    // one wet red thread trailing from the heel toward the viewer
    g.strokeStyle = 'rgba(150,16,28,0.82)';
    g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(S * 0.62, S * 0.88);
    g.bezierCurveTo(S * 0.54, S * 0.94, S * 0.66, S * 0.97, S * 0.58, S);
    g.stroke();
  }, false);

  // a funeral paper effigy, body only: bamboo frame under a white
  // burial robe, red sash and collar, stiff paper sleeves. The head
  // is a separate sprite so it can turn while the body cannot.
  const effigyBody = canvasTex(gl, 256, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rand = rng(20261214);
    const cx = S / 2;
    // wet stain and bamboo feet: it stands in the rain, not on it
    const stain = g.createRadialGradient(cx, S * 0.94, 4, cx, S * 0.94, 86);
    stain.addColorStop(0, 'rgba(24,4,8,0.72)');
    stain.addColorStop(1, 'rgba(8,2,6,0)');
    g.fillStyle = stain;
    g.beginPath(); g.ellipse(cx, S * 0.94, 88, 24, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(112,82,42,0.96)'; g.lineWidth = 7; g.lineCap = 'round';
    for (const side of [-1, 1]) {
      g.beginPath(); g.moveTo(cx + side * 22, S * 0.70);
      g.lineTo(cx + side * 34, S * 0.97); g.stroke();
      g.beginPath(); g.moveTo(cx + side * 8, S * 0.97);
      g.lineTo(cx + side * 58, S * 0.97); g.stroke();
    }
    // stiff sleeves, held out by the frame inside them
    for (const side of [-1, 1]) {
      const grad = g.createLinearGradient(cx, 54, cx + side * 112, 150);
      grad.addColorStop(0, '#e8dfca'); grad.addColorStop(1, '#8d8272');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(cx + side * 34, 58);
      g.lineTo(cx + side * 112, 104);
      g.lineTo(cx + side * 98, 142);
      g.lineTo(cx + side * 38, 118);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(70,54,42,0.72)'; g.lineWidth = 3; g.stroke();
      // paper hands, too long, fingers glued together by rain
      g.fillStyle = '#d9c9a8';
      g.beginPath(); g.ellipse(cx + side * 108, 128, 11, 25, side * 0.35, 0, 7); g.fill();
      g.strokeStyle = 'rgba(96,70,48,0.8)'; g.lineWidth = 2;
      for (let f = -1; f <= 1; f++) {
        g.beginPath(); g.moveTo(cx + side * 108 + f * 5, 142);
        g.lineTo(cx + side * 112 + f * 7, 164); g.stroke();
      }
    }
    // robe: pale at the shoulders, soaked grey and dark at the hem
    const robe = g.createLinearGradient(0, 42, 0, S);
    robe.addColorStop(0, '#f0e6cf');
    robe.addColorStop(0.55, '#cbbfa4');
    robe.addColorStop(1, '#665f57');
    g.fillStyle = robe;
    g.beginPath();
    g.moveTo(cx - 42, 48); g.lineTo(cx + 42, 48);
    g.lineTo(cx + 66, S * 0.94); g.lineTo(cx - 66, S * 0.94);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(72,58,44,0.82)'; g.lineWidth = 3; g.stroke();
    // cross collar and red sash, painted for a wedding nobody attended
    g.strokeStyle = '#8f1420'; g.lineWidth = 10;
    g.beginPath(); g.moveTo(cx - 38, 50); g.lineTo(cx + 8, 104); g.stroke();
    g.beginPath(); g.moveTo(cx + 38, 50); g.lineTo(cx - 8, 104); g.stroke();
    g.fillStyle = '#9d1624'; g.fillRect(cx - 52, 126, 104, 20);
    g.fillStyle = '#c9a24a'; g.fillRect(cx - 52, 126, 104, 4);
    g.beginPath(); g.arc(cx, 136, 12, 0, 7); g.fillStyle = '#71101c'; g.fill();
    // vertical talisman strips glued to the chest, ink running
    for (const side of [-1, 1]) {
      g.save(); g.translate(cx + side * 27, 176); g.rotate(side * 0.05);
      g.fillStyle = 'rgba(202,164,58,0.96)'; g.fillRect(-10, -42, 20, 84);
      g.strokeStyle = 'rgba(130,12,16,0.94)'; g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(-6, -32); g.lineTo(6, -32); g.moveTo(0, -32); g.lineTo(0, 28);
      g.moveTo(-6, -12); g.lineTo(6, -12); g.moveTo(-5, 12); g.lineTo(5, 24);
      g.stroke(); g.restore();
    }
    // seams, rain spots, and one tear where something pushed from inside
    g.strokeStyle = 'rgba(90,76,58,0.55)'; g.lineWidth = 2;
    for (const x of [-34, -12, 14, 36]) {
      g.beginPath(); g.moveTo(cx + x, 58); g.lineTo(cx + x * 1.35, S * 0.92); g.stroke();
    }
    g.fillStyle = 'rgba(36,24,24,0.88)';
    g.beginPath(); g.ellipse(cx + 24, 204, 7, 19, 0.25, 0, 7); g.fill();
    speckle(g, S, rand, 520, ['rgba(70,58,42,0.18)', 'rgba(255,250,232,0.14)', 'rgba(30,24,24,0.20)'], 1.7);
  }, false);

  // the back of its head: black paper hair, two buns, a red thread.
  // This is the safe side. It does not stay facing away.
  const effigyHeadBack = canvasTex(gl, 256, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rand = rng(20261215), cx = S / 2, cy = S * 0.48;
    g.fillStyle = '#d8c6a4';
    g.beginPath(); g.ellipse(cx, cy + 18, 58, 76, 0, 0, 7); g.fill();
    g.fillStyle = '#111016';
    g.beginPath(); g.ellipse(cx, cy - 4, 66, 82, 0, 0, 7); g.fill();
    for (const side of [-1, 1]) {
      g.beginPath(); g.arc(cx + side * 58, cy - 58, 27, 0, 7); g.fill();
      g.strokeStyle = '#a31624'; g.lineWidth = 5;
      g.beginPath(); g.arc(cx + side * 58, cy - 58, 29, 0.2, 5.6); g.stroke();
    }
    for (let i = 0; i < 90; i++) {
      const x = cx + (rand() - 0.5) * 104;
      g.strokeStyle = `rgba(${34 + rand() * 34},${34 + rand() * 30},${48 + rand() * 36},${0.5 + rand() * 0.45})`;
      g.lineWidth = 1.4 + rand() * 2.2;
      g.beginPath(); g.moveTo(x, cy - 76 + rand() * 24);
      g.quadraticCurveTo(x + (x - cx) * 0.25, cy + 12,
        x + (x - cx) * 0.5, cy + 72 + rand() * 38); g.stroke();
    }
    g.strokeStyle = 'rgba(190,24,36,0.96)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(cx - 48, cy + 58);
    g.quadraticCurveTo(cx, cy + 78, cx + 48, cy + 58); g.stroke();
  }, false);

  // the painted face it turns toward you: white powder, red cheeks,
  // black needle eyes that were painted closed and are not closed now
  const effigyHeadFace = canvasTex(gl, 256, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rand = rng(20261216), cx = S / 2, cy = S * 0.48;
    g.fillStyle = '#e9ddc4';
    g.beginPath(); g.ellipse(cx, cy + 14, 60, 80, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(92,72,50,0.72)'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#111016';
    g.beginPath(); g.ellipse(cx, cy - 48, 68, 48, 0, Math.PI, 7); g.fill();
    for (const side of [-1, 1]) {
      g.beginPath(); g.arc(cx + side * 58, cy - 62, 27, 0, 7); g.fill();
      g.strokeStyle = '#a31624'; g.lineWidth = 5;
      g.beginPath(); g.arc(cx + side * 58, cy - 62, 29, 0.2, 5.6); g.stroke();
      // hair falling beside the face, wet points at the ends
      for (let i = 0; i < 24; i++) {
        const x = cx + side * (48 + rand() * 18);
        g.strokeStyle = `rgba(10,10,16,${0.72 + rand() * 0.28})`;
        g.lineWidth = 2 + rand() * 2.4;
        g.beginPath(); g.moveTo(x, cy - 58 + rand() * 20);
        g.quadraticCurveTo(x + side * 8, cy + 18, x - side * 3, cy + 70 + rand() * 34);
        g.stroke();
      }
      // rouged cheek, smeared downward by rain
      const cheek = g.createRadialGradient(cx + side * 34, cy + 28, 2, cx + side * 34, cy + 34, 28);
      cheek.addColorStop(0, 'rgba(190,28,42,0.72)');
      cheek.addColorStop(1, 'rgba(190,28,42,0)');
      g.fillStyle = cheek;
      g.beginPath(); g.ellipse(cx + side * 34, cy + 34, 24, 34, 0, 0, 7); g.fill();
      // socket and needle eye; the right one sits lower
      const ey = cy - 8 + (side > 0 ? 7 : 0);
      g.fillStyle = 'rgba(8,6,10,0.96)';
      g.beginPath(); g.ellipse(cx + side * 25, ey, 14, 9, side * 0.12, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,34,24,0.98)';
      g.shadowColor = 'rgba(255,0,0,0.95)'; g.shadowBlur = 8;
      g.beginPath(); g.ellipse(cx + side * 25, ey, 3.2, 5.6, 0, 0, 7); g.fill();
      g.shadowBlur = 0;
      g.strokeStyle = 'rgba(126,12,18,0.88)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(cx + side * 25, ey + 9);
      g.quadraticCurveTo(cx + side * 28, ey + 34, cx + side * 23, ey + 58); g.stroke();
      // painted brow, arched too high
      g.strokeStyle = 'rgba(18,14,16,0.94)'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx + side * 10, ey - 24);
      g.quadraticCurveTo(cx + side * 27, ey - 36, cx + side * 42, ey - 20); g.stroke();
    }
    // small red mouth, painted shut and split open
    g.fillStyle = 'rgba(112,10,18,0.98)';
    g.beginPath(); g.ellipse(cx, cy + 48, 17, 8, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(12,4,6,0.98)';
    g.beginPath(); g.ellipse(cx, cy + 50, 10, 5, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(150,20,28,0.9)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx, cy + 56); g.lineTo(cx + 2, cy + 78); g.stroke();
    speckle(g, S, rand, 220, ['rgba(80,64,44,0.16)', 'rgba(255,252,238,0.12)'], 1.4);
  }, false);

  // a ripple ring on black water: broken concentric arcs, brightest
  // at the strike point — her invisible footstep, drawn by the rain
  const ripple = canvasTex(gl, 256, (g, S) => {
    const rand = rng(31337);
    g.clearRect(0, 0, S, S);
    const cx = S / 2, cy = S / 2;
    const dark = g.createRadialGradient(cx, cy, 4, cx, cy, S * 0.48);
    dark.addColorStop(0, 'rgba(2,6,12,0.55)');
    dark.addColorStop(0.7, 'rgba(2,6,12,0.28)');
    dark.addColorStop(1, 'rgba(2,6,12,0)');
    g.fillStyle = dark; g.fillRect(0, 0, S, S);
    for (let ring = 0; ring < 5; ring++) {
      const r = 18 + ring * 24 + rand() * 5;
      const segs = 3 + Math.floor(rand() * 3);
      for (let sIdx = 0; sIdx < segs; sIdx++) {
        const a0 = rand() * Math.PI * 2;
        const span = 0.7 + rand() * 1.5;
        g.strokeStyle = `rgba(196,226,255,${0.85 - ring * 0.15})`;
        g.lineWidth = 5.5 - ring * 0.8;
        g.lineCap = 'round';
        g.beginPath(); g.arc(cx, cy, r, a0, a0 + span); g.stroke();
        g.strokeStyle = `rgba(255,244,214,${0.5 - ring * 0.09})`;
        g.lineWidth = 1.8;
        g.beginPath(); g.arc(cx, cy, r - 3, a0 + 0.08, a0 + span - 0.08); g.stroke();
      }
    }
    // spray droplets thrown up by the step
    for (let i = 0; i < 46; i++) {
      const a = rand() * Math.PI * 2, r = 8 + rand() * 58;
      g.fillStyle = `rgba(220,238,255,${0.35 + rand() * 0.55})`;
      g.beginPath();
      g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.8 + rand() * 2.2, 0, 7);
      g.fill();
    }
    g.fillStyle = 'rgba(240,248,255,0.9)';
    g.beginPath(); g.arc(cx, cy, 4.5, 0, 7); g.fill();
  }, false);

  return { stone, floor, rust, wood, glow, key, coin, portal, hand, foot, scratch, writing, puddleFace, paperMoney, wallFace, ceilFace, shoes, effigyBody, effigyHeadBack, effigyHeadFace, ripple };
}
