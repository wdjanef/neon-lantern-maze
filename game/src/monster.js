// The Drowned Bride — a zombie ghost in a white dress, built entirely
// from procedural geometry: flowing gown, waist-length black hair
// hanging over a corpse-pale face, arms too long, needle claws.
// Parts are separate meshes so the game can animate head tilt, arm
// swing, hair sway and the face-filling jumpscare lunge.
import { Geo, M } from './gl.js';

const DRESS = [0.60, 0.61, 0.57];       // grave-white gown
const DRESS_SHADOW = [0.34, 0.35, 0.33];
const HAIR = [0.015, 0.015, 0.025];     // drowned black hair
const SKIN = [0.48, 0.50, 0.44];        // corpse pale, green-grey
const SKIN_DARK = [0.45, 0.48, 0.46];
const BLOOD = [0.32, 0.03, 0.04];
const DARK = [0.01, 0.01, 0.015];

function hairStrands(geo) {
  // a curtain of long strands: down the back, over the shoulders, and
  // veiling both sides of the face — the silhouette reads instantly
  const strand = (x, z, len, tiltX, tiltZ, r = 0.028) => {
    const m = M.compose(x, 0.16, z, 0, tiltX, tiltZ);
    geo.cylinder(0, 0, 0, r, 0.004, -len, HAIR, 5, m, false);
  };
  for (let i = 0; i < 11; i++) { // back curtain to the waist
    const a = (i / 10 - 0.5) * 1.9;
    strand(Math.sin(a) * 0.24, -Math.cos(a) * 0.20 - 0.04, 0.95 + (i % 3) * 0.14, -0.16, Math.sin(a) * 0.22, 0.042);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) { // front veil beside the face
      strand(side * (0.13 + i * 0.045), 0.17 - i * 0.035, 0.78 + (i % 2) * 0.18, 0.10, side * (0.06 + i * 0.05), 0.034);
    }
    strand(side * 0.05, 0.25, 0.55, 0.22, side * 0.04, 0.026); // stray lock over one eye
    strand(side * 0.015, 0.27, 0.72, 0.26, side * 0.10, 0.030); // centre veil: face never fully seen
  }
}

export function buildMonster(gl) {
  // body: white gown flaring to a tattered hem, narrow waist, shoulders
  const body = new Geo();
  body.cylinder(0, 0, 0, 0.50, 0.17, 1.18, DRESS, 14);          // skirt
  body.cylinder(0, 1.10, 0, 0.19, 0.24, 0.52, DRESS, 12);       // torso
  body.sphere(0, 1.58, 0, 0.27, DRESS_SHADOW, 12, 8, 0.72);     // shoulders
  for (let i = 0; i < 10; i++) { // tattered hem points dragging in the wet
    const a = (i / 10) * Math.PI * 2;
    const m = M.compose(Math.cos(a) * 0.44, 0.30, Math.sin(a) * 0.44, 0, Math.PI + Math.sin(a) * 0.3, Math.cos(a) * 0.3);
    body.cylinder(0, 0, 0, 0.10, 0.004, 0.40, i % 3 ? DRESS : DRESS_SHADOW, 5, m, false);
  }
  // blood-dark stains down the front of the gown
  for (const [x, y, z, r] of [[0.05, 1.30, 0.16, 0.045], [-0.07, 0.95, 0.23, 0.055], [0.10, 0.60, 0.30, 0.05], [-0.14, 0.38, 0.36, 0.04]]) {
    body.sphere(x, y, z, r, [0.16, 0.015, 0.025], 8, 6, 2.4);
  }
  body.torus(0, 1.12, 0, 0.185, 0.028, BLOOD, 14, 6); // sash of dried blood
  // Qing-dynasty jiangshi trim: dark stand collar, frog buttons, red shoes
  body.cylinder(0, 1.62, 0, 0.17, 0.20, 0.16, [0.10, 0.16, 0.18], 12);
  for (let i = 0; i < 3; i++) {
    body.box(0, 1.48 - i * 0.17, 0.235 - i * 0.012, 0.13, 0.035, 0.03, [0.10, 0.16, 0.18]);
  }
  body.box(-0.13, 0.05, 0.42, 0.13, 0.09, 0.30, [0.45, 0.06, 0.08]); // embroidered red shoe
  body.box(0.13, 0.05, 0.42, 0.13, 0.09, 0.30, [0.45, 0.06, 0.08]);

  // head: pale face half-veiled by hair, black sockets, screaming mouth
  const head = new Geo();
  head.sphere(0, 0.02, -0.03, 0.27, HAIR, 14, 11, 1.22);        // hair mass
  head.sphere(0, -0.03, 0.10, 0.20, SKIN, 14, 11, 1.30);        // face
  head.sphere(0, -0.26, 0.13, 0.115, SKIN_DARK, 10, 8, 1.05);   // jaw
  head.sphere(-0.082, 0.055, 0.265, 0.038, DARK, 8, 6);         // eye sockets, uneven
  head.sphere(0.082, 0.028, 0.265, 0.032, DARK, 8, 6);
  head.sphere(-0.082, -0.06, 0.26, 0.030, BLOOD, 6, 5, 2.2);    // blood tears
  head.sphere(0.082, -0.06, 0.26, 0.030, BLOOD, 6, 5, 2.2);
  head.sphere(0, -0.20, 0.245, 0.062, DARK, 10, 8, 1.45);       // open screaming mouth
  for (let i = 0; i < 5; i++) { // needle teeth
    const x = -0.04 + i * 0.02;
    const upper = M.compose(x, -0.155, 0.27, 0, Math.PI, 0);
    head.cylinder(0, 0, 0, 0.007, 0.001, 0.045, [0.85, 0.83, 0.75], 4, upper, false);
  }
  hairStrands(head);
  // yellow talisman (符) pasted to her forehead — it no longer holds her
  head.box(0.035, 0.10, 0.295, 0.085, 0.42, 0.014, [0.78, 0.58, 0.16]); // crooked, slipping
  for (let i = 0; i < 4; i++) {
    head.box((i % 2 ? 0.022 : -0.022), 0.24 - i * 0.075, 0.305, 0.045, 0.016, 0.006, BLOOD);
  }
  head.box(0, 0.275, 0.305, 0.06, 0.05, 0.006, BLOOD);

  // arm: white sleeve, corpse-pale forearm, three long claws.
  // Pivot at the shoulder, built hanging down (-Y).
  const makeArm = (side) => {
    const arm = new Geo();
    const upper = M.compose(0, 0, 0, 0, Math.PI, side * 0.14);
    arm.cylinder(0, 0, 0, 0.105, 0.06, 0.72, DRESS, 9, upper);   // bell sleeve
    const fore = M.mul(M.compose(side * -0.10, -0.70, 0.05), M.compose(0, 0, 0, 0, Math.PI - 0.30, side * -0.08));
    arm.cylinder(0, 0, 0, 0.042, 0.028, 0.66, SKIN, 8, fore);
    const hand = M.mul(fore, M.translate(0, 0.66, 0));
    arm.sphere(0, 0, 0, 0.058, SKIN, 8, 6);
    for (let i = -1; i <= 1; i++) {
      const claw = M.mul(hand, M.compose(i * 0.045, 0, 0.015, i * 0.32, Math.PI - 0.45, i * 0.28));
      arm.cylinder(0, 0, 0, 0.016, 0.0015, 0.27, [0.80, 0.78, 0.70], 5, claw, false);
    }
    return arm.build(gl);
  };

  return {
    body: body.build(gl),
    head: head.build(gl),
    armL: makeArm(-1),
    armR: makeArm(1),
  };
}
