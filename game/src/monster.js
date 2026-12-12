// The bride who hops. Every triangle of her is generated here —
// no model files, no textures, nothing downloaded. She is assembled
// as four separate meshes because the game poses her every frame:
//
//   body   ground-origin: gown, collar, sash, embroidered shoes
//   head   neck-origin:   face, hair curtain, crooked talisman
//   armL/R shoulder-origin, built hanging down -Y so a pitch
//          rotation raises the whole stiff arm like a jiangshi's
//
// The face points down +Z. Colours are deliberately desaturated:
// lantern light should find her slowly, and in a lightning flash
// she reads as a black cut-out with two burning eyes (the eyes
// themselves are sprites drawn by the caller).
import { Geo, M } from './gl.js';

// --- palette -----------------------------------------------------
// Grave cloth is never clean white; it is the grey of wet paper.
const CLOTH = [0.58, 0.59, 0.55];
const CLOTH_WET = [0.40, 0.42, 0.40];   // rain-soaked lower gown
const CLOTH_DEEP = [0.27, 0.28, 0.27];  // folds that never see light
const TRIM = [0.09, 0.15, 0.17];        // dark teal stand collar
const HAIR = [0.012, 0.012, 0.02];      // drowned, lightless black
const HAIR_EDGE = [0.05, 0.05, 0.07];   // stray strands catch a rim
const SKIN = [0.47, 0.49, 0.43];        // corpse pale, green-grey
const SKIN_SHADE = [0.38, 0.41, 0.38];
const BLOOD = [0.30, 0.025, 0.035];     // dried, almost black-red
const BLOOD_WET = [0.42, 0.04, 0.05];
const VOID = [0.008, 0.008, 0.012];     // sockets and open mouth
const BONE = [0.82, 0.80, 0.71];        // teeth and needle claws
const TALISMAN = [0.76, 0.56, 0.15];    // yellow paper, long faded
const SHOE_RED = [0.44, 0.05, 0.07];    // embroidered wedding shoes

// Small deterministic jitter so repeated ornaments (hem points,
// hair strands, stains) never look stamped out by a machine.
// A fixed seed keeps her identical on every load and in every
// screenshot; only the layout table below decides the variation.
function wobble(i, salt = 0) {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x); // 0..1
}

// One tapered spike (hair strand, hem point, tooth, claw) baked
// into a geometry at a position with a lean. The cylinder helper
// builds along +Y centred on its origin, so the matrix first
// flips it to hang downward, then rolls/pitches it, then moves it.
function spike(geo, x, y, z, len, rBase, colour, leanX = 0, leanZ = 0, seg = 5) {
  const m = M.compose(x, y, z, 0, leanX, leanZ);
  geo.cylinder(0, -len / 2, 0, rBase, 0.0035, len, colour, seg, m, false);
}

// --- body --------------------------------------------------------
// Origin at the wet stone under her shoes. Total height to the
// shoulders is about 1.72; the head mesh sits on top of that.
function buildBody() {
  const g = new Geo();

  // Gown in three stacked bells: a wide dragging skirt, a pinched
  // waist, and a narrow chest. Each bell is slightly narrower and
  // paler than the one below, so lantern light pools on the chest
  // while the hem stays drowned in shadow.
  g.cylinder(0, 0.34, 0, 0.30, 0.52, 0.68, CLOTH_WET, 16);  // skirt
  g.cylinder(0, 0.86, 0, 0.185, 0.315, 0.44, CLOTH, 14);    // waist bell
  g.cylinder(0, 1.28, 0, 0.225, 0.19, 0.46, CLOTH, 14);     // chest
  g.sphere(0, 1.54, 0, 0.27, CLOTH_DEEP, 14, 9, 0.66);      // shoulders

  // A second, darker inner skirt peeking below the hem: when she
  // hops, the gap between the two layers reads as legs that are
  // not there.
  g.cylinder(0, 0.16, 0, 0.34, 0.46, 0.34, CLOTH_DEEP, 14);

  // Tattered hem: a ring of cloth points of uneven length, some
  // dark with ground water, dragging and catching as she moves.
  const hemPoints = 14;
  for (let i = 0; i < hemPoints; i++) {
    const a = (i / hemPoints) * Math.PI * 2;
    const r = 0.47 + wobble(i, 1) * 0.05;
    const len = 0.30 + wobble(i, 2) * 0.22;
    const shade = i % 3 === 0 ? CLOTH_DEEP : (i % 3 === 1 ? CLOTH_WET : CLOTH);
    spike(g, Math.cos(a) * r, 0.34, Math.sin(a) * r, len, 0.085,
      shade, Math.sin(a) * 0.34, Math.cos(a) * 0.34, 5);
  }

  // Vertical fold ridges down the skirt: thin dark seams that
  // break the smooth cone into hanging cloth panels.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.18;
    const top = [Math.sin(a) * 0.24, 1.02, Math.cos(a) * 0.24];
    const bot = [Math.sin(a) * 0.50, 0.10, Math.cos(a) * 0.50];
    const mid = [(top[0] + bot[0]) / 2, (top[1] + bot[1]) / 2, (top[2] + bot[2]) / 2];
    const lean = Math.atan2(Math.hypot(bot[0] - top[0], bot[2] - top[2]), top[1] - bot[1]);
    spike(g, mid[0], mid[1] + 0.46, mid[2], 0.95, 0.016, CLOTH_DEEP,
      Math.cos(a) * lean, -Math.sin(a) * lean, 4);
  }

  // Blood that has soaked through from inside: flattened dark
  // blooms down the front, growing larger toward the hem where
  // it pooled. One fresh streak still runs wet.
  const stains = [
    [0.04, 1.38, 0.20, 0.030], [-0.08, 1.12, 0.22, 0.038],
    [0.09, 0.82, 0.30, 0.046], [-0.13, 0.52, 0.40, 0.052],
    [0.05, 0.28, 0.47, 0.058], [-0.04, 0.12, 0.50, 0.048],
  ];
  for (const [x, y, z, r] of stains) {
    g.sphere(x, y, z, r, [0.15, 0.014, 0.022], 9, 7, 2.6);
  }
  g.sphere(0.015, 1.02, 0.245, 0.020, BLOOD_WET, 7, 6, 4.2); // wet runnel

  // Sash of dried blood at the waist, knotted at the front with
  // two short ends hanging crooked.
  g.torus(0, 1.06, 0, 0.20, 0.030, BLOOD, 16, 7);
  g.sphere(0, 1.05, 0.215, 0.045, BLOOD, 8, 6, 0.8);          // knot
  spike(g, -0.035, 1.03, 0.23, 0.20, 0.028, BLOOD, 0.12, 0.20, 5);
  spike(g, 0.040, 1.03, 0.23, 0.26, 0.028, BLOOD, 0.10, -0.14, 5);

  // Qing jiangshi dress: stiff stand collar, a column of frog
  // buttons down the chest, and the dark trim band they sit on.
  g.cylinder(0, 1.64, 0, 0.165, 0.205, 0.17, TRIM, 14);       // collar
  g.torus(0, 1.725, 0, 0.168, 0.014, CLOTH_DEEP, 16, 6);      // collar rim
  g.box(0, 1.30, 0.215, 0.085, 0.52, 0.028, TRIM);            // button placket
  for (let i = 0; i < 4; i++) {
    const y = 1.50 - i * 0.145;
    const z = 0.238 - i * 0.006;
    g.box(-0.052, y, z, 0.055, 0.030, 0.026, TRIM);           // frog loop L
    g.box(0.052, y, z, 0.055, 0.030, 0.026, TRIM);            // frog loop R
    g.sphere(0, y, z + 0.012, 0.020, TALISMAN, 7, 5, 0.8);    // brass bead
  }

  // Embroidered red shoes pointing forward under the hem, toes
  // upturned. They never touch the ground quite the way feet do.
  for (const side of [-1, 1]) {
    const x = side * 0.135;
    g.box(x, 0.045, 0.40, 0.125, 0.085, 0.30, SHOE_RED);      // shoe body
    g.box(x, 0.085, 0.545, 0.11, 0.07, 0.07, SHOE_RED);       // upturned toe
    g.sphere(x, 0.10, 0.47, 0.032, TALISMAN, 8, 6, 0.55);     // gold flower
    g.box(x, 0.012, 0.40, 0.135, 0.024, 0.32, CLOTH_DEEP);    // dark sole
  }

  return g;
}

// --- head --------------------------------------------------------
// Origin at the neck joint; the caller tilts this whole mesh.
// Face toward +Z, half-veiled by hair that hangs to the waist.
function buildHead() {
  const g = new Geo();

  // Hair mass first, then the face pushed forward out of it, then
  // a dropped jaw: the mouth has been open a very long time.
  g.sphere(0, 0.05, -0.045, 0.275, HAIR, 16, 12, 1.24);       // hair mass
  g.sphere(0, -0.02, 0.095, 0.20, SKIN, 16, 12, 1.32);       // face
  g.sphere(0, -0.255, 0.125, 0.115, SKIN_SHADE, 11, 8, 1.08);// jaw
  g.cylinder(0, -0.34, 0.02, 0.085, 0.105, 0.20, SKIN_SHADE, 10); // neck stub

  // Cheekbones and brow: two shallow ridges so the lantern rakes
  // across bone instead of a smooth doll face.
  g.sphere(-0.115, -0.055, 0.225, 0.055, SKIN, 8, 6, 0.7);
  g.sphere(0.115, -0.055, 0.225, 0.055, SKIN, 8, 6, 0.7);
  g.box(0, 0.115, 0.245, 0.21, 0.045, 0.05, SKIN_SHADE);      // brow shelf
  g.sphere(0, -0.045, 0.285, 0.030, SKIN_SHADE, 7, 6, 1.5);   // nose ridge

  // Eye sockets: black, uneven, one lower than the other. The
  // burning pupils are sprites; these hollows are what they sit in.
  g.sphere(-0.082, 0.055, 0.262, 0.040, VOID, 9, 7);
  g.sphere(0.082, 0.026, 0.262, 0.034, VOID, 9, 7);
  // Blood tears dried in tracks down both cheeks.
  g.sphere(-0.082, -0.075, 0.252, 0.028, BLOOD, 7, 6, 2.6);
  g.sphere(0.082, -0.085, 0.252, 0.028, BLOOD, 7, 6, 2.6);
  g.sphere(-0.078, -0.20, 0.225, 0.016, BLOOD_WET, 6, 5, 2.0);

  // Screaming mouth: a tall black oval with needle teeth above
  // and below, none of them the same length.
  g.sphere(0, -0.205, 0.238, 0.064, VOID, 11, 9, 1.5);
  for (let i = 0; i < 6; i++) {
    const x = -0.05 + i * 0.02;
    spike(g, x, -0.152, 0.272, 0.040 + wobble(i, 3) * 0.022, 0.0075, BONE, 0.06, 0, 4);
  }
  for (let i = 0; i < 5; i++) {
    const x = -0.04 + i * 0.02;
    const m = M.compose(x, -0.262, 0.262, 0, -0.08, 0);
    g.cylinder(0, 0.016, 0, 0.0012, 0.0068, 0.034 + wobble(i, 4) * 0.016, BONE, 4, m, false);
  }
  // Tongue, dark and swollen, filling the bottom of the mouth.
  g.sphere(0, -0.255, 0.235, 0.038, [0.20, 0.03, 0.05], 8, 6, 0.75);

  // The hair curtain. Three families of strands:
  //  - a back sheet falling past the shoulders to the waist,
  //  - front veils framing both sides of the face,
  //  - stray locks crossing the face itself, so she is never
  //    fully seen even in the jumpscare.
  const backStrands = 13;
  for (let i = 0; i < backStrands; i++) {
    const a = (i / (backStrands - 1) - 0.5) * 2.1;
    const len = 0.92 + wobble(i, 5) * 0.34;
    spike(g, Math.sin(a) * 0.25, 0.20, -Math.cos(a) * 0.21 - 0.03,
      len, 0.044, HAIR, -0.15, Math.sin(a) * 0.24, 5);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const len = 0.72 + wobble(i, side > 0 ? 6 : 7) * 0.30;
      spike(g, side * (0.125 + i * 0.042), 0.18, 0.175 - i * 0.034,
        len, 0.035, i % 2 ? HAIR : HAIR_EDGE, 0.10, side * (0.05 + i * 0.05), 5);
    }
    // One lock over each eye, one down the centre of the face.
    spike(g, side * 0.055, 0.20, 0.255, 0.58, 0.027, HAIR, 0.22, side * 0.05, 5);
    spike(g, side * 0.016, 0.21, 0.275, 0.76, 0.031, HAIR, 0.26, side * 0.11, 5);
    // A wet strand stuck to the cheek, ending at the jaw.
    spike(g, side * 0.145, 0.02, 0.235, 0.34, 0.020, HAIR_EDGE, 0.16, side * 0.03, 4);
  }
  // Crown strands swept back from the hairline.
  for (let i = 0; i < 7; i++) {
    const a = (i / 6 - 0.5) * 1.7;
    spike(g, Math.sin(a) * 0.19, 0.30, Math.cos(a) * 0.13,
      0.55 + wobble(i, 8) * 0.2, 0.034, HAIR, -0.55, Math.sin(a) * 0.3, 5);
  }

  // Jade hairpin through the topknot, long since slipped sideways.
  const pin = M.compose(0.10, 0.335, -0.06, 0, 0.25, 1.25);
  g.cylinder(0, 0, 0, 0.010, 0.010, 0.24, [0.16, 0.38, 0.30], 7, pin);
  g.sphere(0.205, 0.365, -0.10, 0.026, [0.22, 0.48, 0.38], 8, 6); // pin head
  g.sphere(0, 0.32, -0.08, 0.105, HAIR, 10, 8, 0.8);              // topknot

  // Yellow talisman pasted crooked on her forehead, slipping to
  // one side. The red seal-script strokes are abstract blocks —
  // nobody alive can read what it was supposed to hold.
  g.box(0.038, 0.085, 0.292, 0.088, 0.44, 0.013, TALISMAN);
  // (box() has no matrix form, so the paper is axis-aligned and
  // the strokes below carry the crookedness instead.)
  g.box(0.038, 0.285, 0.302, 0.062, 0.052, 0.007, BLOOD);     // seal head
  for (let i = 0; i < 5; i++) {
    const y = 0.205 - i * 0.078;
    const drift = 0.038 + i * 0.006;                          // slipping right
    g.box(drift - 0.020, y, 0.302, 0.040, 0.015, 0.007, BLOOD);
    g.box(drift + 0.018, y - 0.026, 0.302, 0.030, 0.013, 0.007, BLOOD);
    if (i % 2 === 0) g.box(drift, y - 0.013, 0.302, 0.012, 0.040, 0.007, BLOOD);
  }
  // Torn lower corner of the paper, curling away from the skin.
  spike(g, 0.085, -0.13, 0.30, 0.09, 0.020, TALISMAN, 0.5, -0.3, 4);

  return g;
}

// --- arms --------------------------------------------------------
// Shoulder-origin, hanging down -Y. A jiangshi does not bend her
// elbows: sleeve, forearm and claws form one rigid line that the
// caller pitches straight out in front of her.
function buildArm(side) {
  const g = new Geo();

  // Bell sleeve: wide at the cuff, gathered at the shoulder, with
  // a dark trim band and a blood-darkened cuff edge.
  const sleeve = M.compose(0, 0, 0, 0, 0, side * 0.13);
  g.cylinder(0, -0.28, 0, 0.058, 0.102, 0.58, CLOTH, 11, sleeve);
  const cuff = M.compose(side * -0.074, -0.555, 0.01, 0, 0, side * 0.13);
  g.cylinder(0, 0, 0, 0.104, 0.108, 0.065, TRIM, 11, cuff);
  const cuffEdge = M.compose(side * -0.079, -0.595, 0.012, 0, 0, side * 0.13);
  g.cylinder(0, 0, 0, 0.106, 0.104, 0.032, BLOOD, 11, cuffEdge);
  // Sleeve fold seams running its length.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + side * 0.4;
    spike(g, Math.sin(a) * 0.085, -0.06, Math.cos(a) * 0.085,
      0.52, 0.011, CLOTH_DEEP, Math.cos(a) * 0.10, -Math.sin(a) * 0.10, 4);
  }

  // Forearm: corpse-pale, too long, slightly bent forward at the
  // wrist as if the tendons have shortened in death.
  const fore = M.mul(
    M.compose(side * -0.080, -0.58, 0.02),
    M.compose(0, 0, 0, 0, -0.32, side * -0.07),
  );
  g.cylinder(0, -0.23, 0, 0.044, 0.027, 0.48, SKIN, 9, fore);
  // Tendon ridges along the forearm.
  for (let i = -1; i <= 1; i++) {
    const ridge = M.mul(fore, M.translate(i * 0.022, 0, 0.034));
    g.cylinder(0, -0.23, 0, 0.008, 0.005, 0.42, SKIN_SHADE, 4, ridge, false);
  }

  // Hand at the end of the forearm line: a flattened palm, four
  // fingers and a thumb, every finger ending in a needle claw.
  // Positions follow the forearm transform so the whole arm stays
  // one stiff piece under any shoulder pitch.
  const wrist = M.mul(fore, M.translate(0, -0.48, 0));
  g.cylinder(0, -0.05, 0.01, 0.052, 0.060, 0.12, SKIN, 9, wrist);
  const fingers = [
    // [spreadX, length, clawLength, curl]
    [-0.046, 0.13, 0.19, 0.42],
    [-0.016, 0.15, 0.23, 0.36],
    [0.014, 0.145, 0.21, 0.38],
    [0.044, 0.11, 0.17, 0.48],
  ];
  for (let i = 0; i < fingers.length; i++) {
    const [fx, flen, clen, curl] = fingers[i];
    const knuckle = M.mul(wrist, M.compose(fx, -0.09, 0.02, fx * 2.2, -curl, fx * 1.6));
    g.cylinder(0, -flen / 2, 0, 0.011, 0.016, flen, SKIN, 6, knuckle);
    g.cylinder(0, -0.012, 0, 0.018, 0.018, 0.028, SKIN_SHADE, 6, knuckle); // knuckle
    const clawBase = M.mul(knuckle, M.translate(0, -flen, 0));
    const claw = M.mul(clawBase, M.compose(0, 0, 0, 0, -0.30, 0));
    g.cylinder(0, -clen / 2, 0, 0.0012, 0.0135, clen, BONE, 5, claw, false);
  }
  // Thumb, hooked inward across the palm.
  const thumb = M.mul(wrist, M.compose(side * 0.055, -0.045, 0.035, 0, -0.55, side * 0.65));
  g.cylinder(0, -0.065, 0, 0.010, 0.015, 0.13, SKIN, 6, thumb);
  const thumbClaw = M.mul(thumb, M.translate(0, -0.13, 0));
  g.cylinder(0, -0.07, 0, 0.0012, 0.011, 0.14, BONE, 5, thumbClaw, false);

  // Dried blood under the claws and smeared up the wrist.
  const smear = M.mul(wrist, M.translate(0, 0.06, 0.028));
  g.cylinder(0, 0, 0, 0.020, 0.034, 0.16, BLOOD, 7, smear, false);

  return g;
}

// Build all four meshes once at startup. The caller keeps the
// returned buffers for the whole session and poses them per frame.
export function buildMonster(gl) {
  return {
    body: buildBody().build(gl),
    head: buildHead().build(gl),
    armL: buildArm(-1).build(gl),
    armR: buildArm(1).build(gl),
  };
}
