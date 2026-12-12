// Lanterndeep — a first-person horror maze in hand-written WebGL.
// Rain-soaked dockyard walls, a flickering lantern, brass keys, a sealed
// exit portal — and the Warden, which stalks the dark and lunges at
// your face. Procedural textures/geometry/sound; no assets, no network.
import { generateMaze, placeItems, bfsDistances, makeRng } from './maze.js';
import { sfx, startAmbience, setDanger, setVolume, setHush } from './audio.js';
import { compileProgram, M, Geo, bindMesh, LIT_VS, LIT_FS, SPRITE_VS, SPRITE_FS } from './gl.js';
import { makeTextures } from './textures.js';
import { buildMonster } from './monster.js';

const canvas = document.getElementById('game');
const hud = document.getElementById('hud');
const hctx = hud.getContext('2d');
const gl = canvas.getContext('webgl', { antialias: false });
const W = canvas.width, H = canvas.height;
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot'); // start | play | end — deterministic poses

const CELL = 2.2;          // world units per maze cell
const EYE = 1.62;          // camera height
const WALL_H = 2.9;
const FOG = [0.006, 0.009, 0.024];
const FOG_DENSITY = 0.082;

// Difficulty ramps with depth: bigger mazes, more Wardens, faster Wardens.
const LEVELS = [
  { cols: 15, rows: 11, keys: 2, coins: 8, monsters: 1, speed: 1.42, name: 'The Shallows' },
  { cols: 19, rows: 13, keys: 3, coins: 12, monsters: 1, speed: 1.62, name: 'Brass Hollow' },
  { cols: 23, rows: 15, keys: 3, coins: 16, monsters: 2, speed: 1.80, name: 'The Lanterndeep' },
  { cols: 27, rows: 17, keys: 4, coins: 20, monsters: 3, speed: 1.96, name: 'No Way Back' },
];

const lit = compileProgram(gl, LIT_VS, LIT_FS);
const spriteProg = compileProgram(gl, SPRITE_VS, SPRITE_FS);
const lineProg = compileProgram(gl, `
  attribute vec3 aPos; uniform mat4 uVp; varying float vA;
  void main(){ vA = 1.0; gl_Position = uVp * vec4(aPos, 1.0); gl_PointSize = 2.0; }`, `
  precision mediump float; uniform vec4 uColor; varying float vA;
  void main(){ gl_FragColor = uColor; }`);
const tex = makeTextures(gl);
const monsterParts = buildMonster(gl);
let thirdPerson = false; // V toggles first / third person
// ---------- settings (volume / sensitivity / quality / difficulty / view) ----------
const settings = { volume: 85, sens: 100, quality: 'high', difficulty: 'normal', view: 'first' };
try { Object.assign(settings, JSON.parse(localStorage.getItem('lanterndeep-settings') || '{}')); } catch {}
let menuOpen = false;
const DIFF = {
  easy: { speed: 0.78, damage: 0.6, sense: -2 },
  normal: { speed: 1, damage: 1, sense: 0 },
  nightmare: { speed: 1.28, damage: 1.45, sense: 2.5 },
};
const diff = () => DIFF[settings.difficulty] || DIFF.normal;
let autoScale = 1; // adaptive render scale: drops on slow devices only
function applySettings() {
  setVolume(settings.volume / 100);
  thirdPerson = settings.view === 'third';
  const scale = (settings.quality === 'low' ? 0.55 : settings.quality === 'med' ? 0.78 : 1) * autoScale;
  canvas.width = Math.round(1280 * scale);
  canvas.height = Math.round(800 * scale);
  try { localStorage.setItem('lanterndeep-settings', JSON.stringify(settings)); } catch {}
  syncSettingsUi();
}
function syncSettingsUi() {
  const $ = (id) => document.getElementById(id);
  if (!$('vol')) return;
  $('vol').value = settings.volume;
  $('volVal').textContent = `${settings.volume}%`;
  $('sens').value = settings.sens;
  $('sensVal').textContent = `${settings.sens}%`;
  for (const [row, key] of [['qualityRow', 'quality'], ['diffRow', 'difficulty'], ['viewRow', 'view']]) {
    for (const b of $(row).querySelectorAll('button')) {
      b.classList.toggle('on', b.dataset.v === settings[key]);
    }
  }
}
function setMenu(open) {
  menuOpen = open;
  document.getElementById('settings')?.classList.toggle('open', open);
  if (open) { document.exitPointerLock?.(); syncSettingsUi(); }
}
function wireSettings() {
  const $ = (id) => document.getElementById(id);
  $('gear')?.addEventListener('click', (e) => { e.stopPropagation(); startAmbience(); setMenu(true); });
  $('closeSettings')?.addEventListener('click', () => setMenu(false));
  $('vol')?.addEventListener('input', (e) => { settings.volume = +e.target.value; applySettings(); });
  $('sens')?.addEventListener('input', (e) => { settings.sens = +e.target.value; applySettings(); });
  for (const [row, key] of [['qualityRow', 'quality'], ['diffRow', 'difficulty'], ['viewRow', 'view']]) {
    $(row)?.addEventListener('click', (e) => {
      const v = e.target.dataset?.v;
      if (v) { settings[key] = v; applySettings(); }
    });
  }
}
// your own lantern-bearer, seen in third person
const avatarGeo = new Geo();
avatarGeo.cylinder(0, 0, 0, 0.34, 0.20, 1.05, [0.85, 0.58, 0.16], 12); // mustard cloak
avatarGeo.sphere(0, 1.08, 0, 0.26, [0.78, 0.54, 0.14], 12, 8, 0.8);   // shoulders
avatarGeo.sphere(0, 1.38, 0, 0.21, [0.92, 0.76, 0.60], 12, 9, 1.1);   // head
avatarGeo.cylinder(0, 1.52, 0, 0.30, 0.30, 0.05, [0.16, 0.14, 0.10], 14); // hat brim
avatarGeo.cylinder(0, 1.55, 0, 0.19, 0.16, 0.20, [0.20, 0.17, 0.12], 12); // hat top
avatarGeo.box(0.34, 0.78, 0.22, 0.17, 0.24, 0.17, [1.0, 0.80, 0.42]);  // held lantern
const avatarMesh = avatarGeo.build(gl);

let level = 0, maze, exit, keys, coins, parSteps;
let player, explored, steps, coinCount, keysHeld, lives, startTime, elapsed;
let state = 'title', message = '', msgUntil = 0;
let monster, monsters = [], invulnUntil = 0, scareUntil = 0, ambushUntil = 0, lastAmbush = -99;
let shake = 0, redFlash = 0, showMap = false; // map hidden unless M is pressed
let stamina = 100, staminaDelay = 0, exhausted = false;
// sprinting is loud: sustained running teaches her where you will be.
// A whisper warns you first; keep running and she cuts you off ahead.
let runNoise = 0, runNoiseWarned = false, noiseCooldownUntil = 0;
let rageTier = 0; // difficulty also rises the longer a level runs
// exit hunt: the last key does not end the dread, it aims it. She
// knows where you must go now — every Warden hunts, faster, and the
// portal light pulses like a heartbeat you have to run toward.
let exitHunt = false, exitHuntAt = 0;
let hp = 100; // blood bar: claws and catches drain it in real time
let lightning = 0, nextBoltAt = 6000, whisperAt = 0;
// lightning silhouette: the flash catches her as a black cut-out —
// the real Warden when she is in view, else an apparition standing
// motionless down the corridor that is gone when the light dies
let silhouette = null; // { x, y, until, apparition }
// lantern-out whisper: the flame dies, she speaks into your ear in
// the dark, and the light (your only counterplay) comes back late
let lanternLevel = 1, lanternOutUntil = 0, nextLanternOutAt = 0, lastStormAt = 0;
let lanternWhisperStage = 0, lanternWasOut = false;
// corpse flame: when she is close the paper lantern burns green —
// the light itself warns you before your eyes can. No damage; a tell
// you learn to dread, because green means she is already near.
let flameMix = 0, flameTold = false, flameCoolUntil = 0;
const events = { bolts: 0, silhouettes: 0, apparitions: 0, lanternOuts: 0, whispers: 0,
  echoSteps: 0, extraSteps: 0, relightApproaches: 0, phantomKeys: 0, handprints: 0, breaths: 0,
  hushes: 0, cries: 0, watchers: 0, watcherVanishes: 0,
  footprints: 0, printSightings: 0, counts: 0, shadowCrosses: 0,
  hairCurtains: 0, hairTouches: 0, idleWarns: 0, idleSummons: 0,
  noiseWarns: 0, noiseCutoffs: 0, directorClaims: 0, directorBlocks: 0,
  autoQualityDrops: 0, corpseFlames: 0, exitHunts: 0, exitGuards: 0,
  secondShadows: 0, shadowVanishes: 0, scratchTrails: 0, scratchMarks: 0,
  paperPresses: 0, pressShaken: 0, rainRises: 0,
  wetWritings: 0, writingReads: 0, writingFades: 0,
  puddleFaces: 0, puddleStares: 0, puddleFades: 0,
  mirrorWalkers: 0, mirrorCornered: 0, mirrorLunges: 0, mirrorFades: 0,
  paperTrails: 0, paperFollowed: 0, paperBurned: 0, paperSlips: 0,
  wallFaces: 0, wallFaceOpens: 0, wallFaceFades: 0,
  ceilFaces: 0, ceilDrops: 0, ceilFades: 0, ceilPassed: 0,
  crawlers: 0, crawlGrabs: 0, crawlFades: 0, crawlPassed: 0,
  covers: 0, coverSearches: 0, coverSeen: 0, coverStepsHeard: 0,
  shoePairs: 0, shoeSteps: 0, shoeArrivals: 0, shoeLost: 0, shoeFades: 0,
  stillOnes: 0, stillSteps: 0, stillVanishes: 0, stillFades: 0,
  splashWalks: 0, splashSteps: 0, splashRises: 0, splashSurfaced: 0,
  splashDodged: 0,
  paperEffigies: 0, effigyHeadTurns: 0, effigySteps: 0,
  effigyArrivals: 0, effigyFades: 0,
  directorReservations: 0 };
// dread director: one major scare owns the stage at a time. Self-play
// found hush + cry + lantern-out + hair + idle-summon stacking inside
// half a minute — each scare diluted the next and the blood bar paid
// for all of them. Now a major event claims the slot for a few
// seconds; the others wait their turn (their schedulers retry).
// Rage shortens the hold: late in a level she stops taking turns.
let dreadUntil = 0, dreadName = '';
let dreadReserved = '', dreadReservedUntil = 0;
// the hush: rain and drone stop dead for a few seconds. Silence is
// the loudest thing in the maze — then she breathes behind you.
let rainLevel = 1, hushUntil = 0, nextHushAt = 0;
// crying in the walls: a woman sobbing somewhere you cannot reach.
// Follow it and it stops. It was never a person; it was directions.
let crySource = null, nextCryAt = 0, cryTold = false;
// don't turn around: she stands behind you and the game tells you so.
// Whip around anyway and she is simply there, frozen, staring —
// stare back long enough and she is gone. No damage. Worse.
let watcher = null, watcherArmedUntil = 0, nextWatcherArmAt = 0;
let lastYaw = 0, turnAcc = 0, turnWindowAt = 0;
// phantom key: she leaves a key that was never there. Reach for it and
// it is a bloody handprint — and she is breathing behind you.
let phantomKey = null, handprint = null, nextPhantomAt = 0;
// echo footsteps: she has learned your stride. Half a beat behind
// every step of yours comes a wetter one — and when you stop, one more.
let stepAcc = 0, moveStreak = 0, lastMoveAt = 0, extraStepArmed = false, echoTold = false;
// wet footprints: the echo steps leave evidence. Bare prints appear
// on the exact path you walked, a second and a half behind you,
// alternating left and right — and when you stop, one more print
// lands behind you, closer than the last. Turn around and read them.
let trailCrumbs = [], footprints = [], crumbAcc = 0, printSide = 1, printsTold = false;
// she counts your steps. Every twentieth cell, a whisper says the
// number back to you, the STEPS counter bleeds red, and her shadow
// crosses the corridor ahead — before she does. No damage. A promise.
let shadowCross = null, countFlashUntil = 0;
// hair curtain: black hair hangs across the corridor ahead, swaying
// toward you against the rain. Walk through it and it parts for you —
// that is the worst part. No damage; she is grooming the maze for you.
let hairCurtain = null, nextHairAt = 0;
// standing still is not hiding: freeze too long and her breathing
// finds you, then she is summoned to where your back is.
let idleStage = 0, idleCooldownUntil = 0, lastIdleYaw = 0;
// the second shadow: your lantern throws your shadow on the wet
// ground — and then a second one, longer, arms raised the way hers
// are, slides in beside it and turns its head toward yours. It
// only exists while you face forward. Whip around to look at it
// and it is gone, with a whisper where it stood. No damage: the
// scare is that for six seconds you were not walking alone.
let secondShadow = null, nextShadowAt = 0;
// nail-scratch trail: she walks inside the wall beside you. Every
// half second a fresh set of gouges appears on the stone at your
// shoulder, keeping pace — stop, and one last set lands ahead of
// you, closer. No damage. She is showing you she can reach the wall.
let scratchTrail = null, scratchMarks = [], nextScratchAt = 0;
// the paper press: a palm flattens against the inside of your
// lantern paper — fingers spread, nails drag down leaving wet
// streaks — and while she presses, the rain forgets which way is
// down and rises. Your light was never a wall. It is a window,
// and she is on the other side of it. Whip-turn to shake her off.
let paperPress = null, nextPressAt = 0, rainRise = 0, pressDraw = null;
// wet writing: the wall ahead sweats three characters — 别回头 —
// one at a time, dripping. Read all three and she breathes behind
// you, because now she knows you understood. Look away early and
// it is only damp stone again. No damage either way. Worse.
let wetWriting = null, nextWritingAt = 0;
// puddle reflection: her face surfaces upside down in the water at
// your feet — she is behind you and the puddle is the only honest
// mirror in the maze. Stare down at her too long and she lifts her
// head out of it; walk on and it is only rain again. No damage.
let puddleFace = null, nextPuddleAt = 0;
// the mirror walker: she walks backwards down your corridor, facing
// you, keeping her distance — advance and she retreats, retreat and
// she advances. Every other scare punishes approaching her; she
// punishes not approaching. Sprint her into a dead end and she
// folds into the wall. Hesitate and she closes the gap herself.
let mirrorWalker = null, nextMirrorAt = 0;
// funeral paper: slips of paper money drift down the corridor
// against the rain, laying a trail that wants following. Walk
// through three and she is breathing behind you — the trail was
// directions, like the crying. Stand still and let them settle:
// they burn green where they land and she gives up on you.
let paperTrail = null, nextPaperAt = 0;
// the wall face: she presses through the stone beside you, face
// first. Looking at her feeds the press — the stone bulges, cracks
// run, the eyes open wider. Look away and she sinks back into the
// wall. Stare her all the way through and she is behind you.
// No damage: your own gaze is the door she uses.
let wallFace = null, nextWallFaceAt = 0;
// the ceiling face: she hangs upside down over the corridor ahead,
// hair falling toward your lantern. Looking up at her is what lets
// her descend — every second of raised eyes lowers her a hand's
// breadth. Keep your eyes on the wet stone and walk under her, and
// all she can do is brush your hair as you pass. No damage either
// way; the drop puts her behind you, breathing down your neck.
let ceilFace = null, nextCeilAt = 0;
// the crawler: she comes along the wet stone on her belly, hair
// dragging, arms hauling her forward a hand's breadth at a time.
// Looking down at her feeds the crawl — your gaze is the rope she
// pulls herself along. Eyes up and walk past her, and all she can
// do is scrape at your heels. No damage; the grab puts her behind
// you, breathing down your neck, which is worse.
let crawler = null, nextCrawlAt = 0;
// cover the lantern (F): your first counterplay. Palm over the paper
// and she loses you — she hunts the cell where the light died and
// searches it, while you stand in the dark she cannot read. Walking
// betrays you by footstep every few seconds; sprinting is impossible
// one-handed; and if she is close enough to watch you cover it,
// covering saves no one. Darkness you chose is still darkness.
let lanternCovered = false, coverTold = false, lastLitCell = null;
let coverNoise = 0, coverStepTold = false;
// the red embroidered shoes: an empty pair, toes pointed at you.
// They only walk in your lantern light while you are looking at
// them. Cover the lantern or look away and they freeze mid-step;
// cover it and back away and they lose the light they were using
// to find you. Let them reach your feet and the shoes are still
// empty — she is behind you instead. No damage. Worse.
let redShoes = null, nextShoeAt = 0;
// the still one （灯灭人近）: she stands at the end of your corridor
// and does not move. Your lantern dies — once, twice, three times —
// and every time the flame catches she is a whole stride closer,
// still not moving. Cover the lantern with your own hand and she
// cannot blow it out; break her line of sight and she loses the
// thread. Walk straight at her and she is gone, breathing behind
// you. No damage. The third relight is the one you will remember.
let stillOne = null, nextStillAt = 0, stillDim = 1, lastStillAt = 0;
// the splash walk （踏水而来）: she crosses the flooded corridor
// invisible, and only the water betrays her — one ripple ring per
// step, walking the real corridor toward the cell you were standing
// in when the first ring opened. Running straight back does not
// save you; she rises where you stood. Leave that spot sideways,
// early and far, and the last ring opens on empty water.
let splashWalk = null, splashRings = [], nextSplashAt = 0, lastSplashAt = 0;
// the paper effigy （纸人回头）: a funeral paper bride stands in your
// corridor with the back of her painted head to you. Stare at her
// and the head cannot turn. Look away, cover the lantern, or run
// blind and the paper creaks around — once the face is toward you
// she hops one stiff step closer. Back away while watching her,
// or break her line of sight far enough, and the rain folds her.
let paperEffigy = null, nextEffigyAt = 0, lastEffigyAt = 0;
const rage = () => Math.min(1, elapsed / 240);
function claimDread(name, holdMs, force = false, reserve = true) {
  if (shotMode) return true; // deterministic screenshot poses bypass
  const t = now();
  const reservedForOther = dreadReserved && dreadReserved !== name
    && t < dreadReservedUntil;
  // a reserved event is next in line: even a forced consequence
  // waits behind it instead of extending the current hold forever
  if (reservedForOther && name !== 'exit-hunt') {
    events.directorBlocks++;
    return false;
  }
  if (!force && (t < dreadUntil || t < ambushUntil || state === 'scare')) {
    // Fairness: the first event turned away reserves the next slot.
    // Self-play found later schedulers repeatedly stealing the stage
    // while the phantom key waited past its whole retry window.
    // Transient flashes do not reserve: they happen now or never.
    if (reserve && (!dreadReserved || t >= dreadReservedUntil)) {
      dreadReserved = name;
      dreadReservedUntil = Math.max(dreadUntil, t) + 3000;
      events.directorReservations++;
    }
    events.directorBlocks++;
    return false;
  }
  if (dreadReserved === name) { dreadReserved = ''; dreadReservedUntil = 0; }
  dreadName = name;
  dreadUntil = t + holdMs * (1 - rage() * 0.4)
    * (settings.difficulty === 'nightmare' ? 0.8
      : settings.difficulty === 'easy' ? 1.25 : 1);
  // a forced consequence may take the stage, but it does not cancel
  // the queue: the reserved event is still next when this one ends
  if (dreadReserved && dreadReserved !== name)
    dreadReservedUntil = Math.max(dreadReservedUntil, dreadUntil + 3000);
  events.directorClaims++;
  return true;
}
let scene = null; // per-level meshes + lamp positions
let growlAt = 0;

const now = () => performance.now();
function say(text, ms = 2200) { message = text; msgUntil = now() + ms; }
const cellToWorld = (cx, cy) => [cx * CELL, cy * CELL];
const playerWorld = () => [player.x * CELL, EYE + Math.sin(bobPhase) * 0.045, player.y * CELL];
let bobPhase = 0;

function loadLevel(idx, seedBase = 20261212) {
  level = idx;
  const cfg = LEVELS[Math.min(idx, LEVELS.length - 1)];
  const seed = seedBase + idx * 101;
  maze = generateMaze(cfg.cols, cfg.rows, seed);
  ({ exit, keys, coins, parSteps } = placeItems(maze, seed, cfg.keys, cfg.coins));
  keys = keys.map((k) => ({ ...k, taken: false }));
  coins = coins.map((c) => ({ ...c, taken: false }));
  player = { x: 0.5, y: 0.5, yaw: Math.PI / 2, pitch: 0 };
  faceOpenCorridor();
  explored = new Set();
  steps = 0; coinCount = 0; keysHeld = 0; lives = 3; elapsed = 0;
  stamina = 100; exhausted = false; rageTier = 0; hp = 100; lives = 3;
  exitHunt = false; exitHuntAt = 0;
  runNoise = 0; runNoiseWarned = false; noiseCooldownUntil = 0;
  startTime = now(); state = 'play';
  invulnUntil = 0; scareUntil = 0; ambushUntil = 0; lastAmbush = -99;
  lightning = 0; silhouette = null;
  stepAcc = 0; moveStreak = 0; extraStepArmed = false;
  trailCrumbs = []; footprints = []; crumbAcc = 0; printSide = 1; printsTold = false;
  shadowCross = null; countFlashUntil = 0;
  hairCurtain = null; nextHairAt = now() + 24000 + Math.random() * 12000;
  idleStage = 0; idleCooldownUntil = 0; lastMoveAt = now(); lastIdleYaw = player.yaw;
  dreadUntil = 0; dreadName = '';
  dreadReserved = ''; dreadReservedUntil = 0;
  lanternLevel = 1; lanternOutUntil = 0; lanternWasOut = false;
  lanternCovered = false; lastLitCell = null; coverNoise = 0;
  redShoes = null;
  nextShoeAt = now() + 42000 + Math.random() * 16000;
  stillOne = null; stillDim = 1;
  nextStillAt = now() + 46000 + Math.random() * 18000;
  splashWalk = null; splashRings = [];
  nextSplashAt = now() + 40000 + Math.random() * 16000;
  paperEffigy = null;
  nextEffigyAt = now() + 44000 + Math.random() * 16000;
  flameMix = 0; flameCoolUntil = 0;
  nextLanternOutAt = now() + 15000 + Math.random() * 9000;
  nextBoltAt = now() + 5000 + Math.random() * 6000;
  phantomKey = null; handprint = null;
  nextPhantomAt = now() + 22000 + Math.random() * 12000;
  rainLevel = 1; hushUntil = 0; setHush(false);
  nextHushAt = now() + 30000 + Math.random() * 16000;
  crySource = null; cryTold = false;
  nextCryAt = now() + 20000 + Math.random() * 14000;
  watcher = null; watcherArmedUntil = 0;
  nextWatcherArmAt = now() + 24000 + Math.random() * 12000;
  secondShadow = null;
  nextShadowAt = now() + 28000 + Math.random() * 14000;
  scratchTrail = null; scratchMarks = [];
  nextScratchAt = now() + 34000 + Math.random() * 16000;
  paperPress = null; rainRise = 0;
  nextPressAt = now() + 40000 + Math.random() * 18000;
  wetWriting = null;
  nextWritingAt = now() + 36000 + Math.random() * 16000;
  puddleFace = null;
  nextPuddleAt = now() + 32000 + Math.random() * 14000;
  mirrorWalker = null;
  nextMirrorAt = now() + 38000 + Math.random() * 16000;
  paperTrail = null;
  nextPaperAt = now() + 34000 + Math.random() * 16000;
  wallFace = null;
  nextWallFaceAt = now() + 30000 + Math.random() * 16000;
  ceilFace = null;
  nextCeilAt = now() + 34000 + Math.random() * 16000;
  crawler = null;
  nextCrawlAt = now() + 38000 + Math.random() * 16000;
  lastYaw = player.yaw; turnAcc = 0;
  spawnMonsters(true);
  buildScene(seed);
  say(`Level ${idx + 1} · ${cfg.name} — find ${cfg.keys} brass keys. Something is hunting you.`, 3400);
  reveal();
}
function faceOpenCorridor() {
  // look down whichever opening from the start cell runs longest
  const dirs = [[0, -1, Math.PI], [1, 0, Math.PI / 2], [0, 1, 0], [-1, 0, -Math.PI / 2]];
  let best = null;
  for (const [dx, dy, yaw] of dirs) {
    let x = 0, y = 0, len = 0;
    while (true) {
      const c = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!c || c.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { len, yaw };
  }
  if (best) player.yaw = best.yaw;
}
function reveal() {
  const cx = Math.floor(player.x), cy = Math.floor(player.y);
  for (let y = cy - 2; y <= cy + 2; y++)
    for (let x = cx - 2; x <= cx + 2; x++)
      if (maze.at(x, y)) explored.add(`${x},${y}`);
}

// ---------- scene building ----------
function buildScene(seed) {
  const rand = makeRng(seed * 31 + 7);
  const walls = new Geo(), props = new Geo(), crates = new Geo(), lamps = [];
  const thick = 0.34;
  const seenSeg = new Set();
  for (const c of maze.cells) {
    const segs = [];
    if (c.walls[0]) segs.push(['h', c.x, c.y]);
    if (c.walls[2]) segs.push(['h', c.x, c.y + 1]);
    if (c.walls[3]) segs.push(['v', c.x, c.y]);
    if (c.walls[1]) segs.push(['v', c.x + 1, c.y]);
    for (const [kind, gx, gy] of segs) {
      const id = `${kind}${gx},${gy}`;
      if (seenSeg.has(id)) continue;
      seenSeg.add(id);
      const tint = 0.86 + rand() * 0.28;
      if (kind === 'h') walls.box((gx + 0.5) * CELL, WALL_H / 2, gy * CELL, CELL + thick, WALL_H, thick, [tint, tint, tint * 1.04], 0.45);
      else walls.box(gx * CELL, WALL_H / 2, (gy + 0.5) * CELL, thick, WALL_H, CELL + thick, [tint * 0.94, tint * 0.94, tint], 0.45);
    }
    // dock props tucked into corners: crates and rusted barrels
    const deadEnd = c.walls.filter(Boolean).length >= 3;
    const reserved = (c.x === exit.x && c.y === exit.y)
      || keys.some((k) => k.x === c.x && k.y === c.y) || (c.x === 0 && c.y === 0);
    if (!reserved && ((deadEnd && rand() < 0.75) || rand() < 0.10)) {
      const ox = (c.x + (rand() < 0.5 ? 0.22 : 0.78)) * CELL;
      const oz = (c.y + (rand() < 0.5 ? 0.22 : 0.78)) * CELL;
      if (rand() < 0.55) {
        const s = 0.62 + rand() * 0.3;
        crates.box(ox, s / 2, oz, s, s, s, [0.9, 0.85, 0.8], 1);
        if (rand() < 0.5) crates.box(ox + 0.1, s + s * 0.32, oz - 0.05, s * 0.64, s * 0.64, s * 0.64, [0.8, 0.75, 0.7], 1);
      } else {
        props.cylinder(ox, 0, oz, 0.30, 0.30, 0.92, [0.75, 0.62, 0.55], 12);
        props.cylinder(ox, 0.92, oz, 0.31, 0.31, 0.05, [0.6, 0.5, 0.45], 12);
      }
    }
    // caged dock lamps on some corners
    if ((c.x + c.y * 3) % 11 === 0 && rand() < 0.8) {
      const lx = (c.x + 0.12) * CELL, lz = (c.y + 0.12) * CELL;
      props.cylinder(lx, 0, lz, 0.045, 0.045, 2.5, [0.25, 0.26, 0.32], 6);
      lamps.push([lx, 2.55, lz]);
    }
  }
  // wet dock floor stretching past the walls
  const floor = new Geo();
  floor.box(maze.cols * CELL / 2, -0.06, maze.rows * CELL / 2,
    (maze.cols + 26) * CELL, 0.12, (maze.rows + 26) * CELL, [1, 1, 1], 0.42);
  // rain-soaked port backdrop: container stacks and crane silhouettes
  const port = new Geo();
  const tints = [[0.45,0.30,0.26],[0.26,0.36,0.44],[0.30,0.42,0.34],[0.48,0.40,0.24],[0.36,0.28,0.42]];
  const ring = (x, z) => {
    const stack = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < stack; i++) {
      const t = tints[Math.floor(rand() * tints.length)];
      port.box(x, 1.3 + i * 2.6, z, 6.2, 2.6, 2.5, t, 0.35);
    }
  };
  for (let x = -14; x < maze.cols * CELL + 14; x += 6.6) {
    if (rand() < 0.85) ring(x, -7.5 - rand() * 4);
    if (rand() < 0.85) ring(x, maze.rows * CELL + 7.5 + rand() * 4);
  }
  for (let z = 0; z < maze.rows * CELL; z += 6.6) {
    if (rand() < 0.8) ring(-7.5 - rand() * 4, z);
    if (rand() < 0.8) ring(maze.cols * CELL + 7.5 + rand() * 4, z);
  }
  for (const [cx, cz] of [[-11, -11], [maze.cols * CELL + 11, -9], [-9, maze.rows * CELL + 11]]) {
    const dark = [0.10, 0.12, 0.18];
    port.box(cx - 3, 7, cz, 0.7, 14, 0.7, dark, 0.2);
    port.box(cx + 3, 7, cz, 0.7, 14, 0.7, dark, 0.2);
    port.box(cx, 14.2, cz, 17, 0.8, 0.8, dark, 0.2);       // jib
    port.box(cx + 6.5, 10.5, cz, 0.12, 6.5, 0.12, dark, 0.2); // cable
    port.box(cx + 6.5, 6.8, cz, 3.4, 1.6, 1.8, [0.30, 0.24, 0.20], 0.3); // hanging load
  }
  const portal = new Geo();
  portal.torus(0, 0, 0, 0.78, 0.07, [0.30, 0.07, 0.05], 30, 10);
  scene = {
    walls: walls.build(gl), floor: floor.build(gl), props: props.build(gl),
    crates: crates.build(gl), port: port.build(gl), portal: portal.build(gl),
    lamps,
  };
}

// ---------- the Warden ----------
function farCell(minDist) {
  const dist = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
  const far = maze.cells.filter((c) => dist[c.y * maze.cols + c.x] >= minDist);
  const pool = far.length ? far : maze.cells;
  return pool[Math.floor(Math.random() * pool.length)];
}
function spawnMonster(fresh = false) {
  const c = farCell(11);
  const m = {
    x: c.x + 0.5, y: c.y + 0.5, wx: c.x + 0.5, wy: c.y + 0.5,
    mode: 'wander', repath: Math.random() * 0.3, stunUntil: 0,
    phase: Math.random() * 9, revealed: 0, lunge: 0, ambusher: false,
  };
  if (fresh) m.stunUntil = now() + 4000; // grace at level start
  return m;
}
function spawnMonsters(fresh = false) {
  const count = LEVELS[Math.min(level, LEVELS.length - 1)].monsters;
  monsters = Array.from({ length: count }, () => spawnMonster(fresh));
  monster = monsters[0];
}
function nearestMonsterDist() {
  return Math.min(...monsters.map((m) => Math.hypot(player.x - m.x, player.y - m.y)));
}
function toggleCover() {
  if (state !== 'play') return false;
  lanternCovered = !lanternCovered;
  coverNoise = 0;
  if (lanternCovered) {
    events.covers++;
    lastLitCell = { x: Math.floor(player.x), y: Math.floor(player.y) };
    for (const m of monsters) { m.searchedCover = false; m.repath = 0; }
    sfx.coverLantern();
    const seen = nearestMonsterDist() < 1.7;
    if (seen) {
      events.coverSeen++;
      say('She watched you cover it. Too late to hide…', 3000);
    } else if (!coverTold) {
      coverTold = true;
      say('Lantern covered. She hunts where the light died — do not walk.', 3600);
    } else say('Covered. Hold still…', 1800);
  } else {
    sfx.uncoverLantern();
    for (const m of monsters) m.repath = 0;
    say('Light again. She knows where you are.', 2000);
  }
  return true;
}
function monsterStep(dt) {
  const t = now();
  if (t < monster.stunUntil || state !== 'play') return;
  const pDist = Math.hypot(player.x - monster.x, player.y - monster.y);
  const ambushing = monster.ambusher && t < ambushUntil;
  monster.repath -= dt;
  if (monster.repath <= 0) {
    monster.repath = 0.35;
    // sense the player through the maze when close; otherwise wander
    const distFromPlayer = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
    const myCellDist = distFromPlayer[Math.floor(monster.y) * maze.cols + Math.floor(monster.x)];
    // covered lantern: she cannot read the dark. Only smell range
    // (two cells), an ambush, or the exit hunt still finds you;
    // otherwise she goes to where your light died and searches it
    const blind = lanternCovered && !ambushing && !exitHunt;
    monster.mode = (ambushing || exitHunt
      || myCellDist <= (blind ? 2 : 8 + level + rage() * 4 + diff().sense))
      ? 'chase' : blind && lastLitCell ? 'search' : 'wander';
    let target;
    if (monster.mode === 'chase') {
      target = { x: Math.floor(player.x), y: Math.floor(player.y) };
    } else if (monster.mode === 'search') {
      target = lastLitCell;
      if (Math.hypot(monster.x - target.x - 0.5, monster.y - target.y - 0.5) < 0.45) {
        // she reached the dead light and you are not there. She
        // searches the neighbouring cells one by one, hopping
        if (!monster.searchedCover) {
          monster.searchedCover = true; events.coverSearches++;
          sfx.whisper(0, 0.8); events.whispers++;
          say('She is searching where your light died…', 2800);
        }
        monster.mode = 'wander';
        monster.wanderCell = farCell(2);
        target = monster.wanderCell;
      }
    } else if (Math.hypot(monster.wx - monster.x, monster.wy - monster.y) < 0.3 || !monster.wanderCell) {
      monster.wanderCell = farCell(4);
      target = monster.wanderCell;
    } else target = monster.wanderCell;
    // walk down the BFS gradient toward the target cell
    const field = bfsDistances(maze, target.x, target.y);
    const cx = Math.floor(monster.x), cy = Math.floor(monster.y);
    const here = field[cy * maze.cols + cx];
    let best = null;
    const dirs = [[0,-1,0],[1,0,1],[0,1,2],[-1,0,3]];
    for (const [dx, dy, w] of dirs) {
      const c = maze.at(cx, cy);
      if (!c || c.walls[w]) continue;
      const d = field[(cy + dy) * maze.cols + (cx + dx)];
      if (d >= 0 && d < here && (!best || d < best.d)) best = { x: cx + dx, y: cy + dy, d };
    }
    if (best) { monster.wx = best.x + 0.5; monster.wy = best.y + 0.5; }
    else { monster.wx = player.x; monster.wy = player.y; }
  }
  const inLantern = pDist < 2.7 && lanternLevel > 0.45; // a dead lantern slows nothing
  const cfgSpeed = LEVELS[Math.min(level, LEVELS.length - 1)].speed;
  let speed = ambushing ? 3.8
    : monster.mode !== 'wander' ? cfgSpeed * diff().speed * (1 + rage() * 0.48) * (exitHunt ? 1.16 : 1)
    : (0.78 + level * 0.10) * (1 + rage() * 0.3);
  if (inLantern && !ambushing) speed *= 0.72; // it hates the light — your counterplay
  const dx = monster.wx - monster.x, dy = monster.wy - monster.y;
  const len = Math.hypot(dx, dy);
  if (len > 0.02) {
    const step = Math.min(len, speed * dt);
    monster.x += (dx / len) * step;
    monster.y += (dy / len) * step;
    monster.face = Math.atan2(dx, dy);
  }
  monster.phase += dt * (monster.mode === 'chase' ? 2.2 : 1.1);
  // revealed by lantern light; only eyes show in the dark beyond it.
  // With the lantern out she is a shape and two eyes, even up close.
  const targetReveal = pDist < 3.4 ? (lanternLevel > 0.45 ? 1 : 0.22) : 0;
  monster.revealed += (targetReveal - monster.revealed) * Math.min(1, dt * 5);
  monster.lunge = Math.max(0, monster.lunge - dt * 2);
  setDanger(Math.max(0, 1 - pDist / 7.5));
  if (pDist < 5.5 && t > growlAt) {
    sfx.growl(1 - pDist / 5.5);
    growlAt = t + 2600 + Math.random() * 2200;
  }
  // claws rake you when she is close but has not quite caught you:
  // the blood bar drains in real time, synced every frame
  if (!ambushing && pDist < 1.15 && pDist >= 0.52 && t > invulnUntil && state === 'play') {
    hp = Math.max(0, hp - 8 * diff().damage * dt);
    lives = Math.ceil(hp / 34);
    redFlash = Math.max(redFlash, 0.22);
    if (hp <= 0) jumpscare();
  }
  // she whispers when she is right behind you
  if (pDist < 2.6 && t > whisperAt && state === 'play') {
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    const dot = ((monster.x - player.x) * fx + (monster.y - player.y) * fy) / Math.max(pDist, 0.01);
    if (dot < -0.35) { sfx.whisper(Math.random() < 0.5 ? -0.85 : 0.85, 0.7); events.whispers++; whisperAt = t + 9000; }
  }
  if (ambushing && pDist < 0.85) endAmbush();
  else if (!ambushing && pDist < 0.52 && t > invulnUntil) jumpscare();
}
function endAmbush() {
  ambushUntil = 0;
  monster.ambusher = false;
  redFlash = Math.max(redFlash, 0.35);
  shake = 6;
  const c = farCell(10); // vanishes back into the dark
  monster.x = c.x + 0.5; monster.y = c.y + 0.5;
  monster.wx = monster.x; monster.wy = monster.y;
  monster.revealed = 0;
  monster.stunUntil = now() + 5000;
  say('It was only toying with you… this time.', 2400);
}
function startAmbush() {
  // Suddenly there, dead ahead in the corridor, rushing your face.
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let placed = null;
  // must have a clear corridor to the player, else she paths around and the scare fizzles
  for (const [sx, sy] of [[fx, fy], [-fx, -fy], [fy, -fx], [-fy, fx]]) {
    for (const d of [3.2, 2.6, 2.0, 1.6]) {
      const x = player.x + sx * d, y = player.y + sy * d;
      if (maze.at(Math.floor(x), Math.floor(y)) && !blocked(x, y) && clearRay(player.x, player.y, x, y)) { placed = { x, y }; break; }
    }
    if (placed) break;
  }
  if (!placed) { const c = farCell(6); placed = { x: c.x + 0.5, y: c.y + 0.5 }; }
  monster = monsters.reduce((a, b) =>
    Math.hypot(player.x - a.x, player.y - a.y) < Math.hypot(player.x - b.x, player.y - b.y) ? a : b);
  monster.ambusher = true;
  monster.x = placed.x; monster.y = placed.y;
  monster.wx = player.x; monster.wy = player.y;
  monster.revealed = 1; monster.lunge = 1; monster.repath = 0;
  ambushUntil = now() + 2200;
  lastAmbush = elapsed;
  sfx.scream(); sfx.sting();
  shake = 8; redFlash = 0.55;
  say('IT FOUND YOU — RUN!', 1600);
}
function triggerNoiseCutoff(force = false) {
  if (state !== 'play') return false;
  if (!force && (now() < noiseCooldownUntil || now() < ambushUntil
    || now() < invulnUntil || nearestMonsterDist() < 1.6)) return false;
  runNoise = 0; runNoiseWarned = false;
  noiseCooldownUntil = now() + 45000;
  events.noiseCutoffs++;
  startAmbush(); // she is suddenly in the corridor you were running down
  sfx.whisper(0, 1); events.whispers++;
  say('SHE HEARD YOU RUN — she cut you off!', 2400);
  return true;
}
function startExitHunt() {
  if (exitHunt || state !== 'play') return false;
  exitHunt = true; exitHuntAt = now(); events.exitHunts++;
  claimDread('exit-hunt', 6000, true);
  for (const m of monsters) { m.mode = 'chase'; m.repath = 0; }
  sfx.sting(); sfx.whisper(0, 1); events.whispers++;
  shake = Math.max(shake, 5);
  say('The portal is open. She knows where you are going…', 3600);
  // she guards the way out: nearest Warden repositions to a cell
  // near (not on) the exit, stunned briefly so it stays fair
  const dist = bfsDistances(maze, exit.x, exit.y);
  const guardCells = maze.cells.filter((c) => {
    const d = dist[c.y * maze.cols + c.x];
    return d >= 2 && d <= 4 && Math.hypot(player.x - c.x - 0.5, player.y - c.y - 0.5) > 3;
  });
  if (guardCells.length && monsters.length) {
    const c = guardCells[Math.floor(Math.random() * guardCells.length)];
    const g = monsters.reduce((a, b) =>
      Math.hypot(exit.x - a.x, exit.y - a.y) < Math.hypot(exit.x - b.x, exit.y - b.y) ? a : b);
    g.x = c.x + 0.5; g.y = c.y + 0.5; g.wx = g.x; g.wy = g.y;
    g.stunUntil = Math.max(g.stunUntil, now() + 2500); g.revealed = 0;
    events.exitGuards++;
  }
  return true;
}
function jumpscare() {
  state = 'scare';
  scareUntil = now() + 1050;
  sfx.scream();
  shake = 14; redFlash = 1;
  setDanger(1);
}
function afterScare() {
  hp = Math.max(0, hp - 34 * diff().damage); // the catch tears your blood bar
  lives = Math.ceil(hp / 34);
  if (hp <= 0) {
    state = 'dead';
    setDanger(0);
    return;
  }
  player.x = 0.5; player.y = 0.5;
  lanternCovered = false; lastLitCell = null; coverNoise = 0;
  faceOpenCorridor();
  invulnUntil = now() + 3000;
  spawnMonsters();
  for (const m of monsters) m.stunUntil = now() + 6000;
  state = 'play';
  say(`She dragged you back to the start. HP ${Math.round(hp)}/100.`, 3000);
  reveal();
}

// ---------- phantom key: bait she leaves in your path ----------
function spawnPhantomKey() {
  if (state !== 'play' || phantomKey) return false;
  // claim the dread slot only once a spot exists — self-play found
  // failed spawns burning the slot and starving every other scare
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let best = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y, d = Math.hypot(dx, dy);
    if (d < 2.2 || d > 6.0) continue;
    if (keys.some((k) => !k.taken && k.x === c.x && k.y === c.y)) continue;
    if ((exit.x === c.x && exit.y === c.y)) continue;
    const dot = (dx * fx + dy * fy) / d;
    if (!clearRay(player.x, player.y, x, y)) continue; // behind you counts — she waits for the turn
    const score = dot * 2 - Math.abs(d - 3.8) * 0.35;
    if (!best || score > best.score) best = { x, y, score };
  }
  if (!best) { // short corridor: any visible cell ahead will do
    for (const c of maze.cells) {
      const x = c.x + 0.5, y = c.y + 0.5;
      const dx = x - player.x, dy = y - player.y, d = Math.hypot(dx, dy);
      if (d < 1.6 || d > 7.0 || !clearRay(player.x, player.y, x, y)) continue;
      if (keys.some((k) => !k.taken && k.x === c.x && k.y === c.y)) continue;
      const score = (dx * fx + dy * fy) / d;
      if (!best || score > best.score) best = { x, y, score };
    }
  }
  if (!best) {
    // bent start corridor: no cell centre is visible far enough
    // away, but a point along the corridor behind you is. Sweep
    // rays the way the crawler and the red shoes learned to, or
    // the fake key starves at spawn and never reserves its turn.
    for (const ang of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2,
      1.7, -1.7, 2.3, -2.3, Math.PI]) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
      for (const d of [3.4, 3.0, 2.6, 2.2, 1.8]) {
        const x = player.x + rx * d, y = player.y + ry * d;
        const cx = Math.floor(x), cy = Math.floor(y);
        if (blocked(x, y) || !clearRay(player.x, player.y, x, y)) continue;
        if (keys.some((k) => !k.taken && k.x === cx && k.y === cy)) continue;
        if (exit.x === cx && exit.y === cy) continue;
        best = { x, y, score: 0 }; break;
      }
      if (best) break;
    }
  }
  if (!best) {
    // last resort: around the corner by maze path. She can wait
    // there; the chime is in your head until you turn and see it.
    const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
    for (const c of maze.cells) {
      const fd = field[c.y * maze.cols + c.x];
      if (fd < 3 || fd > 5) continue;
      if (keys.some((k) => !k.taken && k.x === c.x && k.y === c.y)) continue;
      if (exit.x === c.x && exit.y === c.y) continue;
      const score = -Math.abs(fd - 4);
      if (!best || score > best.score)
        best = { x: c.x + 0.5, y: c.y + 0.5, score };
    }
  }
  if (!best || !claimDread('phantom', 4500)) return false;
  phantomKey = { x: best.x, y: best.y, bornAt: now() };
  events.phantomKeys++;
  return true;
}
function triggerPhantomKey() {
  if (!phantomKey) return false;
  handprint = { x: phantomKey.x, y: phantomKey.y, until: now() + 9000 };
  phantomKey = null;
  events.handprints++; events.breaths++;
  nextPhantomAt = now() + 45000 + Math.random() * 30000;
  sfx.key(); // the chime you expected — then it curdles
  setTimeout(() => { if (state === 'play') { sfx.breathBehind(); sfx.whisper(0, 1); } }, 420);
  shake = Math.max(shake, 5); redFlash = Math.max(redFlash, 0.38);
  say('That key was never there. Something is breathing behind you…', 3400);
  // she uses your greed: the nearest Warden is suddenly behind you
  setTimeout(() => { if (state === 'play') relightApproach(); }, 1400);
  return true;
}
function updatePhantomKey() {
  if (state !== 'play') return;
  if (handprint && now() > handprint.until) handprint = null;
  if (!phantomKey && now() > nextPhantomAt && (elapsed > 20 || level >= 1)) {
    if (!spawnPhantomKey())
      nextPhantomAt = Math.max(now() + 2500, dreadUntil + 150);
  }
  if (phantomKey && now() - phantomKey.bornAt > 40000) {
    phantomKey = null; // she got tired of waiting around that corner
    nextPhantomAt = now() + 20000 + Math.random() * 15000;
  }
  if (phantomKey && Math.hypot(player.x - phantomKey.x, player.y - phantomKey.y) < 0.95)
    triggerPhantomKey();
}

// ---------- dread events: hush, wall-cry, don't-turn-around ----------
function startHush() {
  if (now() < hushUntil) return true; // already hushed
  if (state !== 'play' || now() < ambushUntil) return false;
  if (!claimDread('hush', 6500)) return false;
  const dur = settings.difficulty === 'nightmare' ? 3400
    : settings.difficulty === 'easy' ? 2000 : 2600;
  hushUntil = now() + dur;
  nextHushAt = now() + (settings.difficulty === 'nightmare' ? 42000
    : settings.difficulty === 'easy' ? 80000 : 60000) * (1 - rage() * 0.3)
    + Math.random() * 16000;
  events.hushes++;
  setHush(true); // rain + drone die; heartbeat takes the whole head
  say('The rain stopped. All of it. At once…', 2600);
  setTimeout(() => {
    setHush(false);
    if (state !== 'play') return;
    events.breaths++;
    sfx.breathBehind(); sfx.whisper(0, 1); events.whispers++;
    shake = Math.max(shake, 5);
    const closer = relightApproach();
    say(closer ? 'The rain came back. She came with it — closer.'
      : 'The rain came back. Something breathed behind you…', 2800);
  }, dur);
  return true;
}
function startCry() {
  if (state !== 'play' || crySource) return false;
  // a cell you can hear but not see: 3.5–7 cells off, no clear ray
  let best = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const d = Math.hypot(x - player.x, y - player.y);
    if (d < 3.5 || d > 7.0) continue;
    if (clearRay(player.x, player.y, x, y)) continue;
    const score = -Math.abs(d - 5.2) + Math.random() * 0.8;
    if (!best || score > best.score) best = { x, y, d, score };
  }
  if (!best || !claimDread('cry', 7000)) return false;
  crySource = { x: best.x, y: best.y, until: now() + 5200 };
  nextCryAt = now() + 55000 + Math.random() * 30000;
  events.cries++;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  const dx = best.x - player.x, dy = best.y - player.y;
  const pan = Math.max(-0.92, Math.min(0.92, (dx * -fy + dy * fx) / best.d));
  sfx.cry(pan, Math.max(0.15, 1 - best.d / 9));
  if (!cryTold) {
    cryTold = true;
    say('A woman is crying somewhere in the walls…', 3400);
  }
  return true;
}
function armWatcher(force = false) {
  if (state !== 'play' || watcher || now() < watcherArmedUntil) return false;
  if (now() < ambushUntil || now() < invulnUntil) return false;
  if (!claimDread('watcher', 12000, force)) return false;
  watcherArmedUntil = now() + 10000;
  nextWatcherArmAt = now() + 48000 + Math.random() * 24000;
  turnAcc = 0; turnWindowAt = now(); lastYaw = player.yaw;
  sfx.whisper(Math.random() < 0.5 ? -0.85 : 0.85, 0.8); events.whispers++;
  shake = Math.max(shake, 2.5);
  say("Something is standing behind you. Don't turn around.", 3600);
  return true;
}
function spawnWatcher() {
  // you turned. She is where your back was, now filling your view:
  // dead ahead in the corridor, frozen, arms stiff, head tilted.
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  for (const [sx, sy] of [[fx, fy], [fy, -fx], [-fy, fx]]) {
    for (const d of [1.9, 1.6, 2.3, 1.35]) {
      const x = player.x + sx * d, y = player.y + sy * d;
      if (maze.at(Math.floor(x), Math.floor(y)) && !blocked(x, y)
        && clearRay(player.x, player.y, x, y)) { spot = { x, y }; break; }
    }
    if (spot) break;
  }
  if (!spot) {
    // corridor turned: she stands in whatever part of it you can see
    let best = null;
    for (const c of maze.cells) {
      const x = c.x + 0.5, y = c.y + 0.5;
      const dx = x - player.x, dy = y - player.y;
      const d = Math.hypot(dx, dy);
      if (d < 1.25 || d > 2.8) continue;
      const dot = (dx * fx + dy * fy) / d;
      if (dot < 0.25 || !clearRay(player.x, player.y, x, y)) continue;
      const score = dot * 2 - Math.abs(d - 1.9) * 0.3;
      if (!best || score > best.score) best = { x, y, score };
    }
    spot = best;
  }
  if (!spot) {
    // facing a wall: she is between you and the stone, too close
    let wallD = 3;
    for (let d = 0.3; d < 3; d += 0.05) {
      if (blocked(player.x + fx * d, player.y + fy * d)) { wallD = d; break; }
    }
    const d = Math.max(1.05, wallD - 0.35);
    spot = { x: player.x + fx * d, y: player.y + fy * d };
  }
  watcher = { x: spot.x, y: spot.y, bornAt: now(), until: now() + 6500, stare: 0 };
  watcherArmedUntil = 0;
  events.watchers++;
  sfx.sting(); sfx.breathBehind(); events.breaths++;
  shake = Math.max(shake, 7); redFlash = Math.max(redFlash, 0.4);
  say('You turned around.', 2600);
  return true;
}
function vanishWatcher() {
  if (!watcher) return false;
  watcher = null;
  events.watcherVanishes++;
  sfx.vanish(); sfx.whisper(0, 0.9); events.whispers++;
  shake = Math.max(shake, 3.5);
  say('She was never there. Probably.', 2400);
  return true;
}
const NUM_WORDS = { 20:'twenty', 40:'forty', 60:'sixty', 80:'eighty', 100:'one hundred',
  120:'one hundred twenty', 140:'one hundred forty', 160:'one hundred sixty',
  180:'one hundred eighty', 200:'two hundred' };
function spawnShadowCross() {
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 2.2 || d > 4.6) continue;
    const dot = (dx * fx + dy * fy) / d;
    if (dot < 0.45 || !clearRay(player.x, player.y, x, y)) continue;
    const score = dot * 2 - Math.abs(d - 3.3) * 0.3;
    if (!spot || score > spot.score) spot = { x, y, score };
  }
  if (!spot) {
    // facing a wall or a short stub: her shadow slides across the
    // stone itself, close enough to fill the corridor mouth
    let wallD = 4.2;
    for (let d = 0.3; d < 4.2; d += 0.05) {
      if (blocked(player.x + fx * d, player.y + fy * d)) { wallD = d; break; }
    }
    const d = Math.max(1.25, wallD - 0.42);
    spot = { x: player.x + fx * d, y: player.y + fy * d };
  }
  const dir = Math.random() < 0.5 ? 1 : -1;
  let off = 0.85; // start inside the corridor mouth, not inside a wall
  while (off > 0.25 && blocked(spot.x - fy * off * dir, spot.y + fx * off * dir)) off -= 0.15;
  shadowCross = { x: spot.x - fy * off * dir, y: spot.y + fx * off * dir,
    vx: fy * 1.9 * dir, vy: -fx * 1.9 * dir, bornAt: now(), until: now() + 1150 };
  events.shadowCrosses++;
  return true;
}
function sheCounts() {
  if (state !== 'play') return false;
  events.counts++;
  countFlashUntil = now() + 2600;
  const ear = monsterEar();
  sfx.count(steps / 20, ear.pan); events.whispers++;
  spawnShadowCross();
  shake = Math.max(shake, 2.5);
  const word = NUM_WORDS[steps] || String(steps);
  say(events.counts === 1
    ? `\u2026${word}. She is counting your steps.`
    : `\u2026${word}.`, 3000);
  return true;
}
function startSecondShadow() {
  if (state !== 'play' || secondShadow || thirdPerson) return false;
  if (!claimDread('second-shadow', 7000)) return false;
  const dur = settings.difficulty === 'nightmare' ? 8000
    : settings.difficulty === 'easy' ? 5000 : 6500;
  secondShadow = { bornAt: now(), until: now() + dur, side: Math.random() < 0.5 ? -1 : 1 };
  nextShadowAt = now() + (settings.difficulty === 'nightmare' ? 50000
    : settings.difficulty === 'easy' ? 90000 : 70000) * (1 - rage() * 0.3)
    + Math.random() * 20000;
  events.secondShadows++;
  sfx.whisper(secondShadow.side * 0.7, 0.55); events.whispers++;
  say('Your shadow has company. Do not look at it…', 3200);
  return true;
}
function vanishSecondShadow(looked) {
  if (!secondShadow) return false;
  secondShadow = null;
  events.shadowVanishes++;
  if (looked) {
    sfx.vanish(); sfx.whisper(0, 0.95); events.whispers++;
    shake = Math.max(shake, 4);
    say('You looked. It let you. This time…', 2800);
  }
  return true;
}
// nearest wall face to a point, as {x, y, pan}: the mark sits just
// off the stone so the sprite never z-fights the wall box
function nearestWallFace(px, py) {
  const cx = Math.floor(px), cy = Math.floor(py);
  const cell = maze.at(cx, cy);
  if (!cell) return null;
  const faces = [
    { w: 0, x: px, y: cy + 0.06, d: py - cy },
    { w: 1, x: cx + 0.94, y: py, d: cx + 1 - px },
    { w: 2, x: px, y: cy + 0.94, d: cy + 1 - py },
    { w: 3, x: cx + 0.06, y: py, d: px - cx },
  ].filter((f) => cell.walls[f.w]).sort((a, b) => a.d - b.d);
  if (!faces.length) return null;
  const f = faces[0];
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  const dx = f.x - px, dy = f.y - py, d = Math.max(0.05, Math.hypot(dx, dy));
  return { x: f.x, y: f.y, pan: (dx * -fy + dy * fx) / d };
}
function dropScratchMark(px, py) {
  const face = nearestWallFace(px, py);
  if (!face) return false;
  scratchMarks.push({ x: face.x, y: face.y, bornAt: now() });
  if (scratchMarks.length > 26) scratchMarks.shift();
  events.scratchMarks++;
  sfx.scratch(face.pan, 0.85);
  return true;
}
function startScratchTrail() {
  if (state !== 'play' || scratchTrail) return false;
  if (!claimDread('scratch', 7000)) return false;
  scratchTrail = { bornAt: now(), until: now() + 6500, nextMarkAt: 0, told: false };
  nextScratchAt = now() + (settings.difficulty === 'nightmare' ? 52000
    : settings.difficulty === 'easy' ? 95000 : 74000) * (1 - rage() * 0.3)
    + Math.random() * 20000;
  events.scratchTrails++;
  return true;
}
function updateScratchTrail() {
  const t = now();
  scratchMarks = scratchMarks.filter((m) => t - m.bornAt < 14000);
  if (state !== 'play') return;
  if (scratchTrail) {
    if (t > scratchTrail.until) {
      // one last set of gouges, ahead of you this time
      const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
      dropScratchMark(player.x + fx * 0.9, player.y + fy * 0.9);
      scratchTrail = null;
      say('The scratching stopped ahead of you. She is waiting there…', 3000);
    } else if (t >= scratchTrail.nextMarkAt) {
      scratchTrail.nextMarkAt = t + 520;
      if (dropScratchMark(player.x, player.y) && !scratchTrail.told) {
        scratchTrail.told = true;
        shake = Math.max(shake, 3);
        say('Nails. Inside the wall, keeping pace with you…', 3400);
      }
    }
  } else if ((elapsed > 26 || level >= 1) && t > nextScratchAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.6) {
    if (!startScratchTrail()) nextScratchAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startPaperPress() {
  if (state !== 'play' || paperPress || thirdPerson) return false;
  if (!claimDread('paper-press', 7500)) return false;
  const dur = settings.difficulty === 'nightmare' ? 8000
    : settings.difficulty === 'easy' ? 5500 : 6800;
  paperPress = { bornAt: now(), until: now() + dur,
    side: Math.random() < 0.5 ? -1 : 1, told: false };
  nextPressAt = now() + (settings.difficulty === 'nightmare' ? 56000
    : settings.difficulty === 'easy' ? 100000 : 78000) * (1 - rage() * 0.3)
    + Math.random() * 22000;
  events.paperPresses++; events.rainRises++;
  sfx.paperPress(paperPress.side * 0.4);
  shake = Math.max(shake, 3);
  say('A hand is pressing the lantern paper. From the inside…', 3400);
  return true;
}
function endPaperPress(shaken) {
  if (!paperPress) return false;
  paperPress = null;
  if (shaken) {
    events.pressShaken++;
    sfx.vanish(); sfx.whisper(0, 0.9); events.whispers++;
    shake = Math.max(shake, 5);
    say('You shook her off the paper. The rain falls down again…', 2800);
  } else {
    sfx.whisper(0, 0.8); events.whispers++;
    say('The hand slid away. Five wet streaks remain…', 2800);
  }
  return true;
}
function updatePaperPress(dt) {
  const t = now();
  // rain direction chases the press: rises while she holds the
  // paper, remembers gravity when she lets go
  if (paperPress && state !== 'play' && state !== 'title') paperPress = null;
  const target = paperPress && state === 'play' ? 1 : 0;
  rainRise += (target - rainRise) * Math.min(1, dt * 2.4);
  if (state !== 'play') return;
  if (paperPress) {
    if (t > paperPress.until) endPaperPress(false);
    else if (t - paperPress.bornAt > 1800 && turnAcc > 1.35) endPaperPress(true);
  } else if ((elapsed > 30 || level >= 1) && t > nextPressAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.8) {
    if (!startPaperPress()) nextPressAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startWetWriting() {
  if (state !== 'play' || wetWriting) return false;
  // the writing needs a wall you are actually looking at: march the
  // view ray (and two slight angles) until stone, 1.4–3.4 cells out
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  for (const ang of [0, 0.32, -0.32]) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
    for (let d = 0.4; d < 5.2; d += 0.05) {
      if (blocked(player.x + rx * d, player.y + ry * d)) {
        // self-play: at a cell centre the side walls are 0.5 away and
        // the corridor end can be 4+ — accept 1.1..5.2, writing
        // pulled 0.16 off the stone so props cannot swallow it
        if (d >= 1.1) spot = { x: player.x + rx * (d - 0.16), y: player.y + ry * (d - 0.16), d };
        break;
      }
    }
    if (spot) break;
  }
  if (!spot) return false; // open corridor: no wall, no warning
  if (!claimDread('wet-writing', 8200)) return false;
  const dur = settings.difficulty === 'nightmare' ? 7600
    : settings.difficulty === 'easy' ? 9800 : 8600;
  wetWriting = { x: spot.x, y: spot.y, bornAt: now(), until: now() + dur,
    read: false, told: false };
  nextWritingAt = now() + (settings.difficulty === 'nightmare' ? 62000
    : settings.difficulty === 'easy' ? 110000 : 86000) * (1 - rage() * 0.3)
    + Math.random() * 24000;
  events.wetWritings++;
  sfx.wetWriting();
  shake = Math.max(shake, 2.5);
  say('The wall is sweating. Something is writing itself…', 3400);
  return true;
}
function updateWetWriting() {
  const t = now();
  if (state !== 'play') { if (state !== 'title') wetWriting = null; return; }
  if (wetWriting) {
    const age = t - wetWriting.bornAt;
    // reading = still facing it once the third character has seeped
    // through (~2.6s). She notices that you finished reading.
    if (!wetWriting.read && age > 2600) {
      const dx = wetWriting.x - player.x, dy = wetWriting.y - player.y;
      const d = Math.hypot(dx, dy);
      const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
      if (d > 0.01 && (dx * fx + dy * fy) / d > 0.55 && d < 4.2) {
        wetWriting.read = true;
        events.writingReads++;
        sfx.breathBehind(); events.breaths++;
        sfx.whisper(0, 0.95); events.whispers++;
        shake = Math.max(shake, 4.5);
        say('别回头 — don’t turn around. She knows you read it…', 3600);
      }
    }
    if (t > wetWriting.until) {
      if (!wetWriting.read) {
        events.writingFades++;
        say('Only damp stone again. Probably.', 2400);
      }
      wetWriting = null;
    }
  } else if ((elapsed > 28 || level >= 1) && t > nextWritingAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.7) {
    if (!startWetWriting()) nextWritingAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startPuddleFace() {
  if (state !== 'play' || puddleFace) return false;
  // the puddle forms on open floor just ahead of your feet, where
  // the lantern light lands — try straight ahead, then the diagonals
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  // self-play: facing a dead-end wall, every forward diagonal is
  // stone — fall back around the compass so the mirror always lands
  for (const ang of [0, 0.45, -0.45, 0.9, -0.9, 1.5, -1.5, 2.2, -2.2, Math.PI]) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
    for (const d of [1.55, 1.3, 1.85, 1.05, 0.85]) {
      const x = player.x + rx * d, y = player.y + ry * d;
      if (!blocked(x, y) && clearRay(player.x, player.y, x, y)) {
        spot = { x, y }; break;
      }
    }
    if (spot) break;
  }
  if (!spot) return false; // no open floor, no mirror
  if (!claimDread('puddle-face', 8200)) return false;
  const dur = settings.difficulty === 'nightmare' ? 7600
    : settings.difficulty === 'easy' ? 9800 : 8600;
  puddleFace = { x: spot.x, y: spot.y, yaw: player.yaw, bornAt: now(),
    until: now() + dur, stare: 0, rose: false, told: false };
  nextPuddleAt = now() + (settings.difficulty === 'nightmare' ? 58000
    : settings.difficulty === 'easy' ? 104000 : 82000) * (1 - rage() * 0.3)
    + Math.random() * 22000;
  events.puddleFaces++;
  sfx.puddleFace();
  shake = Math.max(shake, 2.5);
  say('Your reflection is not alone in the puddle…', 3400);
  return true;
}
function updatePuddleFace(dt) {
  const t = now();
  if (state !== 'play') { if (state !== 'title') puddleFace = null; return; }
  if (puddleFace) {
    const dx = puddleFace.x - player.x, dy = puddleFace.y - player.y;
    const d = Math.hypot(dx, dy);
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    const facing = d > 0.01 && (dx * fx + dy * fy) / d > 0.45 && d < 3.2;
    // staring = facing it AND looking down at the water. Pitch is
    // negative looking down; a level gaze over it does not count.
    if (!puddleFace.rose && facing && player.pitch < -0.16) {
      puddleFace.stare += dt;
      if (puddleFace.stare > 0.55 && !puddleFace.told) {
        puddleFace.told = true;
        say('She is upside down. She is behind you. Do not stare…', 3200);
      }
      if (puddleFace.stare > 1.15) {
        // she lifts her head out of the water: string sting, the
        // lantern gutters, and her breath lands on your neck
        puddleFace.rose = true;
        events.puddleStares++;
        sfx.vanish(); sfx.breathBehind(); events.breaths++;
        sfx.whisper(0, 0.95); events.whispers++;
        shake = Math.max(shake, 5);
        say('She raised her head out of the water…', 3400);
        puddleFace.until = Math.min(puddleFace.until, t + 1600);
      }
    } else {
      puddleFace.stare = Math.max(0, puddleFace.stare - dt * 0.7);
    }
    if (t > puddleFace.until) {
      if (!puddleFace.rose) {
        events.puddleFades++;
        say('Only rain in the puddle again. Probably.', 2400);
      }
      puddleFace = null;
    }
  } else if ((elapsed > 24 || level >= 1) && t > nextPuddleAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.7) {
    if (!startPuddleFace()) nextPuddleAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startMirrorWalker() {
  if (state !== 'play' || mirrorWalker) return false;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 2.3 || d > 4.2) continue;
    const dot = (dx * fx + dy * fy) / d;
    if (dot < 0.4 || !clearRay(player.x, player.y, x, y)) continue;
    const score = dot * 2 - Math.abs(d - 2.8) * 0.3;
    if (!spot || score > spot.score) spot = { x, y, score };
  }
  if (!spot) {
    // self-play: at the start cell every cell centre ahead is walled
    // off — she can stand anywhere in the corridor you can see
    for (const ang of [0, 0.4, -0.4, 0.8, -0.8]) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
      for (const d of [2.8, 2.5, 3.2, 3.6]) {
        const x = player.x + rx * d, y = player.y + ry * d;
        if (!blocked(x, y) && clearRay(player.x, player.y, x, y)) {
          spot = { x, y }; break;
        }
      }
      if (spot) break;
    }
  }
  if (!spot) return false; // no corridor ahead, no mirror
  if (!claimDread('mirror-walker', 16000)) return false;
  const dur = settings.difficulty === 'nightmare' ? 14000
    : settings.difficulty === 'easy' ? 18000 : 16000;
  mirrorWalker = { x: spot.x, y: spot.y, bornAt: now(), until: now() + dur,
    keep: 2.6, corneredFor: 0, phase: 0, stepAt: 0, told: false };
  nextMirrorAt = now() + (settings.difficulty === 'nightmare' ? 56000
    : settings.difficulty === 'easy' ? 100000 : 78000) * (1 - rage() * 0.3)
    + Math.random() * 22000;
  events.mirrorWalkers++;
  sfx.whisper(0, 0.7); events.whispers++;
  shake = Math.max(shake, 2.5);
  say('She is walking backwards. She is keeping her distance…', 3400);
  return true;
}
function endMirrorWalker(kind) {
  if (!mirrorWalker) return;
  mirrorWalker = null;
  if (kind === 'cornered') {
    events.mirrorCornered++;
    sfx.vanish(); sfx.whisper(0, 0.9); events.whispers++;
    shake = Math.max(shake, 4);
    say('You cornered her. She folded into the wall…', 3200);
  } else if (kind === 'lunge') {
    events.mirrorLunges++;
    sfx.sting(); sfx.breathBehind(); events.breaths++;
    shake = Math.max(shake, 6); redFlash = Math.max(redFlash, 0.35);
    say('You hesitated. She did not…', 3200);
  } else {
    events.mirrorFades++;
    sfx.vanish();
    say('The corridor is only a corridor again. Probably.', 2600);
  }
}
function updateMirrorWalker(dt) {
  const t = now();
  if (state !== 'play') { if (state !== 'title') mirrorWalker = null; return; }
  if (mirrorWalker) {
    const m = mirrorWalker;
    const dx = m.x - player.x, dy = m.y - player.y;
    const d = Math.max(0.01, Math.hypot(dx, dy));
    const ux = dx / d, uy = dy / d;
    // she mirrors you: too close, she retreats (slower than a sprint,
    // faster than a walk — courage is the only way to close in);
    // too far, she advances and takes the distance back
    let vx = 0, vy = 0;
    if (d !== m.keep && (d < m.keep || d > m.keep + 0.45)) {
      // self-play: straight-line mirroring wedges her on corridor
      // bends — walk the BFS gradient instead: retreat up it,
      // advance down it, around corners like the real Warden does
      const retreat = d < m.keep;
      const sp = retreat ? Math.max(1.25, Math.min(2.35, (m.keep - d) * 2.6))
        : Math.max(0.95, Math.min(1.5, (d - m.keep) * 1.8));
      m.repath = (m.repath || 0) - dt;
      if (m.repath <= 0 || m.wx === undefined) {
        m.repath = 0.3;
        const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
        const cx = Math.floor(m.x), cy = Math.floor(m.y);
        const here = field[cy * maze.cols + cx];
        let best = null;
        for (const [ddx, ddy, w] of [[0,-1,0],[1,0,1],[0,1,2],[-1,0,3]]) {
          const c = maze.at(cx, cy);
          if (!c || c.walls[w]) continue;
          const fd = field[(cy + ddy) * maze.cols + (cx + ddx)];
          if (fd < 0) continue;
          if (retreat ? fd > here : fd < here) {
            if (!best || (retreat ? fd > best.fd : fd < best.fd))
              best = { x: cx + ddx + 0.5, y: cy + ddy + 0.5, fd };
          }
        }
        // dead end behind her: no farther cell — she stays, and
        // the cornered timer starts. That is how you win this.
        m.wx = best ? best.x : m.x;
        m.wy = best ? best.y : m.y;
      }
      const wx = m.wx - m.x, wy = m.wy - m.y;
      const wl = Math.hypot(wx, wy);
      if (wl > 0.03) { vx = (wx / wl) * sp; vy = (wy / wl) * sp; }
      else if (!retreat) { vx = -ux * sp; vy = -uy * sp; }
    }
    let moved = 0;
    if (vx || vy) {
      // self-play: straight-line mirroring wedges her on corridor
      // corners — try rotated headings and take the first that is
      // open stone AND moves the distance the right way
      for (const ang of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const px = vx * ca - vy * sa, py = vx * sa + vy * ca;
        const nx = m.x + px * dt, ny = m.y + py * dt;
        if (blocked(nx, ny)) continue;
        // no Euclidean sign check: rounding a bend toward the BFS
        // waypoint briefly grows the straight-line distance first
        moved = Math.hypot(nx - m.x, ny - m.y);
        m.x = nx; m.y = ny; break;
      }
    }
    m.phase += moved * 2.4;
    // her backwards steps drag: wet, reversed, panned to her side
    if (moved > 0.001 && t > m.stepAt) {
      m.stepAt = t + 420;
      const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
      const pan = Math.max(-1, Math.min(1, (dx * -fy + dy * fx) / d));
      sfx.mirrorStep(pan, Math.max(0, 1 - d / 5));
    }
    if (!m.told && t - m.bornAt > 2600) {
      m.told = true;
      say('Advance and she retreats. Retreat and she advances…', 3400);
    }
    // cornered: you are close and the wall will not let her back up
    if (d < 1.65 && moved < dt * 0.25) {
      m.corneredFor += dt;
      if (m.corneredFor > 0.45) { endMirrorWalker('cornered'); return; }
    } else m.corneredFor = Math.max(0, m.corneredFor - dt);
    if (d < 0.85) { endMirrorWalker('lunge'); return; }
    if (t > m.until) endMirrorWalker(d < 2.1 ? 'lunge' : 'fade');
  } else if ((elapsed > 26 || level >= 1) && t > nextMirrorAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.7) {
    if (!startMirrorWalker()) nextMirrorAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startPaperTrail() {
  if (state !== 'play' || paperTrail) return false;
  // the trail needs a corridor ahead to lay itself down
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let reach = 0;
  for (let d = 0.4; d < 4.4; d += 0.1) {
    if (blocked(player.x + fx * d, player.y + fy * d)) break;
    reach = d;
  }
  if (reach < 1.6) return false; // facing a wall: no trail, no bait
  if (!claimDread('paper-trail', 11000)) return false;
  const dur = settings.difficulty === 'nightmare' ? 12000
    : settings.difficulty === 'easy' ? 15000 : 13500;
  paperTrail = { bornAt: now(), until: now() + dur, slips: [],
    nextSlipAt: 0, followed: 0, told: false, startX: player.x, startY: player.y };
  nextPaperAt = now() + (settings.difficulty === 'nightmare' ? 58000
    : settings.difficulty === 'easy' ? 104000 : 80000) * (1 - rage() * 0.3)
    + Math.random() * 22000;
  events.paperTrails++;
  shake = Math.max(shake, 2.5);
  say('Paper money, drifting against the rain…', 3400);
  return true;
}
function endPaperTrail(kind) {
  if (!paperTrail) return;
  paperTrail = null;
  if (kind === 'followed') {
    events.paperFollowed++;
    sfx.breathBehind(); events.breaths++;
    sfx.whisper(0, 0.95); events.whispers++;
    shake = Math.max(shake, 5); redFlash = Math.max(redFlash, 0.3);
    say('You followed her paper. She followed you…', 3400);
    armWatcher(true); // turn around now and she is simply there
  } else {
    events.paperBurned++;
    sfx.vanish();
    say('The paper burned green where it landed. She gave up…', 3000);
  }
}
function updatePaperTrail(dt) {
  const t = now();
  if (state !== 'play') { if (state !== 'title') paperTrail = null; return; }
  if (paperTrail) {
    const p = paperTrail;
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    // a new slip every ~1.1s, laid ahead of wherever you now face,
    // fluttering down from above lantern height
    if (t >= p.nextSlipAt && p.slips.length < 14) {
      // self-play: laying strictly where you face dies at the first
      // bend — she lays the trail down the open corridor instead,
      // trying angles until stone lets her, and a failed lay does
      // not eat the interval
      let spot = null;
      for (const ang of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
        for (const d of [2.2, 1.8, 2.6, 1.4]) {
          const side = (Math.random() - 0.5) * 0.5;
          const x = player.x + rx * d - ry * side;
          const y = player.y + ry * d + rx * side;
          if (!blocked(x, y) && clearRay(player.x, player.y, x, y)) {
            spot = { x, y, d, side }; break;
          }
        }
        if (spot) break;
      }
      if (spot) {
        p.nextSlipAt = t + 1050;
        const { x, y, d, side } = spot;
        p.slips.push({ x, y, h: 2.3 + Math.random() * 0.5,
          bornAt: t, phase: Math.random() * 9, counted: false });
        events.paperSlips++;
        const pan = Math.max(-1, Math.min(1, side));
        sfx.paperFlutter(pan, Math.max(0, 1 - d / 4));
        if (!p.told && p.slips.length >= 2) {
          p.told = true;
          say('It is laying a trail. Trails here are directions…', 3400);
        }
      }
    }
    // slips settle: fall, sway against the rain, land and stay
    for (const s of p.slips) {
      const age = (t - s.bornAt) / 1000;
      s.h = Math.max(0.12, 2.55 - age * 0.85);
      s.sway = Math.sin(age * 2.6 + s.phase) * 0.14 * Math.min(1, s.h);
      // walking through a settled slip means you took the bait
      if (!s.counted && s.h < 0.9
        && Math.hypot(player.x - s.x, player.y - s.y) < 0.42) {
        s.counted = true;
        p.followed++;
        sfx.paperFlutter(0, 1);
        shake = Math.max(shake, 3);
        if (p.followed >= 3) { endPaperTrail('followed'); return; }
        say(p.followed === 1 ? 'One slip under your shoe…'
          : 'Two. She is counting with you…', 2600);
      }
    }
    if (t > p.until) endPaperTrail('burned');
  } else if ((elapsed > 24 || level >= 1) && t > nextPaperAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.7) {
    if (!startPaperTrail()) nextPaperAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startWallFace() {
  if (state !== 'play' || wallFace) return false;
  // she needs a wall you can actually see: scan ahead for a face
  // in view with a clear ray, claim the dread slot only once the
  // spot exists (the phantom-key lesson: never burn the slot)
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  // self-play: clearRay() rejects any point hugging a wall (its
  // samples fail within 0.10 of stone), and a corridor-centre ray
  // only finds the far end wall. She presses through the SIDE wall
  // ahead instead: candidate hugging the stone, stone confirmed
  // beyond it, visibility checked to a point pulled inward
  const px2 = -fy, py2 = fx; // right-hand perpendicular
  for (const d of [2.0, 1.6, 2.6, 3.2]) {
    for (const side of [1, -1]) {
      const cxp = player.x + fx * d, cyp = player.y + fy * d;
      if (blocked(cxp, cyp)) continue; // corridor bends/ends first
      const x = cxp + px2 * side * 0.28, y = cyp + py2 * side * 0.28; // billboard half-width must clear the stone
      if (!blocked(x + px2 * side * 0.30, y + py2 * side * 0.30)) continue;
      if (!clearRay(player.x, player.y,
        cxp + px2 * side * 0.20, cyp + py2 * side * 0.20)) continue;
      spot = { x, y, pan: side * 0.75 };
      break;
    }
    if (spot) break;
  }
  if (!spot) for (const ang of [0, 0.4, -0.4, 0.8, -0.8]) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
    for (let d = 0.4; d < 4.6; d += 0.05) {
      if (blocked(player.x + rx * d, player.y + ry * d)) {
        if (d >= 1.2) {
          const x = player.x + rx * (d - 0.18), y = player.y + ry * (d - 0.18);
          const dx = x - player.x, dy = y - player.y, dist = Math.hypot(dx, dy);
          spot = { x, y, pan: (dx * -fy + dy * fx) / Math.max(0.05, dist) };
        }
        break;
      }
    }
    if (spot) break;
  }
  if (!spot || !claimDread('wall-face', 9500)) return false;
  const dur = settings.difficulty === 'nightmare' ? 11000
    : settings.difficulty === 'easy' ? 14000 : 12500;
  wallFace = { x: spot.x, y: spot.y, bornAt: now(), until: now() + dur,
    press: 0.12, told: false };
  nextWallFaceAt = now() + (settings.difficulty === 'nightmare' ? 60000
    : settings.difficulty === 'easy' ? 108000 : 82000) * (1 - rage() * 0.3)
    + Math.random() * 22000;
  events.wallFaces++;
  sfx.wallFace(spot.pan);
  shake = Math.max(shake, 2.5);
  say('The wall is bulging. Something is pressing through…', 3400);
  return true;
}
function endWallFace(kind) {
  if (!wallFace) return;
  wallFace = null;
  if (kind === 'opened') {
    events.wallFaceOpens++;
    sfx.wallFaceOpen(); sfx.scream();
    sfx.breathBehind(); events.breaths++;
    shake = Math.max(shake, 7); redFlash = Math.max(redFlash, 0.38);
    say('You stared her through the stone. She is behind you now…', 3600);
    armWatcher(true); // turn around and she is simply there
  } else {
    events.wallFaceFades++;
    sfx.vanish(); sfx.whisper(0, 0.7); events.whispers++;
    say('The face sank back into the wall. It is still in there…', 3000);
  }
}
function updateWallFace(dt) {
  const t = now();
  if (state !== 'play') { if (state !== 'title') wallFace = null; return; }
  if (wallFace) {
    const w = wallFace;
    const dx = w.x - player.x, dy = w.y - player.y;
    const dist = Math.hypot(dx, dy);
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    const dot = dist > 0.01 ? (dx * fx + dy * fy) / dist : 0;
    // your gaze is the pressure: stare and she comes through,
    // look away (or walk off) and the stone takes her back.
    // Real time, not frame dt: self-play on a slow renderer found
    // the face expiring before the press could fill (game time
    // runs slow there, the expiry clock does not)
    const rdt = Math.min(1, (t - (w.lastAt || t)) / 1000);
    w.lastAt = t;
    if (dot > 0.72 && dist < 4.2) {
      w.press += rdt / (settings.difficulty === 'nightmare' ? 2.3 : 2.9);
      if (!w.told && w.press > 0.45) {
        w.told = true;
        say('Do not look at it. Looking is how she gets through…', 3200);
      }
    } else {
      w.press -= rdt / 1.7;
    }
    w.press = Math.max(0, Math.min(1.15, w.press));
    if (w.press >= 1) { endWallFace('opened'); return; }
    if (t > w.until || dist > 6.5) endWallFace('faded');
  } else if ((elapsed > 24 || level >= 1) && t > nextWallFaceAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.7) {
    if (!startWallFace()) nextWallFaceAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startCeilFace() {
  if (state !== 'play' || ceilFace) return false;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  // self-play: a straight-ahead ray from the start cell finds only
  // wall (the corridor bends within two cells) and she never came.
  // Scan corridor cells in view instead, nearest to 2.2 cells out.
  let spot = null, spotScore = 1e9;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 1.5 || d > 3.4) continue;
    if ((dx * fx + dy * fy) / d < 0.5) continue;
    if (!clearRay(player.x, player.y, x, y)) continue;
    const score = Math.abs(d - 2.2);
    if (score < spotScore) { spotScore = score; spot = { x, y }; }
  }
  if (!spot || !claimDread('ceil-face', 9500)) return false;
  const dur = settings.difficulty === 'nightmare' ? 11000
    : settings.difficulty === 'easy' ? 14000 : 12500;
  ceilFace = { x: spot.x, y: spot.y, bornAt: now(), until: now() + dur,
    drop: 0.15, told: false, lastAt: now() };
  nextCeilAt = now() + (settings.difficulty === 'nightmare' ? 62000
    : settings.difficulty === 'easy' ? 110000 : 84000) * (1 - rage() * 0.3)
    + Math.random() * 22000;
  events.ceilFaces++;
  sfx.ceilHair(0);
  shake = Math.max(shake, 2);
  say('Hair is hanging over the corridor. Do not look up…', 3400);
  return true;
}
function endCeilFace(kind) {
  if (!ceilFace) return;
  ceilFace = null;
  if (kind === 'dropped') {
    events.ceilDrops++;
    sfx.scream(); sfx.breathBehind(); events.breaths++;
    shake = Math.max(shake, 7); redFlash = Math.max(redFlash, 0.38);
    say('You looked up. She came down behind you…', 3600);
    armWatcher(true);
  } else if (kind === 'passed') {
    events.ceilPassed++; events.ceilFades++;
    sfx.whisper(0, 0.8); events.whispers++;
    say('You walked under her. Her hair brushed yours…', 3200);
  } else {
    events.ceilFades++;
    sfx.vanish();
    say('The hair withdrew into the dark above…', 3000);
  }
}
function updateCeilFace() {
  const t = now();
  if (state !== 'play') { if (state !== 'title') ceilFace = null; return; }
  if (ceilFace) {
    const c = ceilFace;
    const dx = c.x - player.x, dy = c.y - player.y;
    const dist = Math.hypot(dx, dy);
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    const dot = dist > 0.01 ? (dx * fx + dy * fy) / dist : 0;
    const rdt = Math.min(1, (t - (c.lastAt || t)) / 1000);
    c.lastAt = t;
    if (dist < 0.75 && player.pitch <= 0.18) { endCeilFace('passed'); return; }
    if (dot > 0.5 && dist < 4.6 && player.pitch > 0.18) {
      c.drop += rdt / (settings.difficulty === 'nightmare' ? 2.1 : 2.7);
      if (!c.told && c.drop > 0.45) {
        c.told = true;
        sfx.ceilHair((dx * -fy + dy * fx) / Math.max(0.05, dist));
        say('Looking up lets her down. Eyes on the stone…', 3200);
      }
    } else {
      c.drop -= rdt / 2.4;
    }
    c.drop = Math.max(0, Math.min(1.15, c.drop));
    if (c.drop >= 1) { endCeilFace('dropped'); return; }
    if (t > c.until || dist > 6.5 || (c.drop <= 0.01 && t - c.bornAt > 4000))
      endCeilFace('faded');
  } else if ((elapsed > 26 || level >= 1) && t > nextCeilAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.7) {
    if (!startCeilFace()) nextCeilAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startCrawler() {
  if (state !== 'play' || crawler) return false;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 2.6 || d > 4.4) continue;
    const dot = (dx * fx + dy * fy) / d;
    if (dot < 0.45 || !clearRay(player.x, player.y, x, y)) continue;
    const score = dot * 2 - Math.abs(d - 3.4) * 0.3;
    if (!spot || score > spot.score) spot = { x, y, score };
  }
  if (!spot) {
    // start-cell fallback, same lesson as the mirror walker:
    // anywhere in the corridor you can see is a place she can be
    for (const ang of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
      for (const d of [3.4, 3.0, 3.8, 2.6, 2.2, 4.2]) {
        const x = player.x + rx * d, y = player.y + ry * d;
        if (!blocked(x, y) && clearRay(player.x, player.y, x, y)) {
          spot = { x, y }; break;
        }
      }
      if (spot) break;
    }
  }
  if (!spot) {
    // self-play: at the start cell the corridor bends inside two
    // cells and every straight ray dies on stone — she crawls
    // around the corner instead. BFS distance is the real distance;
    // the scrape tells you she is coming before you see her
    const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
    for (const c of maze.cells) {
      const fd = field[c.y * maze.cols + c.x];
      if (fd < 3 || fd > 5) continue;
      const x = c.x + 0.5, y = c.y + 0.5;
      const dx = x - player.x, dy = y - player.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const score = ((dx * fx + dy * fy) / d) * 1.5 - Math.abs(fd - 4) * 0.2;
      if (!spot || score > spot.score) spot = { x, y, score };
    }
  }
  if (!spot || !claimDread('crawler', 11000)) return false;
  const dur = settings.difficulty === 'nightmare' ? 15000
    : settings.difficulty === 'easy' ? 19000 : 17000;
  crawler = { x: spot.x, y: spot.y, bornAt: now(), until: now() + dur,
    phase: 0, told: false, scrapeAt: 0, repath: 0, wx: spot.x, wy: spot.y,
    speedNow: 0 };
  nextCrawlAt = now() + (settings.difficulty === 'nightmare' ? 58000
    : settings.difficulty === 'easy' ? 104000 : 80000) * (1 - rage() * 0.3)
    + Math.random() * 22000;
  events.crawlers++;
  sfx.crawlScrape(0, 0.5);
  shake = Math.max(shake, 2.5);
  say('Something is crawling along the stone toward you…', 3400);
  return true;
}
function endCrawler(kind) {
  if (!crawler) return;
  crawler = null;
  if (kind === 'grabbed') {
    events.crawlGrabs++;
    sfx.scream(); sfx.breathBehind(); events.breaths++;
    shake = Math.max(shake, 7); redFlash = Math.max(redFlash, 0.38);
    say('Her hand closed on your ankle. She is behind you now…', 3600);
    armWatcher(true);
  } else if (kind === 'passed') {
    events.crawlPassed++; events.crawlFades++;
    sfx.whisper(0, 0.8); events.whispers++;
    say('You walked past her, eyes up. Her nails scraped your heels…', 3200);
  } else {
    events.crawlFades++;
    sfx.vanish();
    say('The scraping stopped. The stone is only wet again…', 3000);
  }
}
function updateCrawler(dt) {
  const t = now();
  if (state !== 'play') { if (state !== 'title') crawler = null; return; }
  if (crawler) {
    const c = crawler;
    const dx = c.x - player.x, dy = c.y - player.y;
    const d = Math.max(0.01, Math.hypot(dx, dy));
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    const dot = (dx * fx + dy * fy) / d;
    // your gaze is the rope: look down at her and she hauls herself
    // along it; eyes up and she can barely drag herself forward
    const watching = dot > 0.45 && player.pitch < -0.16;
    const eyesUp = player.pitch > 0.12;
    const base = settings.difficulty === 'nightmare' ? 0.72
      : settings.difficulty === 'easy' ? 0.48 : 0.60;
    const speed = base * (watching ? 2.3 : eyesUp ? 0.32 : 1)
      * (1 + rage() * 0.35);
    c.speedNow = speed;
    if (watching && !c.told) {
      c.told = true;
      say('Do not look down at her. Looking pulls her closer…', 3200);
    }
    // walk the BFS gradient toward the player, around bends,
    // the way the real Warden paths (straight lines wedge on stone)
    c.repath -= dt;
    if (c.repath <= 0) {
      c.repath = 0.3;
      const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
      const cx = Math.floor(c.x), cy = Math.floor(c.y);
      const here = field[cy * maze.cols + cx];
      let best = null;
      for (const [ddx, ddy, w] of [[0,-1,0],[1,0,1],[0,1,2],[-1,0,3]]) {
        const cell = maze.at(cx, cy);
        if (!cell || cell.walls[w]) continue;
        const fd = field[(cy + ddy) * maze.cols + (cx + ddx)];
        if (fd >= 0 && fd < here && (!best || fd < best.fd))
          best = { x: cx + ddx + 0.5, y: cy + ddy + 0.5, fd };
      }
      c.wx = best ? best.x : player.x;
      c.wy = best ? best.y : player.y;
    }
    const wx = c.wx - c.x, wy = c.wy - c.y;
    const wl = Math.hypot(wx, wy);
    let moved = 0;
    if (wl > 0.03) {
      const vx = (wx / wl) * speed, vy = (wy / wl) * speed;
      for (const ang of [0, 0.5, -0.5, 1.0, -1.0]) {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const nx = c.x + (vx * ca - vy * sa) * dt;
        const ny = c.y + (vx * sa + vy * ca) * dt;
        if (blocked(nx, ny)) continue;
        moved = Math.hypot(nx - c.x, ny - c.y);
        c.x = nx; c.y = ny; break;
      }
    }
    c.phase += moved * 3.2;
    if (moved > 0.001 && t > c.scrapeAt) {
      c.scrapeAt = t + (watching ? 380 : 640);
      const pan = Math.max(-1, Math.min(1, (dx * -fy + dy * fx) / d));
      sfx.crawlScrape(pan, Math.max(0, 1 - d / 5));
    }
    // her head rides ~0.9 cells ahead of her body centre, low over
    // the stone — the grab is judged by the hand, not the hem
    if (d < 1.45 && eyesUp) { endCrawler('passed'); return; }
    if (d < 1.55) { endCrawler('grabbed'); return; }
    if (t > c.until || d > 7.0) endCrawler('faded');
  } else if ((elapsed > 28 || level >= 1) && t > nextCrawlAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.7) {
    if (!startCrawler()) nextCrawlAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startRedShoes() {
  if (state !== 'play' || redShoes) return false;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 2.4 || d > 4.6) continue;
    const dot = (dx * fx + dy * fy) / d;
    // front preferred, but a visible side corridor beats a pair
    // hidden behind stone: the wet step makes you turn toward it
    if (dot < -0.15 || !clearRay(player.x, player.y, x, y)) continue;
    const score = dot * 2 - Math.abs(d - 3.4) * 0.3;
    if (!spot || score > spot.score) spot = { x, y, score };
  }
  if (!spot) {
    // self-play: the start corridor bends inside two cells, so a
    // cell-centre search found only a pair around the corner that
    // could never be watched — and unwatched shoes never walk.
    // Sweep visible rays first, the way the crawler learned to,
    // all the way around: behind you is still a place they can be.
    for (const ang of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2,
      1.7, -1.7, 2.3, -2.3, Math.PI]) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
      for (const d of [3.2, 2.8, 3.6, 2.4, 2.0, 4.0]) {
        const x = player.x + rx * d, y = player.y + ry * d;
        if (!blocked(x, y) && clearRay(player.x, player.y, x, y)) {
          spot = { x, y }; break;
        }
      }
      if (spot) break;
    }
  }
  if (!spot) {
    // bent corridor: they wait around the corner, close enough by
    // maze path that the first wet step is already personal
    const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
    for (const c of maze.cells) {
      const fd = field[c.y * maze.cols + c.x];
      if (fd < 3 || fd > 5) continue;
      const x = c.x + 0.5, y = c.y + 0.5;
      const dx = x - player.x, dy = y - player.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const score = ((dx * fx + dy * fy) / d) * 1.4 - Math.abs(fd - 4) * 0.2;
      if (!spot || score > spot.score) spot = { x, y, score };
    }
  }
  if (!spot || !claimDread('red-shoes', 12000)) return false;
  const dur = settings.difficulty === 'nightmare' ? 17000
    : settings.difficulty === 'easy' ? 22000 : 19500;
  redShoes = { x: spot.x, y: spot.y, bornAt: now(), until: now() + dur,
    ageFor: 0, durSec: dur / 1000,
    phase: 0, told: false, freezeTold: false, stepAt: 0, repath: 0,
    wx: spot.x, wy: spot.y, speedNow: 0, walking: false, lostFor: 0 };
  nextShoeAt = now() + (settings.difficulty === 'nightmare' ? 58000
    : settings.difficulty === 'easy' ? 104000 : 80000) * (1 - rage() * 0.3)
    + Math.random() * 22000;
  events.shoePairs++;
  sfx.shoeStep(0, 0.45);
  shake = Math.max(shake, 2.5);
  say('Red embroidered shoes. Empty. Toes pointed at you…', 3600);
  return true;
}
function endRedShoes(kind) {
  if (!redShoes) return;
  redShoes = null;
  if (kind === 'arrived') {
    events.shoeArrivals++;
    sfx.scream(); sfx.breathBehind(); events.breaths++;
    shake = Math.max(shake, 7); redFlash = Math.max(redFlash, 0.38);
    say('The shoes are empty. She is behind you…', 3600);
    armWatcher(true);
  } else if (kind === 'lost') {
    events.shoeLost++; events.shoeFades++;
    sfx.vanish(); sfx.whisper(0, 0.7); events.whispers++;
    say('Covered, and gone. They lost your light…', 3200);
  } else {
    events.shoeFades++;
    sfx.vanish();
    say('The little wet steps stopped. For now…', 3000);
  }
}
function updateRedShoes(dt) {
  const t = now();
  if (state !== 'play') { if (state !== 'title') redShoes = null; return; }
  if (redShoes) {
    const s = redShoes;
    // game-time age, not wall-clock: on a slow renderer the pair
    // must not expire before the player has had the same seconds
    s.ageFor = (s.ageFor || 0) + dt;
    const dx = s.x - player.x, dy = s.y - player.y;
    const d = Math.max(0.01, Math.hypot(dx, dy));
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    const dot = (dx * fx + dy * fy) / d;
    const lit = !lanternCovered && lanternLevel > 0.35 && t > lanternOutUntil;
    const watched = dot > 0.30 && d < 5.8
      && clearRay(player.x, player.y, s.x, s.y);
    const walking = lit && watched;
    const base = settings.difficulty === 'nightmare' ? 0.58
      : settings.difficulty === 'easy' ? 0.38 : 0.48;
    const speed = walking ? base * (1 + rage() * 0.32) : 0;
    s.walking = walking;
    s.speedNow = speed;
    if (walking && !s.told) {
      s.told = true;
      say('They walk in your light. Cover it — or look away…', 3400);
    }
    if (!walking && !s.freezeTold && t - s.bornAt > 900) {
      s.freezeTold = true;
      say(lanternCovered
        ? 'Covered. They cannot find the light. Back away…'
        : 'Frozen. They only walk while you watch…', 3000);
    }
    if (lanternCovered && d > 2.1) s.lostFor += dt;
    else if (!lanternCovered) s.lostFor = 0;
    if (walking) {
      s.repath -= dt;
      if (s.repath <= 0) {
        s.repath = 0.3;
        const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
        const cx = Math.floor(s.x), cy = Math.floor(s.y);
        const here = field[cy * maze.cols + cx];
        let best = null;
        for (const [ddx, ddy, w] of [[0,-1,0],[1,0,1],[0,1,2],[-1,0,3]]) {
          const cell = maze.at(cx, cy);
          if (!cell || cell.walls[w]) continue;
          const fd = field[(cy + ddy) * maze.cols + (cx + ddx)];
          if (fd >= 0 && fd < here && (!best || fd < best.fd))
            best = { x: cx + ddx + 0.5, y: cy + ddy + 0.5, fd };
        }
        s.wx = best ? best.x : player.x;
        s.wy = best ? best.y : player.y;
      }
      const wx = s.wx - s.x, wy = s.wy - s.y;
      const wl = Math.hypot(wx, wy);
      let moved = 0;
      if (wl > 0.03) {
        const vx = (wx / wl) * speed, vy = (wy / wl) * speed;
        for (const ang of [0, 0.5, -0.5, 1.0, -1.0]) {
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const nx = s.x + (vx * ca - vy * sa) * dt;
          const ny = s.y + (vx * sa + vy * ca) * dt;
          if (blocked(nx, ny)) continue;
          moved = Math.hypot(nx - s.x, ny - s.y);
          s.x = nx; s.y = ny; break;
        }
      }
      s.phase += moved * 4.4;
      if (moved > 0.001 && t > s.stepAt) {
        s.stepAt = t + 470;
        events.shoeSteps++;
        const pan = Math.max(-1, Math.min(1, (dx * -fy + dy * fx) / d));
        sfx.shoeStep(pan, Math.max(0, 1 - d / 5));
      }
    }
    // an unseen pair has not started yet: do not burn the whole
    // event behind a corner before the player ever sees the toes
    if (!s.told && s.ageFor > s.durSec - 2.5 && s.ageFor < 45)
      s.durSec = s.ageFor + 6;
    const distNow = Math.hypot(s.x - player.x, s.y - player.y);
    if (distNow < 0.85) { endRedShoes('arrived'); return; }
    if (s.lostFor > 3.5 || distNow > 5.8) { endRedShoes('lost'); return; }
    if (s.ageFor > s.durSec) endRedShoes('faded');
  } else if ((elapsed > 30 || level >= 1) && t > nextShoeAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.7) {
    if (!startRedShoes()) nextShoeAt = Math.max(t + 2500, dreadUntil + 150);
  }
}
function startStillOne() {
  if (state !== 'play' || stillOne) return false;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  // she must be seen standing there, or the first death of the
  // flame means nothing — sweep visible rays ahead first
  for (const ang of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1]) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
    for (const d of [4.2, 3.8, 4.6, 3.4, 3.0]) {
      const x = player.x + rx * d, y = player.y + ry * d;
      if (!blocked(x, y) && clearRay(player.x, player.y, x, y)) {
        spot = { x, y }; break;
      }
    }
    if (spot) break;
  }
  if (!spot) {
    const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
    for (const c of maze.cells) {
      const fd = field[c.y * maze.cols + c.x];
      if (fd < 4 || fd > 6) continue;
      const x = c.x + 0.5, y = c.y + 0.5;
      const dx = x - player.x, dy = y - player.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const score = ((dx * fx + dy * fy) / d) * 1.4 - Math.abs(fd - 5) * 0.2;
      if (!spot || score > spot.score) spot = { x, y, score };
    }
  }
  if (!spot || !claimDread('still-one', 15000)) return false;
  stillOne = { x: spot.x, y: spot.y, stage: 0, phase: 'lit', phaseFor: 0,
    ageFor: 0, unseenFor: 0, told: false, seenOnce: false };
  nextStillAt = now() + (settings.difficulty === 'nightmare' ? 62000
    : settings.difficulty === 'easy' ? 110000 : 86000) * (1 - rage() * 0.3)
    + Math.random() * 24000;
  events.stillOnes++;
  sfx.whisper(0, 0.5); events.whispers++;
  shake = Math.max(shake, 2.5);
  say('She is standing at the end of the corridor. She is not moving…', 3600);
  return true;
}
function endStillOne(kind) {
  if (!stillOne) return;
  const s = stillOne;
  stillOne = null; stillDim = 1;
  if (kind === 'vanished') {
    events.stillVanishes++;
    handprint = { x: s.x, y: s.y, until: now() + 9000 };
    events.handprints++;
    sfx.vanish(); sfx.breathBehind(); events.breaths++;
    shake = Math.max(shake, 6); redFlash = Math.max(redFlash, 0.32);
    say('Gone. Only a wet handprint — and breathing behind you…', 3600);
    armWatcher(true);
  } else {
    events.stillFades++;
    sfx.vanish();
    say('The corridor is empty again. It was never empty…', 3000);
  }
}
function updateStillOne(dt) {
  const t = now();
  // real elapsed time, not capped frame dt: self-play on a slow
  // renderer stretched the 2.4s lit phase past twelve seconds and
  // she never got to blow the flame out (same lesson as lantern-out)
  const realDt = lastStillAt ? Math.min(1, (t - lastStillAt) / 1000) : dt;
  lastStillAt = t;
  dt = Math.max(dt, realDt);
  if (state !== 'play') {
    if (state !== 'title') { stillOne = null; stillDim = 1; }
    return;
  }
  if (!stillOne) {
    stillDim += (1 - stillDim) * Math.min(1, dt * 3);
    if ((elapsed > 34 || level >= 1) && t > nextStillAt && t >= hushUntil
      && t > lanternOutUntil && nearestMonsterDist() > 1.8) {
      if (!startStillOne()) nextStillAt = Math.max(t + 2500, dreadUntil + 150);
    }
    return;
  }
  const s = stillOne;
  s.ageFor += dt;
  const dx = s.x - player.x, dy = s.y - player.y;
  const d = Math.max(0.01, Math.hypot(dx, dy));
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  const seen = (dx * fx + dy * fy) / d > 0.25 && d < 6.5
    && clearRay(player.x, player.y, s.x, s.y);
  if (seen) { s.unseenFor = 0; s.seenOnce = true; } else s.unseenFor += dt;
  if (d < 1.2) { endStillOne('vanished'); return; }
  if (d > 6.8 || (s.seenOnce && (s.unseenFor > 3.2 || s.ageFor > 30))) {
    endStillOne('faded'); return;
  }
  // around a corner she simply waits, standing, until you look at
  // her — self-play found the unseen-fade killing the event before
  // the first flame ever died. The clock starts when you see her.
  if (!s.seenOnce) { stillDim += (1 - stillDim) * Math.min(1, dt * 3); return; }
  // your own hand over the paper holds the flame — and holds her.
  // She can only walk in a darkness she made herself.
  if (lanternCovered) {
    if (!s.told) {
      s.told = true;
      say('Covered. She cannot blow out a flame you are holding…', 3200);
    }
    stillDim += (1 - stillDim) * Math.min(1, dt * 3);
    return;
  }
  const litFor = settings.difficulty === 'nightmare' ? 2.0
    : settings.difficulty === 'easy' ? 2.9 : 2.4;
  s.phaseFor += dt;
  if (s.phase === 'lit') {
    stillDim += (1 - stillDim) * Math.min(1, dt * 3.2);
    if (s.phaseFor > litFor) {
      s.phase = 'dark'; s.phaseFor = 0;
      sfx.lanternOut();
      const pan = Math.max(-1, Math.min(1, (dx * -fy + dy * fx) / d));
      sfx.shoeStep(pan, Math.max(0.2, 1 - d / 6)); // one wet step, in the dark
    }
  } else {
    stillDim += (0.03 - stillDim) * Math.min(1, dt * 7);
    if (s.phaseFor > 1.15) {
      s.phase = 'lit'; s.phaseFor = 0; s.stage++;
      events.stillSteps++;
      sfx.relight();
      shake = Math.max(shake, 3 + s.stage * 1.6);
      // one whole stride closer along the corridor, never inside
      // arm's reach — the third relight leaves her breathing-close
      const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
      const cx = Math.floor(s.x), cy = Math.floor(s.y);
      const here = field[cy * maze.cols + cx];
      let best = null;
      for (const [ddx, ddy, w] of [[0,-1,0],[1,0,1],[0,1,2],[-1,0,3]]) {
        const cell = maze.at(cx, cy);
        if (!cell || cell.walls[w]) continue;
        const fd = field[(cy + ddy) * maze.cols + (cx + ddx)];
        if (fd >= 0 && fd < here && (!best || fd < best.fd))
          best = { x: cx + ddx + 0.5, y: cy + ddy + 0.5, fd };
      }
      if (best) { s.x = best.x; s.y = best.y; }
      else { // same cell already: slide to arm's length and stop
        s.x = player.x + (dx / d) * 1.35;
        s.y = player.y + (dy / d) * 1.35;
      }
      const dNow = Math.hypot(s.x - player.x, s.y - player.y);
      if (s.stage >= 3 || dNow < 1.25) { endStillOne('vanished'); return; }
      say(s.stage === 1
        ? 'The flame catches. She is closer. She still is not moving…'
        : 'Closer. Cover the lantern — or do not let it die again…', 3400);
    }
  }
}
function startSplashWalk() {
  if (state !== 'play' || splashWalk) return false;
  // BFS parent chain from your cell: the route is a real corridor
  // walk, never through a wall, and it ends where you stand now
  const pcx = Math.floor(player.x), pcy = Math.floor(player.y);
  const dist = new Array(maze.cols * maze.rows).fill(-1);
  const parent = new Array(maze.cols * maze.rows).fill(-1);
  const queue = [[pcx, pcy]];
  dist[pcy * maze.cols + pcx] = 0;
  while (queue.length) {
    const [x, y] = queue.shift();
    const cell = maze.at(x, y);
    for (const [dx, dy, w] of [[0,-1,0],[1,0,1],[0,1,2],[-1,0,3]]) {
      if (cell.walls[w]) continue;
      const nx = x + dx, ny = y + dy;
      if (dist[ny * maze.cols + nx] === -1) {
        dist[ny * maze.cols + nx] = dist[y * maze.cols + x] + 1;
        parent[ny * maze.cols + nx] = y * maze.cols + x;
        queue.push([nx, ny]);
      }
    }
  }
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let best = null;
  for (const c of maze.cells) {
    const fd = dist[c.y * maze.cols + c.x];
    if (fd < 6 || fd > 9) continue;
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.max(0.01, Math.hypot(dx, dy));
    // prefer a start you can see rippling toward you
    const score = ((dx * fx + dy * fy) / d) * 1.6 - Math.abs(fd - 7.5) * 0.25
      + Math.random() * 0.5;
    if (!best || score > best.score) best = { c, fd, score };
  }
  if (!best) return false; // no route: do not burn the dread slot
  const route = [];
  let cur = best.c.y * maze.cols + best.c.x;
  while (cur !== -1) {
    route.push({ x: (cur % maze.cols) + 0.5, y: Math.floor(cur / maze.cols) + 0.5 });
    cur = parent[cur];
  }
  if (!claimDread('splash-walk', 11000)) return false;
  splashWalk = { route, idx: -1, stepFor: 0, told: false,
    tx: player.x, ty: player.y };
  nextSplashAt = now() + (settings.difficulty === 'nightmare' ? 60000
    : settings.difficulty === 'easy' ? 108000 : 84000) * (1 - rage() * 0.3)
    + Math.random() * 24000;
  events.splashWalks++;
  return true;
}
function endSplashWalk() {
  if (!splashWalk) return;
  const s = splashWalk;
  splashWalk = null;
  const d = Math.hypot(player.x - s.tx, player.y - s.ty);
  if (d < 1.15) {
    // the last ring opens at your feet and she rises out of it,
    // face first — then she is behind you, breathing. No damage.
    events.splashRises++;
    handprint = { x: s.tx, y: s.ty, until: now() + 9000 };
    events.handprints++;
    sfx.splashStep(0, 1); sfx.breathBehind(); events.breaths++;
    shake = Math.max(shake, 7); redFlash = Math.max(redFlash, 0.38);
    say('She rose out of the water at your feet. She is behind you now…', 3600);
    armWatcher(true);
  } else if (d < 3.2) {
    // you left, but not far enough: she surfaces where you stood
    // and comes for you from your own footprints, stunned a beat
    events.splashSurfaced++;
    const m = monsters.reduce((a, b) =>
      Math.hypot(player.x - a.x, player.y - a.y)
        < Math.hypot(player.x - b.x, player.y - b.y) ? a : b);
    m.x = s.tx; m.y = s.ty; m.wx = s.tx; m.wy = s.ty;
    m.mode = 'chase'; m.repath = 0; m.revealed = 1; m.lunge = 0.7;
    m.stunUntil = Math.max(m.stunUntil, now() + 1200);
    sfx.splashStep(0, 0.8); sfx.whisper(0, 0.9); events.whispers++;
    shake = Math.max(shake, 5);
    say('She surfaced where you were standing. Run — sideways…', 3400);
  } else {
    events.splashDodged++;
    sfx.vanish();
    say('The last ring opened on empty water. You left in time…', 3200);
  }
}
function updateSplashWalk(dt) {
  const t = now();
  // real elapsed time, like the still one: a slow renderer must
  // not stretch her steps into slow motion
  const realDt = lastSplashAt ? Math.min(1, (t - lastSplashAt) / 1000) : dt;
  lastSplashAt = t;
  dt = Math.max(dt, realDt);
  splashRings = splashRings.filter((r) => t - r.bornAt < 3000);
  if (state !== 'play') {
    if (state !== 'title') splashWalk = null;
    return;
  }
  if (!splashWalk) {
    if ((elapsed > 32 || level >= 1) && t > nextSplashAt && t >= hushUntil
      && t > lanternOutUntil && nearestMonsterDist() > 1.8) {
      if (!startSplashWalk()) nextSplashAt = Math.max(t + 2500, dreadUntil + 150);
    }
    return;
  }
  const s = splashWalk;
  const interval = (settings.difficulty === 'nightmare' ? 0.58
    : settings.difficulty === 'easy' ? 0.92 : 0.72) * (1 - rage() * 0.22);
  s.stepFor += dt;
  while (s.stepFor >= interval) {
    s.stepFor -= interval;
    s.idx++;
    if (s.idx >= s.route.length) { endSplashWalk(); return; }
    const cell = s.route[s.idx];
    const last = s.idx === s.route.length - 1;
    const px = last ? s.tx : cell.x, py = last ? s.ty : cell.y;
    splashRings.push({ x: px, y: py, bornAt: t, final: last });
    if (splashRings.length > 14) splashRings.shift();
    events.splashSteps++;
    const dx = px - player.x, dy = py - player.y;
    const d = Math.max(0.01, Math.hypot(dx, dy));
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    const pan = Math.max(-1, Math.min(1, (dx * -fy + dy * fx) / d));
    sfx.splashStep(pan, Math.max(0.08, 1 - d / 8));
    if (!s.told) {
      s.told = true;
      shake = Math.max(shake, 2.5);
      say('Ripples. Something is walking through the water toward where you stand…', 3600);
    } else if (s.route.length - s.idx === 3) {
      say('Three rings away. Leave this spot — sideways, not back…', 3000);
    }
    if (last) { endSplashWalk(); return; }
  }
}
function startPaperEffigy() {
  if (state !== 'play' || paperEffigy) return false;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  // she must be discovered standing there, back of the head first:
  // sweep visible rays ahead before falling back to a corridor cell
  for (const ang of [0, 0.32, -0.32, 0.65, -0.65, 1.0, -1.0]) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rx = fx * ca - fy * sa, ry = fx * sa + fy * ca;
    for (const d of [4.1, 3.7, 4.5, 3.3, 2.9]) {
      const x = player.x + rx * d, y = player.y + ry * d;
      if (!blocked(x, y) && clearRay(player.x, player.y, x, y)) {
        spot = { x, y }; break;
      }
    }
    if (spot) break;
  }
  if (!spot) {
    const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
    for (const c of maze.cells) {
      const fd = field[c.y * maze.cols + c.x];
      if (fd < 4 || fd > 6) continue;
      const x = c.x + 0.5, y = c.y + 0.5;
      const dx = x - player.x, dy = y - player.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const dot = (dx * fx + dy * fy) / d;
      // self-play: the fallback once put her behind a wall while the
      // message told you to stare at her. Front-ish or not at all.
      if (dot < 0.15) continue;
      const score = dot * 1.5 - Math.abs(fd - 5) * 0.2;
      if (!spot || score > spot.score) spot = { x, y, score };
    }
  }
  if (!spot || !claimDread('paper-effigy', 16000)) return false;
  paperEffigy = { x: spot.x, y: spot.y, bornAt: now(), ageFor: 0,
    head: 0, unseenFor: 0, seenOnce: false, steps: 0,
    side: Math.random() < 0.5 ? -1 : 1,
    told: false, creakStage: 0, hop: 0 };
  nextEffigyAt = now() + (settings.difficulty === 'nightmare' ? 62000
    : settings.difficulty === 'easy' ? 112000 : 88000) * (1 - rage() * 0.3)
    + Math.random() * 24000;
  events.paperEffigies++;
  const dx = spot.x - player.x, dy = spot.y - player.y;
  const d = Math.max(0.01, Math.hypot(dx, dy));
  const pan = Math.max(-1, Math.min(1, (dx * -fy + dy * fx) / d));
  sfx.paperCreak(pan, Math.max(0.2, 1 - d / 6), 0.12);
  shake = Math.max(shake, 2.5);
  say('A paper effigy. Its head is turned away. Keep your eyes on it…', 3800);
  return true;
}
function endPaperEffigy(kind) {
  if (!paperEffigy) return;
  const e = paperEffigy;
  paperEffigy = null;
  if (kind === 'arrival') {
    events.effigyArrivals++;
    handprint = { x: e.x, y: e.y, until: now() + 9000 };
    events.handprints++;
    sfx.paperStep(0, 1); sfx.breathBehind(); events.breaths++;
    sfx.whisper(Math.random() < 0.5 ? -0.9 : 0.9, 1); events.whispers++;
    shake = Math.max(shake, 7); redFlash = Math.max(redFlash, 0.36);
    say('The painted face reached you. She is behind you now…', 3600);
    armWatcher(true);
  } else {
    events.effigyFades++;
    sfx.paperCreak(0, 0.35, 0.05); sfx.vanish();
    say('The rain folded the paper bride. Do not look for the pieces…', 3200);
  }
}
function effigyStepTowardPlayer(e) {
  const dx = player.x - e.x, dy = player.y - e.y;
  const d = Math.max(0.01, Math.hypot(dx, dy));
  const hop = Math.min(0.74, Math.max(0.28, d - 1.02));
  const nx = e.x + (dx / d) * hop, ny = e.y + (dy / d) * hop;
  if (!blocked(nx, ny) && clearRay(e.x, e.y, nx, ny)) {
    e.x = nx; e.y = ny; return true;
  }
  // around a corner she hops cell to cell along the real corridor,
  // never through stone: BFS from your cell, one parent step back
  const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
  const cx = Math.floor(e.x), cy = Math.floor(e.y);
  const here = field[cy * maze.cols + cx];
  let best = null;
  for (const [ddx, ddy, w] of [[0,-1,0],[1,0,1],[0,1,2],[-1,0,3]]) {
    const cell = maze.at(cx, cy);
    if (!cell || cell.walls[w]) continue;
    const fd = field[(cy + ddy) * maze.cols + (cx + ddx)];
    if (fd >= 0 && fd < here && (!best || fd < best.fd))
      best = { x: cx + ddx + 0.5, y: cy + ddy + 0.5, fd };
  }
  if (!best) return false;
  const bd = Math.max(0.01, Math.hypot(best.x - e.x, best.y - e.y));
  const move = Math.min(0.74, bd);
  e.x += (best.x - e.x) / bd * move;
  e.y += (best.y - e.y) / bd * move;
  return true;
}
function updatePaperEffigy(dt) {
  const t = now();
  // real elapsed time: a slow renderer must not give her extra
  // seconds of your averted eyes, nor freeze her paper head
  const realDt = lastEffigyAt ? Math.min(1, (t - lastEffigyAt) / 1000) : dt;
  lastEffigyAt = t;
  dt = Math.max(dt, realDt);
  if (state !== 'play') {
    if (state !== 'title') paperEffigy = null;
    return;
  }
  if (!paperEffigy) {
    if ((elapsed > 36 || level >= 1) && t > nextEffigyAt && t >= hushUntil
      && t > lanternOutUntil && nearestMonsterDist() > 1.8) {
      if (!startPaperEffigy()) nextEffigyAt = Math.max(t + 2500, dreadUntil + 150);
    }
    return;
  }
  const e = paperEffigy;
  e.ageFor += dt;
  e.hop = Math.max(0, e.hop - dt * 2.4);
  const dx = e.x - player.x, dy = e.y - player.y;
  const d = Math.max(0.01, Math.hypot(dx, dy));
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  const dot = (dx * fx + dy * fy) / d;
  const pan = Math.max(-1, Math.min(1, (dx * -fy + dy * fx) / d));
  const seen = dot > 0.38 && d < 7.2 && Math.abs(player.pitch) < 0.78
    && !lanternCovered && lanternLevel > 0.18
    && clearRay(player.x, player.y, e.x, e.y);
  if (d < 1.12) { endPaperEffigy('arrival'); return; }
  if (d > 7.4 || e.ageFor > 34
    || (e.seenOnce && e.unseenFor > 7.5 && d > 5.4)) {
    endPaperEffigy('faded'); return;
  }
  if (seen) {
    e.seenOnce = true;
    e.unseenFor = 0;
    // your gaze pins the paper neck. It trembles, but it cannot turn.
    e.head = Math.max(0, e.head - dt * 0.055);
    if (e.head < 0.3) e.creakStage = 0;
    if (!e.told && e.head > 0.18) {
      e.told = true;
      say('Staring holds her head. Back away — do not look away…', 3400);
    }
    return;
  }
  if (!e.seenOnce) return; // around a corner she waits to be found
  e.unseenFor += dt;
  const blindRun = held.has('shift')
    && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown'].some((k) => held.has(k));
  const turnRate = (settings.difficulty === 'nightmare' ? 0.52
    : settings.difficulty === 'easy' ? 0.34 : 0.43)
    * (1 + rage() * 0.35) * (lanternCovered ? 1.22 : 1)
    * (blindRun ? 1.3 : 1);
  e.head = Math.min(1, e.head + dt * turnRate);
  const stage = e.head > 0.72 ? 2 : e.head > 0.34 ? 1 : 0;
  if (stage > e.creakStage) {
    e.creakStage = stage;
    events.effigyHeadTurns++;
    sfx.paperCreak(pan, Math.max(0.18, 1 - d / 6.5), e.head);
    shake = Math.max(shake, 2 + stage * 1.4);
    say(stage === 1
      ? 'Paper is creaking. Her head is turning…'
      : 'One painted eye is on you. Look at her — now…', 3000);
  }
  const stepDelay = (settings.difficulty === 'nightmare' ? 0.62
    : settings.difficulty === 'easy' ? 1.05 : 0.82) * (1 - rage() * 0.25);
  if (e.head >= 1 && e.unseenFor > stepDelay) {
    if (!effigyStepTowardPlayer(e)) { endPaperEffigy('faded'); return; }
    e.steps++;
    events.effigySteps++;
    e.hop = 1;
    e.head = 0.42; // the hop snaps her face half away, ready to turn again
    e.creakStage = 1;
    e.unseenFor = 0;
    sfx.paperStep(pan, Math.max(0.25, 1 - d / 6));
    shake = Math.max(shake, 4.5);
    const dNow = Math.hypot(e.x - player.x, e.y - player.y);
    if (dNow < 1.18) { endPaperEffigy('arrival'); return; }
    say('She hopped closer while you were not looking…', 3200);
  }
}
function updateDread(dt) {
  const t = now();
  // rain level chases the hush: dies fast, returns like a held breath let go
  if (shadowCross) {
    shadowCross.x += shadowCross.vx * dt;
    shadowCross.y += shadowCross.vy * dt;
    if (t > shadowCross.until) shadowCross = null;
  }
  const rainTarget = t < hushUntil ? 0 : 1;
  rainLevel += (rainTarget - rainLevel) * Math.min(1, dt * (rainTarget ? 1.6 : 10));
  updatePaperPress(dt); // rain direction must chase even mid-scare
  if (state !== 'play') return;
  if ((elapsed > 25 || level >= 1) && t > nextHushAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.4) {
    if (!startHush()) nextHushAt = Math.max(t + 2500, dreadUntil + 150);
  }
  if (crySource) {
    const d = Math.hypot(player.x - crySource.x, player.y - crySource.y);
    if (d < 2.0) { // you followed the sound. It stops. She is behind you now.
      crySource = null;
      sfx.breathBehind(); events.breaths++;
      shake = Math.max(shake, 4);
      say('The crying stopped. It was directions, not a person…', 3000);
      armWatcher(true);
    } else if (t > crySource.until) crySource = null;
  } else if ((elapsed > 16 || level >= 1) && t > nextCryAt && t >= hushUntil) {
    if (!startCry()) nextCryAt = Math.max(t + 2500, dreadUntil + 150);
  }
  // turn tracking: a whip-turn while armed means you looked at her
  let dyaw = player.yaw - lastYaw;
  while (dyaw > Math.PI) dyaw -= Math.PI * 2;
  while (dyaw < -Math.PI) dyaw += Math.PI * 2;
  lastYaw = player.yaw;
  // decaying turn accumulator (game-time, so low-fps devices and
  // keyboard Q/E turns count too, not only a mouse whip)
  turnAcc = turnAcc * Math.exp(-dt * 0.9) + Math.abs(dyaw);
  if (watcher) {
    const dx = watcher.x - player.x, dy = watcher.y - player.y;
    const d = Math.hypot(dx, dy);
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    const dot = d > 0.01 ? (dx * fx + dy * fy) / d : 1;
    if (dot > 0.72 && d < 4.5) watcher.stare += dt; else watcher.stare = 0;
    if (watcher.stare > 1.7 || d < 1.05 || t > watcher.until) vanishWatcher();
  } else if (t < watcherArmedUntil) {
    if (turnAcc > 1.55) spawnWatcher(); // ~90 degrees: you looked
  } else if ((elapsed > 20 || level >= 1) && t > nextWatcherArmAt && t >= hushUntil) {
    if (!armWatcher()) nextWatcherArmAt = Math.max(t + 2500, dreadUntil + 150);
  }
  if (watcherArmedUntil && t >= watcherArmedUntil && !watcher) {
    watcherArmedUntil = 0; // you didn't turn. She breathes, and goes.
    sfx.breathBehind(); events.breaths++;
    say('You did not turn around. Smart.', 2200);
  }
  // second shadow: grows beside yours while you face forward;
  // a whip-turn to look at it banishes it (and costs you a whisper)
  if (secondShadow) {
    if (t > secondShadow.until) vanishSecondShadow(false);
    else if (t - secondShadow.bornAt > 1500 && turnAcc > 1.25) vanishSecondShadow(true);
  } else if ((elapsed > 22 || level >= 1) && t > nextShadowAt && t >= hushUntil
    && t > lanternOutUntil && nearestMonsterDist() > 1.6) {
    if (!startSecondShadow()) nextShadowAt = Math.max(t + 2500, dreadUntil + 150);
  }
  updateScratchTrail();
  updateWetWriting();
  updatePuddleFace(dt);
  updateMirrorWalker(dt);
  updatePaperTrail(dt);
  updateWallFace(dt);
  updateCeilFace();
  updateCrawler(dt);
  updateRedShoes(dt);
  updateStillOne(dt);
  updateSplashWalk(dt);
  updatePaperEffigy(dt);
}

// ---------- hair curtain + standing-still dread ----------
function spawnHairCurtain() {
  if (state !== 'play' || hairCurtain) return false;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 1.9 || d > 3.9) continue;
    const dot = (dx * fx + dy * fy) / d;
    if (dot < 0.45 || !clearRay(player.x, player.y, x, y)) continue;
    const score = dot * 2 - Math.abs(d - 2.8) * 0.3;
    if (!spot || score > spot.score) spot = { x, y, score };
  }
  if (!spot) { // facing a wall: it hangs between you and the stone
    let wallD = 4;
    for (let d = 0.3; d < 4; d += 0.05)
      if (blocked(player.x + fx * d, player.y + fy * d)) { wallD = d; break; }
    const d = Math.max(1.25, wallD - 0.45);
    spot = { x: player.x + fx * d, y: player.y + fy * d };
  }
  if (!claimDread('hair', 6000)) return false;
  hairCurtain = { x: spot.x, y: spot.y, yaw: player.yaw,
    bornAt: now(), until: now() + 20000, seed: Math.random() * 1000 };
  nextHairAt = now() + 55000 + Math.random() * 30000;
  events.hairCurtains++;
  sfx.hairBrush(0.4);
  say('Hair. Hanging across the corridor. It is swaying toward you…', 3400);
  return true;
}
function touchHairCurtain() {
  if (!hairCurtain) return false;
  hairCurtain = null;
  events.hairTouches++;
  sfx.hairBrush(1); sfx.breathBehind(); events.breaths++;
  sfx.whisper(Math.random() < 0.5 ? -0.9 : 0.9, 1); events.whispers++;
  shake = Math.max(shake, 6); redFlash = Math.max(redFlash, 0.25);
  say('It parted for you. Something let you through…', 3000);
  return true;
}
function updateHairAndIdle() {
  const t = now();
  if (state !== 'play') return;
  if (hairCurtain) {
    if (t > hairCurtain.until) hairCurtain = null;
    else if (Math.hypot(player.x - hairCurtain.x, player.y - hairCurtain.y) < 0.62)
      touchHairCurtain();
  } else if ((elapsed > 14 || level >= 1) && t > nextHairAt && t >= hushUntil) {
    if (!spawnHairCurtain()) nextHairAt = Math.max(t + 2500, dreadUntil + 150);
  }
  // idle dread: no steps and no looking around means she comes to you
  let dyaw = player.yaw - lastIdleYaw;
  while (dyaw > Math.PI) dyaw -= Math.PI * 2;
  while (dyaw < -Math.PI) dyaw += Math.PI * 2;
  if (Math.abs(dyaw) > 0.03) { lastIdleYaw = player.yaw; lastMoveAt = t; }
  // trying to move counts, even pressed against a wall in the dark
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']
    .some((k) => held.has(k)) || joy) lastMoveAt = t;
  const stillFor = (t - lastMoveAt) / 1000;
  if (lanternCovered) { idleStage = 0; return; } // covered stillness is hiding, not idling
  if (stillFor < 1.2) { idleStage = 0; return; }
  if (elapsed < 10 && level < 1) return;
  if (t < idleCooldownUntil || t < ambushUntil || t < invulnUntil) return;
  const warnAt = settings.difficulty === 'nightmare' ? 4
    : settings.difficulty === 'easy' ? 7 : 5.5;
  const summonAt = warnAt + (settings.difficulty === 'nightmare' ? 3.5 : 4);
  if (idleStage === 0 && stillFor > warnAt) {
    idleStage = 1; events.idleWarns++;
    sfx.breathBehind(); events.breaths++;
    shake = Math.max(shake, 3);
    say('Standing still does not hide you. She can hear you breathing…', 3200);
  } else if (idleStage === 1 && stillFor > summonAt) {
    idleStage = 2; events.idleSummons++;
    idleCooldownUntil = t + 30000;
    if (!armWatcher(true) && !relightApproach()) {
      sfx.whisper(0, 1); events.whispers++;
      say('She is behind you now. Move.', 2800);
    }
  }
}

// ---------- storm events: lightning silhouette + lantern-out whisper ----------
function placeSilhouette() {
  // Prefer the truth: if a Warden is actually in view, the flash
  // silhouettes HER, where she really stands.
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let best = null;
  for (const m of monsters) {
    const dx = m.x - player.x, dy = m.y - player.y;
    const d = Math.hypot(dx, dy);
    const dot = d > 0.01 ? (dx * fx + dy * fy) / d : 1;
    if (d < 8.5 && dot > 0.15 && clearRay(player.x, player.y, m.x, m.y)) {
      if (!best || d < best.d) best = { x: m.x, y: m.y, d, apparition: false };
    }
  }
  if (best) return best;
  // Otherwise the storm shows you something that is not there — yet:
  // a motionless figure down the corridor, gone with the flash.
  // It never moves, never collides, never deals damage; it only
  // teaches you that the dark ahead of you is occupied. Search every
  // visible cell centre in front of you, not just straight ahead —
  // corridors turn, and the figure stands where the flash can see it.
  let spot = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 2.0 || d > 5.6) continue;
    const dot = (dx * fx + dy * fy) / d;
    if (dot < 0.30) continue;
    if (!clearRay(player.x, player.y, x, y)) continue;
    const score = dot * 2 - Math.abs(d - 3.4) * 0.25;
    if (!spot || score > spot.score) spot = { x, y, d, apparition: true, score };
  }
  if (spot) return spot;
  // Facing a dead-end wall: the lightning throws her shadow onto it,
  // huge and still, between you and the stone. Always lands.
  let wallD = 6;
  for (let d = 0.3; d < 6; d += 0.05) {
    if (blocked(player.x + fx * d, player.y + fy * d)) { wallD = d; break; }
  }
  const d = Math.max(1.15, wallD - 0.38);
  return { x: player.x + fx * d, y: player.y + fy * d, d,
    apparition: true, shadow: true,
    scale: Math.max(0.55, Math.min(1.5, d / 2.1)) };
}
function triggerLightning() {
  lightning = 1;
  events.bolts++;
  nextBoltAt = now() + 7000 + Math.random() * 10000;
  sfx.thunder(0.35 + Math.random() * 1.3);
  if (state === 'play') {
    const spot = placeSilhouette();
    // the storm's invented figure waits its turn; her real body does not
    if (spot && (!spot.apparition || claimDread('apparition', 4000, false, false))) {
      silhouette = { ...spot, until: now() + 720 };
      events.silhouettes++;
      if (spot.apparition) events.apparitions++;
    }
  }
  // the double-strobe: dark, figure, dark, figure closer to the eye
  if (Math.random() < 0.55) setTimeout(() => {
    if (menuOpen || state === 'scare') return;
    lightning = Math.max(lightning, 0.85);
    if (silhouette) silhouette.until = Math.max(silhouette.until, now() + 480);
  }, 140);
}
function startLanternOut() {
  if (state !== 'play' || now() < ambushUntil) return false;
  if (!claimDread('lantern-out', 7500)) return false;
  const dur = settings.difficulty === 'nightmare' ? 3400
    : settings.difficulty === 'easy' ? 2200 : 2800;
  lanternOutUntil = now() + dur;
  lanternWasOut = true;
  lanternWhisperStage = 1;
  const gap = (settings.difficulty === 'nightmare' ? 26000
    : settings.difficulty === 'easy' ? 52000 : 38000) * (1 - rage() * 0.35);
  nextLanternOutAt = now() + gap + Math.random() * 14000;
  events.lanternOuts++;
  sfx.lanternOut();
  // Both whispers are timer-scheduled, not frame-scheduled: even if
  // she catches you mid-darkness, the second one still lands.
  const side = Math.random() < 0.5 ? -0.92 : 0.92;
  setTimeout(() => {
    if (state !== 'play' && state !== 'scare') return;
    sfx.whisper(side, 0.65); events.whispers++;
  }, 420);
  setTimeout(() => {
    if (lanternWhisperStage !== 1) return;
    lanternWhisperStage = 2; // second whisper: other ear, closer
    if (state !== 'play' && state !== 'scare') return;
    sfx.whisper(-side, 1); events.whispers++;
    shake = Math.max(shake, 4);
  }, Math.max(600, dur - 1150));
  shake = Math.max(shake, 3);
  say('The lantern died. A whisper, right beside your ear…', 2800);
  return true;
}
// Pan/closeness of the nearest Warden relative to where you face.
function monsterEar() {
  let best = null;
  for (const m of monsters) {
    const dx = m.x - player.x, dy = m.y - player.y;
    const d = Math.hypot(dx, dy);
    if (!best || d < best.d) best = { dx, dy, d };
  }
  if (!best) return { pan: 0, close: 0.4, d: 99 };
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  const right = (best.dx * -fy + best.dy * fx) / Math.max(best.d, 0.01);
  return { pan: Math.max(-0.92, Math.min(0.92, right)),
    close: Math.max(0.15, Math.min(1, 1.15 - best.d / 9)), d: best.d };
}
function echoStep(extra = false) {
  const ear = monsterEar();
  sfx.echoStep(ear.pan, extra ? Math.min(1, ear.close + 0.25) : ear.close);
  if (extra) events.extraSteps++; else events.echoSteps++;
  if (!echoTold) {
    echoTold = true;
    say('Your footsteps have an echo. It is half a beat behind you…', 3200);
  }
}
function spawnFootprint(x, y, yaw) {
  const fx = Math.sin(yaw), fy = Math.cos(yaw);
  const side = printSide; printSide = -printSide;
  footprints.push({ x: x - fy * 0.13 * side, y: y + fx * 0.13 * side,
    yaw, side, bornAt: now() });
  if (footprints.length > 42) footprints.shift();
  events.footprints++;
  return footprints[footprints.length - 1];
}
function updateFootprints() {
  const t = now();
  footprints = footprints.filter((p) => t - p.bornAt < 15000);
  if (state !== 'play') return;
  const mimic = elapsed > 18 || level >= 1 || rage() > 0.10;
  if (mimic) {
    // prints surface on your own trail, 1.6s behind you: she walks
    // where you walked, at your pace, whether you look or not
    while (trailCrumbs.length && t - trailCrumbs[0].at > 1600) {
      const c = trailCrumbs.shift();
      spawnFootprint(c.x, c.y, c.yaw);
    }
  } else if (trailCrumbs.length > 24) trailCrumbs.splice(0, trailCrumbs.length - 24);
  if (!printsTold && footprints.length >= 2) {
    const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
    for (const p of footprints) {
      const dx = p.x - player.x, dy = p.y - player.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.6 || d > 5.0 || t - p.bornAt < 300) continue;
      if ((dx * fx + dy * fy) / d > 0.35 && clearRay(player.x, player.y, p.x, p.y)) {
        printsTold = true; events.printSightings++;
        sfx.whisper(Math.random() < 0.5 ? -0.8 : 0.8, 0.75); events.whispers++;
        shake = Math.max(shake, 3);
        say('Wet footprints. Bare feet. They are following your path…', 3400);
        break;
      }
    }
  }
}
// She uses the darkness: when the flame catches again she is standing
// in your corridor, closer than she was — never on top of you, never
// behind a wall, and only if she was far enough to need the trick.
function relightApproach() {
  if (state !== 'play' || now() < ambushUntil || now() < invulnUntil) return false;
  if (nearestMonsterDist() < 4.2) return false;
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  let spot = null;
  for (const c of maze.cells) {
    const x = c.x + 0.5, y = c.y + 0.5;
    const dx = x - player.x, dy = y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 2.2 || d > 3.8) continue;
    const dot = (dx * fx + dy * fy) / d;
    if (dot < -0.35) continue; // front preferred by score; side corridor still lands
    if (!clearRay(player.x, player.y, x, y)) continue;
    const score = dot * 2 - Math.abs(d - 3.0) * 0.3;
    if (!spot || score > spot.score) spot = { x, y, score };
  }
  if (!spot) {
    // facing a wall: she is around the corner instead — three to five
    // corridor steps away by maze path, close enough to hear hopping
    const field = bfsDistances(maze, Math.floor(player.x), Math.floor(player.y));
    for (const c of maze.cells) {
      const pd = field[c.y * maze.cols + c.x];
      if (pd < 3 || pd > 5) continue;
      const x = c.x + 0.5, y = c.y + 0.5;
      const d = Math.hypot(x - player.x, y - player.y);
      if (d < 1.6) continue;
      const dot = ((x - player.x) * fx + (y - player.y) * fy) / d;
      const score = dot - Math.abs(pd - 4) * 0.15;
      if (!spot || score > spot.score) spot = { x, y, score };
    }
  }
  if (!spot) return false;
  monster = monsters.reduce((a, b) =>
    Math.hypot(player.x - a.x, player.y - a.y) < Math.hypot(player.x - b.x, player.y - b.y) ? a : b);
  monster.x = spot.x; monster.y = spot.y;
  monster.wx = player.x; monster.wy = player.y;
  monster.revealed = 1; monster.lunge = 0.8; monster.repath = 0;
  monster.mode = 'chase';
  events.relightApproaches++;
  shake = Math.max(shake, 5);
  return true;
}
function updateStormEvents(dt) {
  const t = now();
  // lantern flame level chases its target: dies fast, relights slow
  const out = t < lanternOutUntil;
  const target = out ? 0.02 : lanternCovered ? 0.06 : 1;
  const rate = out || lanternCovered ? 6.5 : 2.6;
  // real elapsed time, not capped frame dt: on a slow device the flame
  // must still die when the whisper timers say it died (self-play found
  // the lantern alive at 0.95 long after it was supposed to be out)
  const realDt = lastStormAt ? Math.min(1, (t - lastStormAt) / 1000) : dt;
  lastStormAt = t;
  lanternLevel += (target - lanternLevel) * Math.min(1, Math.max(dt, realDt) * rate);
  if (!out && lanternWasOut && lanternLevel > 0.25) {
    lanternWasOut = false; // the flame catches again
    sfx.relight();
    const closer = relightApproach(); // make the warning true
    say(closer ? 'The flame catches. She is closer than she was.'
      : 'The flame catches. The dark lets go of you — for now.', 2400);
  }
  if (state === 'play' && elapsed > 12 && t > nextLanternOutAt) {
    // never stack it on a catch or an ambush — postpone instead
    if (!lanternCovered && nearestMonsterDist() > 1.25 && t > ambushUntil && t > invulnUntil) startLanternOut();
    else nextLanternOutAt = Math.max(t + 2500, dreadUntil + 150);
  }
  if (silhouette && t > silhouette.until) silhouette = null;
}

// ---------- input: WASD + mouse look (pointer lock / drag), touch ----------
const held = new Set();
let joy = null, lookDrag = null;
addEventListener('keydown', (e) => {
  startAmbience();
  const k = e.key.toLowerCase();
  if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
  held.add(k);
  if (k === 'm') showMap = !showMap;
  if (k === 'f' && !e.repeat) toggleCover();
  if (k === 'v') {
    thirdPerson = !thirdPerson;
    settings.view = thirdPerson ? 'third' : 'first';
    applySettings();
    say(thirdPerson ? 'Third person' : 'First person', 1200);
  }
  if (k === 'escape') toggleMenuEsc();
  if (state === 'title' && (k === ' ' || k === 'enter')) loadLevel(0);
  else if (state === 'won' && (k === ' ' || k === 'enter')) loadLevel(level + 1);
  else if (state === 'dead' && (k === ' ' || k === 'enter')) loadLevel(level);
  else if (k === 'r' && state === 'play') loadLevel(level);
});
let lastEscAt = 0;
function toggleMenuEsc() {
  // debounced so key-repeat cannot double-toggle the menu
  if (now() - lastEscAt < 550) return;
  lastEscAt = now();
  setMenu(!menuOpen);
}
addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
canvas.addEventListener('click', () => {
  startAmbience();
  if (state === 'title') { loadLevel(0); return; }
  if (state === 'won') { loadLevel(level + 1); return; }
  if (state === 'dead') { loadLevel(level); return; }
  if (state === 'play' && document.pointerLockElement !== canvas && !shotMode) {
    canvas.requestPointerLock?.();
  }
});
addEventListener('mousemove', (e) => {
  const sens = settings.sens / 100;
  if (document.pointerLockElement === canvas && state === 'play') {
    player.yaw -= e.movementX * 0.0023 * sens;
    player.pitch = Math.max(-0.9, Math.min(0.9, player.pitch - e.movementY * 0.0023 * sens));
  } else if (lookDrag && state === 'play') {
    player.yaw -= (e.clientX - lookDrag.x) * 0.005 * sens;
    player.pitch = Math.max(-0.9, Math.min(0.9, player.pitch - (e.clientY - lookDrag.y) * 0.005 * sens));
    lookDrag = { x: e.clientX, y: e.clientY };
  }
});
canvas.addEventListener('pointerdown', (e) => {
  startAmbience();
  const r = canvas.getBoundingClientRect();
  const px = (e.clientX - r.left) * (W / r.width);
  if (e.pointerType === 'touch' && px < W / 2) {
    joy = { x: px, y: (e.clientY - r.top) * (H / r.height), dx: 0, dy: 0 };
  } else if (e.pointerType !== 'touch') {
    lookDrag = { x: e.clientX, y: e.clientY };
  } else {
    lookDrag = { x: e.clientX, y: e.clientY };
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (joy && e.pointerType === 'touch') {
    const r = canvas.getBoundingClientRect();
    joy.dx = (e.clientX - r.left) * (W / r.width) - joy.x;
    joy.dy = (e.clientY - r.top) * (H / r.height) - joy.y;
  }
});
addEventListener('pointerup', () => { joy = null; lookDrag = null; });

function blocked(nx, ny) {
  const r = 0.30;
  const cx = Math.floor(nx), cy = Math.floor(ny);
  for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
    const c = maze.at(x, y);
    if (!c) { if (nx > x - r && nx < x + 1 + r && ny > y - r && ny < y + 1 + r) return true; continue; }
    const segs = [];
    if (c.walls[0]) segs.push([x, y, x + 1, y]);
    if (c.walls[1]) segs.push([x + 1, y, x + 1, y + 1]);
    if (c.walls[2]) segs.push([x, y + 1, x + 1, y + 1]);
    if (c.walls[3]) segs.push([x, y, x, y + 1]);
    for (const [x1, y1, x2, y2] of segs) {
      const dx = x2 - x1, dy = y2 - y1;
      const t = Math.max(0, Math.min(1, ((nx - x1) * dx + (ny - y1) * dy) / (dx * dx + dy * dy)));
      const ddx = nx - (x1 + t * dx), ddy = ny - (y1 + t * dy);
      if (ddx * ddx + ddy * ddy < r * r) return true;
    }
  }
  return false;
}

let lastCell = '0,0';
function update(dt) {
  if (state === 'scare') {
    if (now() > scareUntil) afterScare();
    return;
  }
  if (state !== 'play') return;
  elapsed = (now() - startTime) / 1000;
  if (held.has('arrowleft') || held.has('q')) player.yaw += dt * 2.1;
  if (held.has('arrowright') || held.has('e')) player.yaw -= dt * 2.1;
  let fwd = (held.has('w') || held.has('arrowup') ? 1 : 0) - (held.has('s') || held.has('arrowdown') ? 1 : 0);
  let strafe = (held.has('d') ? 1 : 0) - (held.has('a') ? 1 : 0);
  if (joy && Math.hypot(joy.dx, joy.dy) > 14) {
    fwd = -joy.dy / 46; strafe = joy.dx / 46;
  }
  const wantSprint = !lanternCovered && held.has('shift') && (fwd !== 0 || strafe !== 0);
  const sprinting = wantSprint && !exhausted && stamina > 0;
  if (sprinting) {
    stamina = Math.max(0, stamina - 27 * dt);
    staminaDelay = 0.85;
    if (stamina <= 0) { exhausted = true; say('Out of breath — she can hear you gasping…', 1800); }
  } else {
    staminaDelay -= dt;
    if (staminaDelay <= 0) stamina = Math.min(100, stamina + 15 * dt);
    if (exhausted && stamina > 28) exhausted = false;
  }
  const sprint = sprinting ? 1.45 : 1;
  // noise: sprinting builds it, walking lets it fade, standing still
  // lets it fade fastest — but standing still has its own dread
  if (sprinting) {
    runNoise += dt * (1 + rage() * 0.35);
    if (runNoise > 1.8 && !runNoiseWarned && (elapsed > 15 || level >= 1)) {
      runNoiseWarned = true; events.noiseWarns++;
      sfx.whisper(Math.random() < 0.5 ? -0.85 : 0.85, 0.9); events.whispers++;
      say('She can hear you running…', 2200);
    }
    if (runNoise > 3.2 && (elapsed > 15 || level >= 1)) triggerNoiseCutoff();
  } else {
    runNoise = Math.max(0, runNoise - dt * ((fwd || strafe) ? 0.45 : 0.8));
    if (runNoise < 0.9) runNoiseWarned = false;
  }
  const speed = 2.05 * sprint * (lanternCovered ? 0.62 : 1); // one hand on the paper
  const fx = Math.sin(player.yaw), fy = Math.cos(player.yaw);
  const rx = -fy, ry = fx; // right vector
  let mx = (fx * fwd + rx * strafe), my = (fy * fwd + ry * strafe);
  const len = Math.hypot(mx, my);
  if (len > 0.01) {
    mx = mx / Math.max(1, len) * speed * dt;
    my = my / Math.max(1, len) * speed * dt;
    let bumped = false;
    const ox = player.x, oy = player.y;
    if (!blocked(player.x + mx, player.y)) player.x += mx; else bumped = true;
    if (!blocked(player.x, player.y + my)) player.y += my; else bumped = true;
    const moved = Math.hypot(player.x - ox, player.y - oy);
    if (moved > 0.001) {
      lastMoveAt = now(); moveStreak += moved; stepAcc += moved; crumbAcc += moved;
      if (lanternCovered) {
        // walking in your own dark is still walking: every two-odd
        // cells of steps, she re-reads where the sound came from
        // (distance, not time: self-play on a slow renderer found
        // game-time thresholds expiring before they could fill)
        coverNoise += moved;
        if (coverNoise > 2.2) {
          coverNoise = 0; events.coverStepsHeard++;
          lastLitCell = { x: Math.floor(player.x), y: Math.floor(player.y) };
          for (const m of monsters) { m.searchedCover = false; m.repath = 0; }
          if (!coverStepTold) {
            coverStepTold = true;
            say('Your footsteps give you away. She heard that…', 3000);
          }
        }
      }
      if (crumbAcc >= 0.42) { // remember the path; she will walk it
        crumbAcc = 0;
        trailCrumbs.push({ x: player.x, y: player.y,
          yaw: Math.atan2(player.x - ox, player.y - oy), at: now() });
        if (trailCrumbs.length > 60) trailCrumbs.shift();
      }
      if (moveStreak > 0.55) extraStepArmed = true;
      if (stepAcc >= 0.55) {
        stepAcc = 0; sfx.step();
        // she joins in once she knows you: deeper, later, angrier
        const mimic = elapsed > 22 || level >= 1 || rage() > 0.12;
        if (mimic && state === 'play') setTimeout(() => {
          if (state === 'play') echoStep(false);
        }, 360 + Math.random() * 90);
      }
    }
    bobPhase += dt * (sprint > 1 ? 11 : 8);
    if (bumped && (!update.bumpAt || now() - update.bumpAt > 400)) {
      sfx.bump(); update.bumpAt = now();
    }
  }
  const cellId = `${Math.floor(player.x)},${Math.floor(player.y)}`;
  if (cellId !== lastCell) {
    lastCell = cellId; steps++; reveal();
    if (steps % 20 === 0 && (elapsed > 10 || level >= 1)) sheCounts();
  }
  // you stop. She takes one more step.
  if (extraStepArmed && now() - lastMoveAt > 520 && state === 'play') {
    extraStepArmed = false; moveStreak = 0;
    if (elapsed > 22 || level >= 1 || rage() > 0.12) {
      echoStep(true);
      // and the extra step is real: one fresh print behind you,
      // toes pointing at your heels
      spawnFootprint(player.x - Math.sin(player.yaw) * 0.55,
        player.y - Math.cos(player.yaw) * 0.55, player.yaw);
      shake = Math.max(shake, 2.5);
      if (events.extraSteps === 1) say('You stopped. She did not.', 2800);
    }
  }
  for (const k of keys) if (!k.taken && Math.hypot(player.x - k.x - 0.5, player.y - k.y - 0.5) < 0.5) {
    k.taken = true; keysHeld++; sfx.key();
    hp = Math.min(100, hp + 18); lives = Math.ceil(hp / 34);
    say(keysHeld >= keys.length ? 'All keys found — the exit portal is open!' : `Brass key ${keysHeld} of ${keys.length}`);
    if (keysHeld >= keys.length) {
      sfx.unlock();
      setTimeout(() => { if (state === 'play') startExitHunt(); }, 900);
    } else if (elapsed - lastAmbush > 18 && state === 'play') {
      // taking a key wakes it — ambush, if it has been quiet a while
      setTimeout(() => { if (state === 'play') startAmbush(); }, 900);
    }
  }
  for (const c of coins) if (!c.taken && Math.hypot(player.x - c.x - 0.5, player.y - c.y - 0.5) < 0.45) {
    c.taken = true; coinCount++; sfx.coin();
  }
  if (Math.hypot(player.x - exit.x - 0.5, player.y - exit.y - 0.5) < 0.5) {
    if (keysHeld >= keys.length) {
      state = 'won'; sfx.win(); setDanger(0);
      document.exitPointerLock?.();
    } else if (!update.lockAt || now() - update.lockAt > 1800) {
      sfx.locked();
      say(`The portal is sealed — ${keys.length - keysHeld} key(s) still missing`);
      update.lockAt = now();
    }
  }
  for (const m of monsters) {
    monster = m;
    monsterStep(dt);
    if (state !== 'play') break; // a Warden caught you mid-loop
  }
  if (state === 'play') {
    // a dead lantern is its own danger: heartbeat races in the dark;
    // in the hush the heartbeat is the only sound left in the world
    const dark = now() < lanternOutUntil ? 0.72 : 0;
    const hush = now() < hushUntil ? 0.85 : 0;
    setDanger(Math.max(dark, hush, exitHunt ? 0.55 : 0, Math.max(0, 1 - nearestMonsterDist() / 7.5)));
  }
  // the longer you take, the angrier she gets — and she brings friends
  const tier = elapsed > 210 ? 3 : elapsed > 140 ? 2 : elapsed > 70 ? 1 : 0;
  if (tier > rageTier) {
    rageTier = tier;
    if (tier === 1) say('The talisman is peeling. She is getting faster…', 3000);
    if (tier === 2) {
      say('Another one has woken in the dark!', 3000);
      if (monsters.length < 3) { const m = spawnMonster(); m.stunUntil = now() + 3000; monsters.push(m); }
    }
    if (tier === 3) say('She is furious now. RUN.', 3000);
    sfx.sting();
  }
  shake *= Math.pow(0.02, dt);
  redFlash = Math.max(0, redFlash - dt * 1.4);
  // storm: lightning strobes the whole dock and silhouettes her,
  // thunder rolls in after it; the lantern dies on its own schedule
  // corpse flame: green when she is within three cells and lit
  {
    const near = state === 'play' && lanternLevel > 0.45
      && nearestMonsterDist() < 3.2;
    flameMix += ((near ? 1 : 0) - flameMix) * Math.min(1, dt * (near ? 2.6 : 1.1));
    if (near && flameMix > 0.6 && now() > flameCoolUntil) {
      flameCoolUntil = now() + 26000;
      events.corpseFlames++;
      sfx.whisper(0, 0.85); events.whispers++;
      if (!flameTold) {
        flameTold = true;
        say('The flame turned green. She is close…', 3200);
      }
    }
  }
  updateStormEvents(dt);
  updateFootprints();
  updatePhantomKey();
  updateDread(dt);
  updateHairAndIdle();
  if (now() > nextBoltAt) triggerLightning();
  lightning = Math.max(0, lightning - dt * 5.5);
}

// ---------- rendering ----------
const dynBuf = gl.createBuffer();
function drawLit(mesh, texture, model, vp, cam, lantern, flicker, opts = {}) {
  gl.useProgram(lit.prog);
  bindMesh(gl, lit.prog, mesh);
  gl.uniformMatrix4fv(lit.u.uMvp, false, M.mul(vp, model));
  gl.uniformMatrix4fv(lit.u.uModel, false, model);
  gl.uniform1f(lit.u.uUseTex, texture ? 1 : 0);
  if (texture) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(lit.u.uTex, 0); }
  gl.uniform3fv(lit.u.uCam, cam);
  gl.uniform3fv(lit.u.uLantern, lantern);
  gl.uniform1f(lit.u.uFlicker, flicker);
  gl.uniform3fv(lit.u.uFlame, [
    1.0 + (0.30 - 1.0) * flameMix,
    0.72 + (1.0 - 0.72) * flameMix,
    0.42 + (0.52 - 0.42) * flameMix]);
  const [ex, ez] = cellToWorld(exit.x + 0.5, exit.y + 0.5);
  gl.uniform3fv(lit.u.uExit, [ex, 1.4, ez]);
  gl.uniform1f(lit.u.uExitGlow, keysHeld >= keys.length ? 1 : 0.35);
  gl.uniform1f(lit.u.uEmissive, opts.emissive || 0);
  gl.uniform1f(lit.u.uWet, opts.wet || 0);
  gl.uniform1f(lit.u.uFlash, opts.flash || 0);
  gl.uniform1f(lit.u.uSilhouette, opts.silhouette || 0);
  gl.uniform3fv(lit.u.uFogColor, FOG);
  gl.uniform1f(lit.u.uFogDensity, FOG_DENSITY);
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
}
function drawSprite(texture, center, size, vp, cam, alpha = 1, tint = [1,1,1], opts = {}) {
  const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
  const right = [-fz, 0, fx];
  const [cx0, cy0, cz0] = center;
  const cx = cx0 + right[0] * (opts.dx || 0);
  const cy = cy0 + (opts.dy || 0);
  const cz = cz0 + right[2] * (opts.dx || 0);
  const hw = size * (opts.w || 1) / 2, hh = size * (opts.h || 1) / 2;
  const verts = [], uvs = [];
  const corner = (sx, sy, u, v) => {
    verts.push(cx + right[0] * hw * sx, cy + hh * sy, cz + right[2] * hw * sx);
    uvs.push(u, v);
  };
  corner(-1, -1, 0, 0); corner(1, -1, 1, 0); corner(1, 1, 1, 1);
  corner(-1, -1, 0, 0); corner(1, 1, 1, 1); corner(-1, 1, 0, 1);
  gl.useProgram(spriteProg.prog);
  const bind = (name, arr, size2) => {
    const loc = gl.getAttribLocation(spriteProg.prog, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size2, gl.FLOAT, false, 0, 0);
  };
  // positions and uvs need separate buffers; pack interleaved instead
  const packed = [];
  for (let i = 0; i < 6; i++) packed.push(verts[i*3], verts[i*3+1], verts[i*3+2], uvs[i*2], uvs[i*2+1]);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(packed), gl.DYNAMIC_DRAW);
  const lp = gl.getAttribLocation(spriteProg.prog, 'aPos');
  const lu = gl.getAttribLocation(spriteProg.prog, 'aUv');
  gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(lu); gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
  gl.uniformMatrix4fv(spriteProg.u.uVp, false, vp);
  gl.uniform3fv(spriteProg.u.uCam, cam);
  gl.uniform1f(spriteProg.u.uAlpha, alpha);
  gl.uniform3fv(spriteProg.u.uTint, tint);
  gl.uniform3fv(spriteProg.u.uFogColor, FOG);
  gl.uniform1f(spriteProg.u.uFogDensity, FOG_DENSITY);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(spriteProg.u.uTex, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

// a flat quad lying on the wet floor, toes pointing along `yaw`
function drawFloorPrint(print, vp, cam, alpha) {
  const [cx, cz] = cellToWorld(print.x, print.y);
  const fx = Math.sin(print.yaw), fz = Math.cos(print.yaw);
  const rx = -fz, rz = fx;
  const hw = 0.23, hl = 0.31, y = 0.025;
  // canvas top (v=0) is the toes, so the front corners take v=0
  const corners = [
    [-1, -1, 0, 1], [1, -1, 1, 1], [1, 1, 1, 0],
    [-1, -1, 0, 1], [1, 1, 1, 0], [-1, 1, 0, 0],
  ];
  const packed = [];
  for (const [sx, sz, u, v] of corners) {
    packed.push(cx + rx * hw * sx + fx * hl * sz, y,
      cz + rz * hw * sx + fz * hl * sz, u, v);
  }
  gl.useProgram(spriteProg.prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(packed), gl.DYNAMIC_DRAW);
  const lp = gl.getAttribLocation(spriteProg.prog, 'aPos');
  const lu = gl.getAttribLocation(spriteProg.prog, 'aUv');
  gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(lu); gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
  gl.uniformMatrix4fv(spriteProg.u.uVp, false, vp);
  gl.uniform3fv(spriteProg.u.uCam, cam);
  gl.uniform1f(spriteProg.u.uAlpha, alpha);
  gl.uniform3fv(spriteProg.u.uTint, [0.82, 0.78, 0.82]);
  gl.uniform3fv(spriteProg.u.uFogColor, FOG);
  gl.uniform1f(spriteProg.u.uFogDensity, FOG_DENSITY);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex.foot);
  gl.uniform1i(spriteProg.u.uTex, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

// her face lying in a puddle on the floor: a wide flat quad, canvas
// top away from where she formed so the face reads upside down.
// Alpha breathes with the ripples; when she rises it flares once.
function drawPuddleFaceQuad(vp, cam) {
  const [cx, cz] = cellToWorld(puddleFace.x, puddleFace.y);
  const fx = Math.sin(puddleFace.yaw), fz = Math.cos(puddleFace.yaw);
  const rx = -fz, rz = fx;
  const age = (now() - puddleFace.bornAt) / 1000;
  const total = Math.max(0.1, (puddleFace.until - puddleFace.bornAt) / 1000);
  const surface = shotMode === 'puddle' ? 1
    : Math.min(1, age / 1.4) * Math.min(1, Math.max(0, (total - age) / 1.6));
  if (surface <= 0.01) return;
  const ripple = 1 + Math.sin(age * 5.2) * 0.035;
  const hw = 1.04 * ripple, hl = 0.88 * ripple, y = 0.03;
  const corners = [
    [-1, -1, 0, 1], [1, -1, 1, 1], [1, 1, 1, 0],
    [-1, -1, 0, 1], [1, 1, 1, 0], [-1, 1, 0, 0],
  ];
  const packed = [];
  for (const [sx, sz, u, v] of corners) {
    packed.push(cx + rx * hw * sx + fx * hl * sz, y,
      cz + rz * hw * sx + fz * hl * sz, u, v);
  }
  gl.useProgram(spriteProg.prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(packed), gl.DYNAMIC_DRAW);
  const lp = gl.getAttribLocation(spriteProg.prog, 'aPos');
  const lu = gl.getAttribLocation(spriteProg.prog, 'aUv');
  gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(lu); gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
  gl.uniformMatrix4fv(spriteProg.u.uVp, false, vp);
  gl.uniform3fv(spriteProg.u.uCam, cam);
  gl.uniform1f(spriteProg.u.uAlpha, 0.96 * surface);
  const flare = puddleFace.rose ? 1.45 : 1.12;
  gl.uniform3fv(spriteProg.u.uTint, [flare, flare * 0.96, flare * 1.02]);
  gl.uniform3fv(spriteProg.u.uFogColor, FOG);
  gl.uniform1f(spriteProg.u.uFogDensity, FOG_DENSITY);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex.puddleFace);
  gl.uniform1i(spriteProg.u.uTex, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

// the empty red shoes on the wet stone, toes turned toward you.
// A flat quad like the footprints, but larger and red enough to
// read across a corridor; the step phase rocks the pair side to
// side so one shoe always seems to be lifting.
function drawRedShoesQuad(vp, cam) {
  const yaw = Math.atan2(player.x - redShoes.x, player.y - redShoes.y);
  const sway = Math.sin(redShoes.phase) * 0.045;
  const [cx, cz] = cellToWorld(
    redShoes.x - Math.cos(yaw) * sway,
    redShoes.y + Math.sin(yaw) * sway);
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const rx = -fz, rz = fx;
  const age = redShoes.ageFor || 0;
  const total = Math.max(0.1, redShoes.durSec || 19.5);
  const surface = shotMode === 'shoes' ? 1
    : Math.min(1, age / 0.9) * Math.min(1, Math.max(0, (total - age) / 1.4));
  if (surface <= 0.01) return;
  const lift = redShoes.walking ? 1 + Math.abs(Math.sin(redShoes.phase)) * 0.05 : 1;
  const hw = 0.52 * lift, hl = 0.46 * lift, y = 0.038;
  const corners = [
    [-1, -1, 0, 1], [1, -1, 1, 1], [1, 1, 1, 0],
    [-1, -1, 0, 1], [1, 1, 1, 0], [-1, 1, 0, 0],
  ];
  const packed = [];
  for (const [sx, sz, u, v] of corners) {
    packed.push(cx + rx * hw * sx + fx * hl * sz, y,
      cz + rz * hw * sx + fz * hl * sz, u, v);
  }
  gl.useProgram(spriteProg.prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(packed), gl.DYNAMIC_DRAW);
  const lp = gl.getAttribLocation(spriteProg.prog, 'aPos');
  const lu = gl.getAttribLocation(spriteProg.prog, 'aUv');
  gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(lu); gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
  gl.uniformMatrix4fv(spriteProg.u.uVp, false, vp);
  gl.uniform3fv(spriteProg.u.uCam, cam);
  gl.uniform1f(spriteProg.u.uAlpha, 0.98 * surface);
  gl.uniform3fv(spriteProg.u.uTint, [1.42, 0.82, 0.82]);
  gl.uniform3fv(spriteProg.u.uFogColor, FOG);
  gl.uniform1f(spriteProg.u.uFogDensity, FOG_DENSITY);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex.shoes);
  gl.uniform1i(spriteProg.u.uTex, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

// her invisible footsteps on the flooded stone: a flat ring quad
// that expands and thins as it dies. The final ring is larger and
// redder — the water knows what is about to stand up in it.
function drawSplashRings(vp, cam) {
  for (const r of splashRings) {
    const age = shotMode === 'splash' ? (r.age ?? 0.8) : (now() - r.bornAt) / 1000;
    const u = Math.min(1, age / 2.6);
    const alpha = (r.final ? 0.98 : 0.9) * Math.min(1, age / 0.12) * (1 - u * u);
    if (alpha <= 0.01) continue;
    const [cx, cz] = cellToWorld(r.x, r.y);
    const half = (0.27 + u * 0.60) * (r.final ? 1.22 : 1);
    const y = 0.032;
    const corners = [
      [-1, -1, 0, 1], [1, -1, 1, 1], [1, 1, 1, 0],
      [-1, -1, 0, 1], [1, 1, 1, 0], [-1, 1, 0, 0],
    ];
    const packed = [];
    for (const [sx, sz, uu, v] of corners)
      packed.push(cx + half * sx, y, cz + half * sz, uu, v);
    gl.useProgram(spriteProg.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(packed), gl.DYNAMIC_DRAW);
    const lp = gl.getAttribLocation(spriteProg.prog, 'aPos');
    const lu = gl.getAttribLocation(spriteProg.prog, 'aUv');
    gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(lu); gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
    gl.uniformMatrix4fv(spriteProg.u.uVp, false, vp);
    gl.uniform3fv(spriteProg.u.uCam, cam);
    gl.uniform1f(spriteProg.u.uAlpha, alpha);
    gl.uniform3fv(spriteProg.u.uTint,
      r.final ? [1.38, 1.08, 1.12] : [1.28, 1.36, 1.48]);
    gl.uniform3fv(spriteProg.u.uFogColor, FOG);
    gl.uniform1f(spriteProg.u.uFogDensity, FOG_DENSITY);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex.ripple);
    gl.uniform1i(spriteProg.u.uTex, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}

// rain: line segments falling in a box around the camera
const RAIN_N = 700;
const rainDrops = Array.from({ length: RAIN_N }, () => ({
  x: (Math.random() - 0.5) * 34, y: Math.random() * 13, z: (Math.random() - 0.5) * 34,
  v: 11 + Math.random() * 7,
}));
function drawRain(vp, cam, dt) {
  const verts = new Float32Array(RAIN_N * 6);
  for (let i = 0; i < RAIN_N; i++) {
    const d = rainDrops[i];
    const dir = 1 - 2 * rainRise; // she presses the paper: rain rises
    d.y -= d.v * dt * dir; d.x -= d.v * dt * 0.16 * dir;
    if (d.y < 0) { d.y = 12 + Math.random() * 2; d.x = (Math.random() - 0.5) * 34; d.z = (Math.random() - 0.5) * 34; }
    if (d.y > 14) { d.y = Math.random() * 1.5; d.x = (Math.random() - 0.5) * 34; d.z = (Math.random() - 0.5) * 34; }
    const x = cam[0] + d.x, y = d.y, z = cam[2] + d.z;
    verts.set([x, y, z, x - 0.07 * dir, y - 0.42 * dir, z], i * 6);
  }
  gl.useProgram(lineProg.prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
  const loc = gl.getAttribLocation(lineProg.prog, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
  gl.uniformMatrix4fv(lineProg.u.uVp, false, vp);
  // in the hush the rain is simply not there any more
  gl.uniform4fv(lineProg.u.uColor, [0.55, 0.68, 0.95, 0.34 * rainLevel]);
  gl.drawArrays(gl.LINES, 0, Math.floor(RAIN_N * rainLevel) * 2);
}
const stars = Array.from({ length: 260 }, () => {
  const a = Math.random() * Math.PI * 2, e = 0.18 + Math.random() * 1.2, r = 90;
  return [Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r];
});
function drawStars(vp, cam) {
  const verts = new Float32Array(stars.length * 3);
  stars.forEach((s, i) => verts.set([cam[0] + s[0], s[1], cam[2] + s[2]], i * 3));
  gl.useProgram(lineProg.prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
  const loc = gl.getAttribLocation(lineProg.prog, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
  gl.uniformMatrix4fv(lineProg.u.uVp, false, vp);
  gl.uniform4fv(lineProg.u.uColor, [0.75, 0.82, 1.0, 0.8]);
  gl.drawArrays(gl.POINTS, 0, stars.length);
}

function drawMonster(vp, cam, lantern, flicker, t, opts = {}) {
  const scaring = state === 'scare' && !opts.apparition;
  const sil = opts.silhouette || 0; // 0..1 black cut-out strength
  let mx, mz, faceYaw, scale = opts.scale || 1, lean = 0.12, armRaise = 0;
  if (scaring) {
    // face-filling lunge: dead ahead, close, arms reaching for the camera
    const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
    mx = cam[0] + fx * 1.72;
    mz = cam[2] + fz * 1.72;
    faceYaw = player.yaw + Math.PI;
    scale = 1.04; lean = 0.16; armRaise = 1;
  } else {
    [mx, mz] = cellToWorld(monster.x, monster.y);
    faceYaw = monster.face ?? Math.atan2(player.x - monster.x, player.y - monster.y);
    const pDist = Math.hypot(player.x - monster.x, player.y - monster.y);
    if (pDist < 4) faceYaw = Math.atan2(player.x - monster.x, player.y - monster.y);
    armRaise = Math.max(monster.lunge, now() < ambushUntil ? 1 : 0);
    lean = 0.10 + armRaise * 0.35;
  }
  // jiangshi hop: stiff little jumps when she is coming for you
  const hopping = monster.mode === 'chase' || now() < ambushUntil;
  let bob = (hopping ? Math.abs(Math.sin(monster.phase * 3.1)) * 0.15
    : Math.sin(monster.phase * 2.4) * 0.04) - (scaring ? 0.18 : 0);
  if (opts.crawl) { // on her belly: body pitched flat, head low,
    // arms hauling her along the wet stone a hand at a time
    lean = 0.92; armRaise = 1;
    bob = -0.42 + Math.sin(monster.phase * 3.2) * 0.05;
  }
  const base = M.compose(mx, bob, mz, faceYaw, lean, Math.sin(t * 1.7) * 0.04, scale);
  // darkness hides the body; lantern light reveals it. Eyes always burn.
  // In a lightning flash she is the opposite: a solid black silhouette
  // with burning eyes, readable at any corridor distance.
  const reveal = scaring || sil > 0.05 ? 1 : Math.max(0.06, monster.revealed);
  const partOpts = { emissive: sil > 0.05 ? 0 : opts.crawl ? 0.23 : 0.02, silhouette: sil };
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  drawLit(monsterParts.body, null, base, vp, cam, lantern, flicker * reveal, partOpts);
  const headTilt = Math.sin(t * 0.9) * 0.16 + armRaise * 0.2;
  const headM = M.mul(base, M.compose(0, 1.86, 0.10, Math.sin(t * 0.6) * 0.2,
    opts.crawl ? -0.72 + headTilt * 0.4 : 0.18 + headTilt, headTilt)); // crawling, she lifts her face to you
  drawLit(monsterParts.head, null, headM, vp, cam, lantern, flicker * reveal,
    { emissive: sil > 0.05 ? 0 : scaring ? 0.30 : opts.crawl ? 0.24 : 0.05 * reveal, silhouette: sil });
  // arms locked straight out ahead of her, jiangshi-stiff, barely swaying
  const stiff = hopping || scaring || armRaise > 0.3 || sil > 0.05 ? 1 : 0.25;
  const sway = Math.sin(monster.phase * 3.1) * 0.05;
  const armPitch = opts.crawl ? -0.82 : -(0.35 + stiff * 1.05 + armRaise * 0.45);
  const stroke = opts.crawl ? Math.sin(monster.phase * 3.2) * 0.34 : sway;
  const armL = M.mul(base, M.compose(-0.34, 1.58, 0.02, 0, armPitch + stroke, 0.10));
  const armR = M.mul(base, M.compose(0.34, 1.58, 0.02, 0, armPitch - stroke, -0.10));
  drawLit(monsterParts.armL, null, armL, vp, cam, lantern, flicker * reveal, partOpts);
  drawLit(monsterParts.armR, null, armR, vp, cam, lantern, flicker * reveal, partOpts);
  gl.disable(gl.BLEND);
  // burning eyes — visible long before the body is, and the only
  // colour left in her when the flash turns her to silhouette
  // her forward lean carries the head well ahead of the body axis —
  // the eyes must ride with it or the hair swallows them
  const eyeY = 1.92 * Math.cos(lean) * scale + bob;
  const ex = Math.cos(faceYaw) * 0.11 * scale, ez = -Math.sin(faceYaw) * 0.11 * scale;
  const eyeFwd = (0.45 + Math.sin(lean) * 1.86) * scale;
  const fwdX = Math.sin(faceYaw) * eyeFwd, fwdZ = Math.cos(faceYaw) * eyeFwd;
  const eyeAlpha = scaring || sil > 0.05 ? 1 : 0.55 + monster.revealed * 0.45;
  const eyeSize = (opts.crawl ? 0.15 : opts.shadow ? 0.10 : opts.watcher ? 0.12 : sil > 0.05 ? 0.17 : 0.10) * scale; // pinpoints, not cartoon lamps
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  drawSprite(tex.glow, [mx + fwdX - ex, eyeY, mz + fwdZ - ez], eyeSize, vp, cam, eyeAlpha, [1, 0.16, 0.10]);
  drawSprite(tex.glow, [mx + fwdX + ex, eyeY - 0.035 * scale, mz + fwdZ + ez], eyeSize * 0.85, vp, cam, eyeAlpha, [1, 0.16, 0.10]); // one eye sits lower
  gl.disable(gl.BLEND);
}

// black hair hanging across the corridor: ~120 strands in three
// curved segments each, swaying toward the player against the rain
function drawHairCurtain(vp, t) {
  if (!hairCurtain || state !== 'play') return;
  const age = (now() - hairCurtain.bornAt) / 1000;
  const left = (hairCurtain.until - now()) / 1000;
  const fade = Math.min(1, age / 1.4) * Math.min(1, Math.max(0, left) / 2.5);
  if (fade <= 0.01) return;
  const [cx, cz] = cellToWorld(hairCurtain.x, hairCurtain.y);
  const fx = Math.sin(hairCurtain.yaw), fz = Math.cos(hairCurtain.yaw);
  const rx = -fz, rz = fx;
  const N = 120, SEG = 3;
  const verts = new Float32Array(N * SEG * 6);
  let o = 0;
  for (let i = 0; i < N; i++) {
    const r1 = Math.abs(Math.sin(hairCurtain.seed + i * 12.9898) * 43758.5453) % 1;
    const r2 = Math.abs(Math.sin(hairCurtain.seed + i * 78.233) * 12543.21) % 1;
    const across = (i / (N - 1) - 0.5) * 2.15 + (r1 - 0.5) * 0.09;
    const topY = 3.15 + r1 * 0.35;
    const len = 1.15 + r2 * 1.15 + (1 - Math.abs(across) / 1.1) * 0.35;
    const sway = Math.sin(t * 1.7 + i * 0.55) * 0.10;
    let px = cx + rx * across, py = topY, pz = cz + rz * across;
    for (let s = 1; s <= SEG; s++) {
      const f = s / SEG;
      const nx = cx + rx * across - fx * (0.16 * f * f) + rx * sway * f;
      const ny = topY - len * f;
      const nz = cz + rz * across - fz * (0.16 * f * f) + rz * sway * f;
      verts.set([px, py, pz, nx, ny, nz], o); o += 6;
      px = nx; py = ny; pz = nz;
    }
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(lineProg.prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
  const loc = gl.getAttribLocation(lineProg.prog, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
  gl.uniformMatrix4fv(lineProg.u.uVp, false, vp);
  // near-black strands with a cold rim so the lantern can find them
  gl.uniform4fv(lineProg.u.uColor, [0.035, 0.04, 0.07, 0.95 * fade]);
  gl.drawArrays(gl.LINES, 0, N * SEG * 2);
  gl.disable(gl.BLEND);
}
function render(dt) {
  const t = shotMode ? 12.34 : now() / 1000;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(FOG[0], FOG[1], FOG[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  const eye = playerWorld();
  const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
  let cam = eye, camPitch = player.pitch;
  if (thirdPerson && state !== 'scare') {
    // pull back behind the lantern-bearer, stopping short of walls
    let back = 3.4;
    while (back > 0.6 && blocked(player.x - fx * back / CELL, player.y - fz * back / CELL)) back -= 0.3;
    cam = [eye[0] - fx * back, eye[1] + 0.85, eye[2] - fz * back];
    camPitch = player.pitch - 0.22;
  }
  const shakeYaw = (Math.random() - 0.5) * shake * 0.004;
  const shakePitch = (Math.random() - 0.5) * shake * 0.004;
  const proj = M.perspective(1.22, canvas.width / canvas.height, 0.05, 160);
  const view = M.view(cam[0], cam[1], cam[2], player.yaw + Math.PI + shakeYaw, camPitch + shakePitch, shakeYaw * 2);
  const vp = M.mul(proj, view);
  // lantern flicker: layered sine + rare sputter dips; dies down in a scare
  const sputter = (Math.sin(t * 0.9) > 0.965 || Math.sin(t * 2.7 + 1.3) > 0.985) ? 0.4 : 1;
  let flicker = (0.86 + 0.09 * Math.sin(t * 11) + 0.07 * Math.sin(t * 23 + 2)) * sputter;
  if (state === 'scare') flicker *= 0.55 + Math.random() * 0.5;
  flicker *= 0.012 + 0.988 * Math.pow(lanternLevel, 1.6); // a dead lantern lights nothing
  flicker *= 0.02 + 0.98 * stillDim; // she blows it out; the world goes with it
  const lantern = [eye[0] + fx * 0.35, eye[1] - 0.18, eye[2] + fz * 0.35];

  drawStars(vp, cam);
  const I = M.ident();
  // lightning washes the world cold blue-white; she stays black in it
  drawLit(scene.floor, tex.floor, I, vp, cam, lantern, flicker, { wet: 1, flash: lightning });
  drawLit(scene.port, tex.rust, I, vp, cam, lantern, flicker, { wet: 0.4, flash: lightning });
  drawLit(scene.walls, tex.stone, I, vp, cam, lantern, flicker, { wet: 0.55, flash: lightning });
  drawLit(scene.props, tex.rust, I, vp, cam, lantern, flicker, { wet: 0.7, flash: lightning });
  drawLit(scene.crates, tex.wood, I, vp, cam, lantern, flicker, { wet: 0.3, flash: lightning });
  if (thirdPerson && state !== 'scare') {
    const avatarM = M.compose(eye[0], Math.abs(Math.sin(bobPhase)) * 0.05, eye[2], player.yaw);
    drawLit(avatarMesh, null, avatarM, vp, cam, lantern, flicker, { emissive: 0.04 });
  }

  // exit portal: spinning ring + swirling disc, sealed grey / open teal
  const [ex, ez] = cellToWorld(exit.x + 0.5, exit.y + 0.5);
  const open = keysHeld >= keys.length;
  const portalYaw = Math.atan2(player.x - (exit.x + 0.5), player.y - (exit.y + 0.5));
  const portalM = M.compose(ex, 1.45 + Math.sin(t * 2) * 0.06, ez, portalYaw, 0, t * 0.7);
  drawLit(scene.portal, null, portalM, vp, cam, lantern, flicker,
    { emissive: open ? 0.45 + (exitHunt ? 0.30 * (0.5 + 0.5 * Math.sin(t * 7)) : 0) : 0.10 });

  const catcher = monster;
  // silhouette strength follows the flash, then lingers a beat as a
  // black shape in the returning dark before it is simply gone
  const silStrength = silhouette
    ? Math.min(1, Math.max(lightning * 1.5, now() < silhouette.until ? 0.88 : 0))
    : Math.min(1, lightning * 1.5);
  for (const m of monsters) {
    if (state === 'scare' && m !== catcher) continue;
    monster = m;
    drawMonster(vp, cam, lantern, flicker, t,
      { silhouette: state === 'scare' ? 0 : silStrength });
  }
  monster = catcher;
  if (silhouette?.apparition && state === 'play') {
    // the figure the storm invented: motionless, facing you, arms stiff
    const real = monster;
    monster = { ...real, x: silhouette.x, y: silhouette.y, mode: 'wander',
      phase: 1.7, revealed: 1, lunge: 0.65,
      face: Math.atan2(player.x - silhouette.x, player.y - silhouette.y) };
    drawMonster(vp, cam, lantern, flicker, t,
      { silhouette: silStrength, apparition: true, scale: silhouette.scale || 1 });
    monster = real;
  }
  if (watcher && state === 'play') {
    // you turned around: she stands frozen in your corridor, mostly
    // silhouette, eyes burning, head tilted too far. She does not move.
    const real = monster;
    monster = { ...real, x: watcher.x, y: watcher.y, mode: 'wander',
      phase: 4.4, revealed: 1, lunge: 0.9,
      face: Math.atan2(player.x - watcher.x, player.y - watcher.y) };
    drawMonster(vp, cam, lantern, flicker, t,
      { silhouette: 0.35, apparition: true, watcher: true, scale: 1.08 });
    monster = real;
  }

  if (mirrorWalker && state === 'play') {
    // she walks backwards, facing you the whole way — arms stiff,
    // head tilted, never turning her back. That is the wrong part.
    const real = monster;
    monster = { ...real, x: mirrorWalker.x, y: mirrorWalker.y, mode: 'wander',
      phase: mirrorWalker.phase, revealed: 1, lunge: 0.55,
      face: Math.atan2(player.x - mirrorWalker.x, player.y - mirrorWalker.y) };
    drawMonster(vp, cam, lantern, flicker, t,
      { silhouette: 0.14, apparition: true, watcher: true, scale: 1.12 });
    monster = real;
  }
  if (crawler && state === 'play') {
    // she crawls: gown dragging in the wet, face low over the stone,
    // red eyes at ankle height and getting closer
    const real = monster;
    monster = { ...real, x: crawler.x, y: crawler.y, mode: 'wander',
      phase: crawler.phase, revealed: 1, lunge: 0.6,
      face: Math.atan2(player.x - crawler.x, player.y - crawler.y) };
    drawMonster(vp, cam, lantern, flicker, t,
      { silhouette: 0, apparition: true, crawl: true, scale: 1.30 });
    monster = real;
  }
  if (stillOne && state === 'play') {
    // she does not move. That is the whole of it. In the dark phase
    // only the eyes are left, closer than they were.
    const real = monster;
    monster = { ...real, x: stillOne.x, y: stillOne.y, mode: 'wander',
      phase: 4.4, revealed: 1, lunge: 0.85,
      face: Math.atan2(player.x - stillOne.x, player.y - stillOne.y) };
    drawMonster(vp, cam, lantern, flicker, t,
      { silhouette: stillOne.phase === 'dark' ? 0.92 : 0.06,
        apparition: true, watcher: true, scale: 1.10 });
    monster = real;
  }
  if (shadowCross && state === 'play') {
    // her shadow crosses first: a black cut-out gliding sideways
    // through the corridor ahead, gone before the body arrives
    const real = monster;
    monster = { ...real, x: shadowCross.x, y: shadowCross.y, mode: 'wander',
      phase: 2.9, revealed: 1, lunge: 0.35,
      face: Math.atan2(player.x - shadowCross.x, player.y - shadowCross.y) };
    drawMonster(vp, cam, lantern, flicker, t,
      { silhouette: 0.82, apparition: true, scale: 1.28, shadow: true });
    monster = real;
  }
  drawHairCurtain(vp, t);
  // transparent sprites, far to near
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);
  const sprites = [];
  for (const [lx, ly, lz] of scene.lamps) {
    sprites.push({ d: Math.hypot(lx - cam[0], lz - cam[2]), tex: tex.glow,
      c: [lx, ly, lz], s: 1.5, a: 0.5, tint: [1, 0.72, 0.38] });
  }
  for (const k of keys) if (!k.taken) {
    const [kx, kz] = cellToWorld(k.x + 0.5, k.y + 0.5);
    sprites.push({ d: Math.hypot(kx - cam[0], kz - cam[2]), tex: tex.glow,
      c: [kx, 1.25, kz], s: 1.6, a: 0.55, tint: [1, 0.78, 0.3] });
    sprites.push({ d: Math.hypot(kx - cam[0], kz - cam[2]) - 0.01, tex: tex.key,
      c: [kx, 1.25 + Math.sin(t * 2.6 + k.x) * 0.09, kz], s: 0.85, a: 1, tint: [1, 1, 1] });
  }
  for (const c of coins) if (!c.taken) {
    const [cx2, cz2] = cellToWorld(c.x + 0.5, c.y + 0.5);
    sprites.push({ d: Math.hypot(cx2 - cam[0], cz2 - cam[2]), tex: tex.coin,
      c: [cx2, 0.85 + Math.sin(t * 3 + c.x * 2) * 0.07, cz2], s: 0.5, a: 1, tint: [1, 1, 1] });
  }
  if (phantomKey) { // paler, colder glow than a real key — easy to miss
    const [px, pz] = cellToWorld(phantomKey.x, phantomKey.y);
    const flick = 0.75 + 0.25 * Math.sin(t * 7.3);
    sprites.push({ d: Math.hypot(px - cam[0], pz - cam[2]), tex: tex.glow,
      c: [px, 1.25, pz], s: 1.7, a: 0.5 * flick, tint: [0.85, 0.9, 1] });
    sprites.push({ d: Math.hypot(px - cam[0], pz - cam[2]) - 0.01, tex: tex.key,
      c: [px, 1.25 + Math.sin(t * 2.6) * 0.09, pz], s: 0.88, a: 0.92, tint: [0.82, 0.88, 1] });
  }
  if (handprint) {
    const [hx, hz] = cellToWorld(handprint.x, handprint.y);
    sprites.push({ d: Math.hypot(hx - cam[0], hz - cam[2]) - 0.02, tex: tex.hand,
      c: [hx, 1.35, hz], s: 0.82, a: 0.88, tint: [0.9, 0.82, 0.82] });
  }
  for (const m of scratchMarks) { // fresh gouges shine, then darken
    const [mx, mz] = cellToWorld(m.x, m.y);
    const age = now() - m.bornAt;
    const a = 0.95 * Math.min(1, age / 180) * Math.min(1, (14000 - age) / 3500);
    if (a > 0.01) sprites.push({ d: Math.hypot(mx - cam[0], mz - cam[2]) - 0.02,
      tex: tex.scratch, c: [mx, 1.42, mz], s: 0.95, a, tint: [1.7, 1.45, 1.45] });
  }
  if (wetWriting) { // characters seep through the stone, then fade back into it
    const [wx, wz] = cellToWorld(wetWriting.x, wetWriting.y);
    const age = (now() - wetWriting.bornAt) / 1000;
    const total = Math.max(0.1, (wetWriting.until - wetWriting.bornAt) / 1000);
    const seep = shotMode === 'writing' ? 1 : Math.min(1, age / 2.6);
    const fade = Math.min(seep, Math.max(0, (total - age) / 1.6));
    if (fade > 0.01) sprites.push({
      d: Math.hypot(wx - cam[0], wz - cam[2]) - 0.03, tex: tex.writing,
      c: [wx, 1.52, wz], s: 1.78, a: 0.98 * fade,
      tint: [1.38, 1.08, 1.08] });
  }
  if (paperTrail) { // pale slips fluttering down against the rain
    for (const s of paperTrail.slips) {
      const fx2 = Math.sin(player.yaw), fz2 = Math.cos(player.yaw);
      const wx = s.x + (s.sway || 0) * -fz2, wz = s.y + (s.sway || 0) * fx2;
      const [px2, pz2] = cellToWorld(wx, wz);
      const age = (now() - s.bornAt) / 1000;
      const burn = Math.max(0, Math.min(1, (age - 9) / 3)); // green at the end
      sprites.push({ d: Math.hypot(px2 - cam[0], pz2 - cam[2]) - 0.015,
        tex: tex.paperMoney, c: [px2, s.h, pz2], s: 0.52,
        a: s.counted ? 0.35 : 0.96,
        tint: [0.94 - burn * 0.42, 0.90 + burn * 0.28, 0.80 - burn * 0.28] });
    }
  }
  if (wallFace) { // the stone bulges further the longer you stare
    const [wx2, wz2] = cellToWorld(wallFace.x, wallFace.y);
    const age = (now() - wallFace.bornAt) / 1000;
    const total = Math.max(0.1, (wallFace.until - wallFace.bornAt) / 1000);
    const fade = shotMode === 'wallface' ? 1
      : Math.min(Math.min(1, age / 1.4), Math.max(0, (total - age) / 1.6));
    const press = shotMode === 'wallface' ? 0.78 : wallFace.press;
    if (fade > 0.01) sprites.push({
      d: Math.hypot(wx2 - cam[0], wz2 - cam[2]) - 0.03, tex: tex.wallFace,
      c: [wx2, 1.5, wz2], s: 1.0 + press * 0.8, a: 0.97 * fade,
      tint: [1.12 + press * 0.3, 1.06, 1.06] });
  }
  if (ceilFace) { // she descends only while your eyes are raised
    const [cx3, cz3] = cellToWorld(ceilFace.x, ceilFace.y);
    const age = (now() - ceilFace.bornAt) / 1000;
    const total = Math.max(0.1, (ceilFace.until - ceilFace.bornAt) / 1000);
    const fade = shotMode === 'ceil' ? 1
      : Math.min(Math.min(1, age / 1.2), Math.max(0, (total - age) / 1.6));
    const drop = shotMode === 'ceil' ? 0.72 : ceilFace.drop;
    if (fade > 0.01) sprites.push({
      d: Math.hypot(cx3 - cam[0], cz3 - cam[2]) - 0.03, tex: tex.ceilFace,
      c: [cx3, 2.72 - drop * 1.12, cz3], s: 1.52 + drop * 0.92,
      a: 0.98 * fade, tint: [1.45 + drop * 0.3, 1.32, 1.32] });
  }
  if (redShoes && state === 'play') { // a low red sheen on wet stone
    const [sx2, sz2] = cellToWorld(redShoes.x, redShoes.y);
    sprites.push({ d: Math.hypot(sx2 - cam[0], sz2 - cam[2]) - 0.01,
      tex: tex.glow, c: [sx2, 0.20, sz2], s: 1.25,
      a: redShoes.walking ? 0.34 : 0.22, tint: [1, 0.16, 0.14] });
  }
  if (paperEffigy && state === 'play') {
    // paper bride: body pinned by your gaze, head turning only in
    // the seconds your eyes are elsewhere. Back and face crossfade
    // through a narrow profile, offset to her turning side.
    const [px3, pz3] = cellToWorld(paperEffigy.x, paperEffigy.y);
    const age = paperEffigy.ageFor || 0;
    const fade = shotMode === 'effigy' ? 1
      : Math.min(1, age / 0.9) * Math.min(1, Math.max(0, (34 - age) / 2.2));
    const hopY = Math.sin(Math.min(1, paperEffigy.hop || 0) * Math.PI) * 0.16;
    const dist = Math.hypot(px3 - cam[0], pz3 - cam[2]);
    const head = shotMode === 'effigy' ? 0.72 : paperEffigy.head;
    const profile = 0.52 + 0.48 * Math.abs(head * 2 - 1);
    const headDx = Math.sin(head * Math.PI) * 0.17 * paperEffigy.side;
    sprites.push({ d: dist + 0.04, tex: tex.glow,
      c: [px3, 1.18 + hopY, pz3], s: 2.7, a: 0.20 * fade,
      tint: [1, 0.24, 0.20] });
    sprites.push({ d: dist, tex: tex.effigyBody,
      c: [px3, 1.12 + hopY, pz3], s: 2.38, a: 0.98 * fade,
      tint: [1.28, 1.14, 1.04] });
    if (head < 0.98) sprites.push({ d: dist - 0.015, tex: tex.effigyHeadBack,
      c: [px3, 2.20 + hopY, pz3], s: 0.82, a: 0.98 * fade * (1 - head),
      tint: [1.18, 1.10, 1.04], opts: { w: profile, dx: headDx } });
    if (head > 0.02) sprites.push({ d: dist - 0.02, tex: tex.effigyHeadFace,
      c: [px3, 2.20 + hopY, pz3], s: 0.82, a: 0.99 * fade * head,
      tint: [1.34 + head * 0.18, 1.12, 1.06],
      opts: { w: profile, dx: headDx } });
  }
  sprites.push({ d: Math.hypot(ex - cam[0], ez - cam[2]), tex: tex.portal,
    c: [ex, 1.45, ez], s: 1.85, a: open ? 0.95 : 0.45,
    tint: open ? [1.15, 0.82, 0.55] : [0.55, 0.42, 0.38] });
  // moon
  sprites.push({ d: 999, tex: tex.glow, c: [cam[0] - 40, 46, cam[2] - 70], s: 17, a: 0.8, tint: [0.82, 0.88, 1] });
  sprites.sort((a, b) => b.d - a.d);
  for (const s of sprites) drawSprite(s.tex, s.c, s.s, vp, cam, s.a, s.tint, s.opts);
  // her prints surface wet, shine a moment, then the rain takes them
  for (const p of footprints) {
    const age = now() - p.bornAt;
    const alpha = 0.88 * Math.min(1, age / 260) * Math.min(1, (15000 - age) / 3000);
    if (alpha > 0.01) drawFloorPrint(p, vp, cam, alpha);
  }
  if (puddleFace) drawPuddleFaceQuad(vp, cam);
  if (redShoes && state === 'play') drawRedShoesQuad(vp, cam);
  if (splashRings.length) drawSplashRings(vp, cam);
  drawRain(vp, cam, shotMode ? 0 : dt);
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  drawHud(t);
}

// ---------- HUD overlay (2D canvas above the WebGL scene) ----------
function fmtTime(s) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;
}
function roundRect(x, y, w, h, r) {
  hctx.beginPath();
  hctx.moveTo(x + r, y); hctx.arcTo(x + w, y, x + w, y + h, r);
  hctx.arcTo(x + w, y + h, x, y + h, r); hctx.arcTo(x, y + h, x, y, r);
  hctx.arcTo(x, y, x + w, y, r); hctx.closePath();
}
function drawHud(t) {
  hctx.clearRect(0, 0, W, H);
  // vignette + danger pulse + red flash
  const pDist = monsters.length ? nearestMonsterDist() : 99;
  const danger = state === 'scare' ? 1 : Math.max(0, 1 - pDist / 6);
  const vig = hctx.createRadialGradient(W/2, H/2, H * 0.34, W/2, H/2, H * 0.92);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, `rgba(0,0,3,${0.62 + danger * 0.25 + (1 - lanternLevel * stillDim) * 0.13})`);
  hctx.fillStyle = vig; hctx.fillRect(0, 0, W, H);
  if (danger > 0.25 && state === 'play') {
    const pulse = 0.10 + 0.10 * Math.sin(t * (4 + danger * 7));
    const rg = hctx.createRadialGradient(W/2, H/2, H * 0.30, W/2, H/2, H * 0.85);
    rg.addColorStop(0, 'rgba(160,10,10,0)');
    rg.addColorStop(1, `rgba(160,10,10,${pulse * danger})`);
    hctx.fillStyle = rg; hctx.fillRect(0, 0, W, H);
  }
  if (redFlash > 0.01) {
    hctx.fillStyle = `rgba(190,16,16,${redFlash * 0.38})`;
    hctx.fillRect(0, 0, W, H);
  }
  if (lightning > 0.01) {
    hctx.fillStyle = `rgba(205,220,255,${lightning * 0.12})`;
    hctx.fillRect(0, 0, W, H);
  }
  // the paper press: her palm flattens inside the lantern glow,
  // fingers spread against the paper, then drags down leaving
  // five wet streaks. The light dips where her hand blocks it.
  if (paperPress && state === 'play' && !thirdPerson) {
    const age = (now() - paperPress.bornAt) / 1000;
    const total = Math.max(0.1, (paperPress.until - paperPress.bornAt) / 1000);
    const u = shotMode === 'press' ? 0.72 : Math.min(1, age / total);
    const pressIn = shotMode === 'press' ? 1 : Math.min(1, age / 1.1);
    const drag = Math.max(0, Math.min(1, (u - 0.52) / 0.42));
    const fade = Math.min(pressIn, 1 - Math.max(0, (u - 0.9) / 0.1));
    const swayP = Math.sin(bobPhase) * 5;
    const hx = W / 2 + paperPress.side * W * 0.23 + swayP;
    const hy = H * 0.40 + drag * H * 0.30;
    const sc = (0.68 + pressIn * 0.24) * (H / 800);
    pressDraw = { hx, hy, sc, fade, u, drag, W, H };
    // warm paper glow she is silhouetted against
    const pg = hctx.createRadialGradient(hx, hy, 10, hx, hy, 300 * sc);
    pg.addColorStop(0, `rgba(255,186,92,${0.58 * fade})`);
    pg.addColorStop(0.55, `rgba(224,128,48,${0.30 * fade})`);
    pg.addColorStop(1, 'rgba(214,120,44,0)');
    hctx.fillStyle = pg;
    hctx.beginPath(); hctx.ellipse(hx, hy, 300 * sc, 340 * sc, 0, 0, 7); hctx.fill();
    // wet streaks the nails have already dragged
    if (drag > 0.02) {
      hctx.lineCap = 'round';
      for (let f = 0; f < 5; f++) {
        const fx2 = hx + (f - 2) * 52 * sc * paperPress.side;
        const topY = H * 0.40 - (f === 2 ? 128 : f === 1 || f === 3 ? 108 : 78) * sc;
        hctx.strokeStyle = `rgba(24,10,12,${0.55 * fade})`;
        hctx.lineWidth = 7 * sc;
        hctx.beginPath(); hctx.moveTo(fx2, topY);
        hctx.quadraticCurveTo(fx2 + paperPress.side * 8 * sc, (topY + hy) / 2,
          fx2, hy - (f === 2 ? 150 : 120) * sc);
        hctx.stroke();
        hctx.strokeStyle = `rgba(150,24,24,${0.35 * fade})`;
        hctx.lineWidth = 2.4 * sc;
        hctx.beginPath(); hctx.moveTo(fx2 + 3 * sc, topY);
        hctx.lineTo(fx2 + 3 * sc, hy - (f === 2 ? 150 : 120) * sc);
        hctx.stroke();
      }
    }
    // the palm itself: dark, backlit, too many joints in the fingers
    hctx.save();
    hctx.translate(hx, hy); hctx.rotate(paperPress.side * (0.10 + drag * 0.14));
    hctx.fillStyle = `rgba(18,12,14,${0.92 * fade})`;
    hctx.beginPath(); // palm
    hctx.ellipse(0, 34 * sc, 80 * sc, 108 * sc, 0, 0, 7); hctx.fill();
    hctx.strokeStyle = `rgba(255,190,110,${0.65 * fade})`;
    hctx.lineWidth = 3 * sc; hctx.stroke(); // lantern rim-light on skin
    hctx.beginPath(); // wrist trailing off the paper edge
    hctx.moveTo(-62 * sc, 110 * sc); hctx.lineTo(58 * sc, 110 * sc);
    hctx.lineTo(84 * sc, 300 * sc); hctx.lineTo(-92 * sc, 300 * sc);
    hctx.closePath(); hctx.fill();
    hctx.lineCap = 'round';
    const fingers = [ // [x, len, spread, width]
      [-118, 128, -0.62, 30], [-66, 196, -0.24, 34], [-8, 224, -0.03, 36],
      [52, 198, 0.20, 33], [104, 142, 0.48, 29]];
    for (const [fx3, len, spread, wid] of fingers) {
      const bx2 = fx3 * sc * paperPress.side, by2 = -52 * sc;
      const tipX = bx2 + Math.sin(spread) * len * sc * paperPress.side;
      const tipY = by2 - Math.cos(spread) * len * sc + drag * 26 * sc;
      hctx.strokeStyle = `rgba(18,12,14,${0.92 * fade})`;
      // three tapering segments: knuckle, middle, claw tip
      const mx = bx2 + (tipX - bx2) * 0.45, my = by2 + (tipY - by2) * 0.48;
      const nx = bx2 + (tipX - bx2) * 0.78, ny = by2 + (tipY - by2) * 0.80;
      hctx.lineWidth = wid * sc;
      hctx.beginPath(); hctx.moveTo(bx2, by2); hctx.lineTo(mx, my); hctx.stroke();
      hctx.lineWidth = wid * 0.76 * sc;
      hctx.beginPath(); hctx.moveTo(mx, my); hctx.lineTo(nx, ny); hctx.stroke();
      hctx.lineWidth = wid * 0.50 * sc;
      hctx.beginPath(); hctx.moveTo(nx, ny); hctx.lineTo(tipX, tipY); hctx.stroke();
      // nail: pale crescent at each fingertip, pressed white
      hctx.fillStyle = `rgba(198,168,146,${0.55 * fade})`;
      hctx.beginPath();
      hctx.ellipse(tipX, tipY - 6 * sc, 7 * sc, 12 * sc, spread, 0, 7);
      hctx.fill();
    }
    // paper fibres whiten where the palm strains hardest
    const strain = hctx.createRadialGradient(0, 10 * sc, 4, 0, 10 * sc, 130 * sc);
    strain.addColorStop(0, `rgba(255,226,170,${0.20 * fade * pressIn})`);
    strain.addColorStop(1, 'rgba(255,226,170,0)');
    hctx.fillStyle = strain;
    hctx.beginPath(); hctx.ellipse(0, 10 * sc, 150 * sc, 170 * sc, 0, 0, 7); hctx.fill();
    hctx.restore();
  }
  // the second shadow on the wet ground: yours is implied by the
  // lantern light; hers slides in beside it, too long, arms raised
  // jiangshi-stiff, head slowly turning toward where your head is.
  // It grows closer the longer you refuse to look.
  if (secondShadow && state === 'play' && !thirdPerson) {
    const age = (now() - secondShadow.bornAt) / 1000;
    const total = Math.max(0.1, (secondShadow.until - secondShadow.bornAt) / 1000);
    const fadeIn = Math.min(1, age / 1.6);
    const fadeOut = Math.min(1, Math.max(0, (total - age) / 1.1));
    const grow = 0.72 + Math.min(1, age / total) * 0.55; // she closes in
    const a = 0.88 * fadeIn * fadeOut * Math.max(0.35, lanternLevel);
    const swayS = Math.sin(bobPhase) * 6;
    const bx = W / 2 + secondShadow.side * W * 0.14 + swayS;
    const by = H + 26; // feet below frame: she stands beside you
    const hgt = H * 0.58 * grow, wid = 98 * grow;
    const lean = secondShadow.side * -0.16; // toward you
    const headTilt = Math.min(1, Math.max(0, (age - 1.8) / 2.6)) * -secondShadow.side * 0.5;
    hctx.save();
    hctx.translate(bx, by); hctx.rotate(lean);
    hctx.fillStyle = `rgba(16,20,36,${a})`;
    // robe: long tapered body, wider at the hem, wet-ground stretch
    hctx.beginPath();
    hctx.moveTo(-wid * 0.42, -hgt * 0.86);
    hctx.quadraticCurveTo(-wid * 0.95, -hgt * 0.34, -wid * 1.15, 0);
    hctx.lineTo(wid * 1.15, 0);
    hctx.quadraticCurveTo(wid * 0.95, -hgt * 0.34, wid * 0.42, -hgt * 0.86);
    hctx.closePath(); hctx.fill();
    hctx.strokeStyle = `rgba(165,190,235,${0.55 * fadeIn * fadeOut})`;
    hctx.lineWidth = 2.2; hctx.stroke(); // lantern rim-light: she is solid
    // stiff raised arms, reaching forward past the frame edge
    hctx.strokeStyle = `rgba(16,20,36,${a})`; hctx.lineCap = 'round';
    hctx.lineWidth = wid * 0.30;
    for (const s of [-1, 1]) {
      hctx.beginPath();
      hctx.moveTo(s * wid * 0.38, -hgt * 0.80);
      hctx.lineTo(s * wid * 0.62, -hgt * 0.97);
      hctx.stroke();
      // claw fingers
      hctx.lineWidth = wid * 0.09;
      for (const f of [-0.16, 0, 0.16]) {
        hctx.beginPath();
        hctx.moveTo(s * wid * 0.62, -hgt * 0.97);
        hctx.lineTo(s * wid * (0.62 + f), -hgt * 1.04);
        hctx.stroke();
      }
      hctx.lineWidth = wid * 0.30;
    }
    // head with long hair, turning toward you; two ember eyes
    hctx.save();
    hctx.translate(0, -hgt * 0.93); hctx.rotate(headTilt);
    hctx.fillStyle = `rgba(16,20,36,${a})`;
    hctx.beginPath(); hctx.ellipse(0, 0, wid * 0.34, wid * 0.44, 0, 0, 7); hctx.fill();
    hctx.beginPath(); // hair curtain down both sides
    hctx.moveTo(-wid * 0.36, -wid * 0.2);
    hctx.quadraticCurveTo(-wid * 0.55, wid * 1.5, -wid * 0.30, wid * 2.1);
    hctx.lineTo(wid * 0.30, wid * 2.1);
    hctx.quadraticCurveTo(wid * 0.55, wid * 1.5, wid * 0.36, -wid * 0.2);
    hctx.closePath(); hctx.fill();
    if (age > 2.6) { // eyes open once the head has turned
      const ea = Math.min(1, (age - 2.6) / 0.8) * fadeOut;
      hctx.fillStyle = `rgba(255,42,42,${0.9 * ea})`;
      for (const s of [-1, 1]) {
        hctx.beginPath();
        hctx.ellipse(s * wid * 0.13, -wid * 0.04, wid * 0.065, wid * 0.10, 0, 0, 7);
        hctx.fill();
      }
    }
    hctx.restore();
    hctx.restore();
  }
  // held lantern, bottom-right, swaying with your stride
  if (state === 'play' || state === 'scare') {
    const lampLevel = lanternLevel * stillDim; // HUD dies with the world light
    const sway = Math.sin(bobPhase) * 9;
    const lx = W - 128 + sway, ly = H - 118 + Math.abs(Math.cos(bobPhase)) * 7;
    // HUD flame, world light and whisper all read the same lampLevel
    const lg = hctx.createRadialGradient(lx, ly, 4, lx, ly, 150);
    const fg = flameMix > 0.45; // HUD flame matches the world light
    lg.addColorStop(0, fg ? `rgba(110,255,150,${0.50 * lampLevel})`
      : `rgba(255,196,90,${0.50 * lampLevel})`);
    lg.addColorStop(1, fg ? 'rgba(60,255,130,0)' : 'rgba(255,170,60,0)');
    hctx.fillStyle = lg; hctx.fillRect(lx - 150, ly - 150, 300, 300);
    // paper lantern, not an icon: tapered ribs, caps, tassel, flame
    const lw = 30, lh = 46;
    const bodyGrad = hctx.createRadialGradient(lx, ly, 2, lx, ly, lw + 14);
    if (lampLevel > 0.28) {
      bodyGrad.addColorStop(0, fg ? `rgba(190,255,205,${0.95 * lampLevel})`
        : `rgba(255,214,140,${0.95 * lampLevel})`);
      bodyGrad.addColorStop(0.55, fg ? `rgba(52,190,95,${0.88 * lampLevel})`
        : `rgba(214,138,52,${0.88 * lampLevel})`);
      bodyGrad.addColorStop(1, 'rgba(110,52,20,0.92)');
    } else {
      bodyGrad.addColorStop(0, 'rgba(46,40,38,0.95)');
      bodyGrad.addColorStop(1, 'rgba(16,14,14,0.95)');
    }
    hctx.fillStyle = bodyGrad;
    hctx.beginPath(); hctx.ellipse(lx, ly, lw, lh, 0, 0, 7); hctx.fill();
    hctx.strokeStyle = 'rgba(70,34,16,0.75)'; hctx.lineWidth = 1.6;
    for (const f of [-0.72, -0.38, 0, 0.38, 0.72]) { // ribs
      hctx.beginPath();
      hctx.ellipse(lx + f * lw * 0.55, ly, lw * (1 - Math.abs(f) * 0.55), lh, 0, 0, 7);
      hctx.stroke();
    }
    if (lampLevel > 0.28) { // flame, leaning with the sway
      const fl = Math.sin(t * 13) * 3;
      hctx.fillStyle = 'rgba(255,240,200,0.95)';
      hctx.beginPath(); hctx.ellipse(lx + fl, ly + 6, 6, 13 + Math.sin(t * 17) * 2, fl * 0.03, 0, 7); hctx.fill();
    } else { // dead glass, one ember, smoke
      hctx.fillStyle = '#ff5a2e';
      hctx.beginPath(); hctx.arc(lx, ly + 16, 3.2, 0, 7); hctx.fill();
      hctx.strokeStyle = 'rgba(180,190,215,0.55)'; hctx.lineWidth = 2.5;
      hctx.beginPath();
      hctx.moveTo(lx, ly - lh - 6);
      hctx.bezierCurveTo(lx - 12, ly - lh - 30, lx + 14, ly - lh - 46, lx - 4, ly - lh - 68);
      hctx.stroke();
    }
    hctx.fillStyle = '#241a12'; // caps + handle + tassel
    hctx.fillRect(lx - 13, ly - lh - 7, 26, 8);
    hctx.fillRect(lx - 13, ly + lh - 1, 26, 8);
    hctx.strokeStyle = '#17110c'; hctx.lineWidth = 4;
    hctx.beginPath(); hctx.arc(lx, ly - lh - 8, 16, Math.PI, 0); hctx.stroke();
    hctx.strokeStyle = 'rgba(150,30,26,0.9)'; hctx.lineWidth = 2.4;
    for (const dx of [-6, 0, 6]) {
      hctx.beginPath(); hctx.moveTo(lx + dx, ly + lh + 7);
      hctx.lineTo(lx + dx + sway * 0.35, ly + lh + 30); hctx.stroke();
    }
  }
  // top bar
  hctx.fillStyle = 'rgba(5,5,8,0.62)'; hctx.fillRect(0, 0, W, 86);
  hctx.strokeStyle = 'rgba(120,96,64,0.35)'; hctx.lineWidth = 1;
  hctx.beginPath(); hctx.moveTo(0, 86); hctx.lineTo(W, 86); hctx.stroke();
  hctx.textAlign = 'left'; hctx.textBaseline = 'middle';
  hctx.fillStyle = '#cbb98d'; hctx.font = 'bold 27px Georgia';
  hctx.fillText('Lanterndeep', 24, 30);
  hctx.fillStyle = '#8d8a7c'; hctx.font = '16px Georgia';
  hctx.fillText(`Level ${level + 1} · ${LEVELS[Math.min(level, 3)].name}`, 26, 62);
  const stat = (x, label, value, color) => {
    hctx.fillStyle = '#77705f'; hctx.font = '12px Verdana'; hctx.fillText(label, x, 24);
    hctx.fillStyle = color; hctx.font = 'bold 27px Verdana'; hctx.fillText(value, x, 56);
  };
  stat(320, 'TIME', fmtTime(elapsed), '#ffffff');
  stat(462, now() < countFlashUntil ? 'SHE COUNTS' : 'STEPS', String(steps),
    now() < countFlashUntil ? '#ff2e3e' : '#ffffff');
  stat(566, 'PAR', String(parSteps), '#9aa48c');
  stat(652, 'COINS', `¢ ${coinCount}/${coins.length}`, '#ffd34d');
  hctx.fillStyle = '#77705f'; hctx.font = '12px Verdana';
  hctx.fillText(`KEYS ${keysHeld}/${keys.length}`, 792, 24);
  for (let i = 0; i < keys.length; i++) {
    // hand-drawn brass key: bow, stem, two teeth (emoji rendered as key+0)
    const kx = 800 + i * 42, ky = 56;
    hctx.globalAlpha = i < keysHeld ? 1 : 0.22;
    hctx.strokeStyle = '#ffd34d'; hctx.lineWidth = 4; hctx.lineCap = 'round';
    hctx.beginPath(); hctx.arc(kx, ky, 8, 0, 7); hctx.stroke();
    hctx.beginPath();
    hctx.moveTo(kx + 7, ky); hctx.lineTo(kx + 26, ky);
    hctx.moveTo(kx + 19, ky); hctx.lineTo(kx + 19, ky + 8);
    hctx.moveTo(kx + 26, ky); hctx.lineTo(kx + 26, ky + 10);
    hctx.stroke();
  }
  hctx.globalAlpha = 1;
  // blood bar — drains in real time when she claws or catches you
  hctx.fillStyle = '#77705f'; hctx.font = '12px Verdana';
  hctx.fillText(`HP ${Math.ceil(hp)}/100`, 986, 24);
  for (let i = 0; i < 3; i++) { // hearts drop in sync with the blood bar
    hctx.globalAlpha = i < Math.ceil(hp / 34) ? 1 : 0.16;
    hctx.font = '19px Georgia'; hctx.fillStyle = '#ff5d6c';
    hctx.fillText('♥', 1078 + i * 27, 25);
  }
  hctx.globalAlpha = 1;
  hctx.fillStyle = 'rgba(52,14,20,0.95)';
  roundRect(986, 38, 168, 18, 8); hctx.fill();
  const hpFrac = Math.max(0, hp / 100);
  hctx.fillStyle = hpFrac < 0.3 ? '#ff2e3e' : hpFrac < 0.6 ? '#e8452e' : '#c81e2e';
  if (hpFrac > 0.01) { roundRect(986, 38, 168 * hpFrac, 18, 8); hctx.fill(); }
  hctx.strokeStyle = 'rgba(255,120,130,0.55)'; hctx.lineWidth = 1.5;
  roundRect(986, 38, 168, 18, 8); hctx.stroke();
  hctx.fillStyle = 'rgba(169,184,255,0.75)'; hctx.font = '14px Verdana'; hctx.textAlign = 'right';
  hctx.fillText('V view', W - 24, 56);
  hctx.textAlign = 'left';
  // crosshair
  if (state === 'play') {
    hctx.strokeStyle = 'rgba(255,240,200,0.75)'; hctx.lineWidth = 2;
    hctx.beginPath();
    hctx.moveTo(W/2 - 9, H/2); hctx.lineTo(W/2 - 3, H/2);
    hctx.moveTo(W/2 + 3, H/2); hctx.lineTo(W/2 + 9, H/2);
    hctx.moveTo(W/2, H/2 - 9); hctx.lineTo(W/2, H/2 - 3);
    hctx.moveTo(W/2, H/2 + 3); hctx.lineTo(W/2, H/2 + 9);
    hctx.stroke();
  }
  // stamina bar, bottom-left: sprint drains it, exhaustion locks sprint
  if (state === 'play' || state === 'scare') {
    const bx = 26, by = H - 52, bw = 250, bh = 16;
    hctx.fillStyle = 'rgba(6,8,20,0.78)';
    roundRect(bx - 8, by - 26, bw + 16, bh + 36, 9); hctx.fill();
    hctx.strokeStyle = 'rgba(90,110,200,0.5)'; hctx.lineWidth = 2;
    roundRect(bx - 8, by - 26, bw + 16, bh + 36, 9); hctx.stroke();
    const heard = runNoise > 1.8;
    hctx.fillStyle = heard ? '#ff2e3e' : '#8d8a7c'; hctx.font = 'bold 12px Verdana';
    hctx.fillText(lanternCovered ? 'LANTERN COVERED · F to uncover — hold still'
      : exhausted ? 'STAMINA — EXHAUSTED'
      : heard ? 'SHE HEARS YOU RUNNING' : 'STAMINA · SHIFT sprint · F cover lantern', bx, by - 12);
    hctx.fillStyle = 'rgba(40,48,86,0.9)';
    roundRect(bx, by, bw, bh, 7); hctx.fill();
    const frac = stamina / 100;
    hctx.fillStyle = exhausted ? '#c22e35' : frac < 0.3 ? '#c07a2e' : '#a8894a';
    if (frac > 0.01) { roundRect(bx, by, bw * frac, bh, 7); hctx.fill(); }
  }
  if (showMap) drawMinimap();
  if (message && now() < msgUntil && state !== 'title') {
    hctx.font = 'bold 21px Georgia'; hctx.textAlign = 'center';
    const w = hctx.measureText(message).width + 46;
    hctx.fillStyle = 'rgba(8,10,26,0.88)';
    roundRect((W - w) / 2, H - 64, w, 44, 12); hctx.fill();
    hctx.strokeStyle = 'rgba(140,60,40,0.8)'; hctx.lineWidth = 2;
    roundRect((W - w) / 2, H - 64, w, 44, 12); hctx.stroke();
    hctx.fillStyle = '#ffe9a8';
    hctx.fillText(message, W / 2, H - 41);
    hctx.textAlign = 'left';
  }
  if (state === 'title') overlay('🏮 Lanterndeep', [
    'First person. Rain, stone, and something hunting you.',
    'Find every brass key. Reach the glowing exit portal.',
    'WASD walk · mouse look · SHIFT sprint · R restart',
    'Your lantern slows it. Sprinting is loud — she hears you run.',
    'F covers the lantern: she hunts where the light died. Do not walk.',
    'Never follow funeral paper. Trails here are directions.',
    'Empty red shoes walk in your light. Cover it and back away.',
    'Paper effigies turn their heads unwatched. Stare and back away.',
  ], 'Click or press SPACE to begin');
  if (state === 'won') overlay('✨ You escaped!', [
    `Time ${fmtTime(elapsed)}   ·   Steps ${steps} (par ${parSteps})   ·   Coins ${coinCount}/${coins.length}   ·   HP ${Math.ceil(hp)}`,
    steps <= parSteps ? 'A flawless route — not one wasted turn.' : 'The Warden is still in there, waiting.',
  ], 'Press SPACE for the next, deeper maze');
  if (state === 'dead') overlay('🩸 It got you.', [
    `The Warden dragged you under on level ${level + 1}.`,
    `Keys ${keysHeld}/${keys.length}   ·   Coins ${coinCount}/${coins.length}   ·   Time ${fmtTime(elapsed)}`,
  ], 'Press SPACE to try this maze again');
  if (joy) {
    hctx.strokeStyle = 'rgba(255,233,168,0.7)'; hctx.lineWidth = 3;
    hctx.beginPath(); hctx.arc(joy.x, joy.y, 46, 0, 7); hctx.stroke();
    hctx.fillStyle = 'rgba(255,207,92,0.85)';
    hctx.beginPath();
    hctx.arc(joy.x + Math.max(-40, Math.min(40, joy.dx)), joy.y + Math.max(-40, Math.min(40, joy.dy)), 20, 0, 7);
    hctx.fill();
  }
}
// Hidden by default (user request); M toggles it on.
function drawMinimap() {
  const mw = 230, mh = Math.round(mw * maze.rows / maze.cols);
  const x0 = W - mw - 26, y0 = 108;
  hctx.fillStyle = 'rgba(6,8,20,0.90)';
  roundRect(x0 - 10, y0 - 30, mw + 20, mh + 42, 10); hctx.fill();
  hctx.strokeStyle = '#33407e'; hctx.lineWidth = 2;
  roundRect(x0 - 10, y0 - 30, mw + 20, mh + 42, 10); hctx.stroke();
  hctx.fillStyle = '#8d8a7c'; hctx.font = 'bold 13px Verdana';
  const pct = Math.round((explored.size / (maze.cols * maze.rows)) * 100);
  hctx.fillText(`MAP ${pct}% explored`, x0, y0 - 14);
  const cw = mw / maze.cols, ch = mh / maze.rows;
  for (const c of maze.cells) {
    if (!explored.has(`${c.x},${c.y}`)) continue;
    hctx.fillStyle = '#2c3a7d';
    hctx.fillRect(x0 + c.x * cw, y0 + c.y * ch, cw, ch);
    hctx.strokeStyle = '#93a7ff'; hctx.lineWidth = 1;
    hctx.beginPath();
    if (c.walls[0]) { hctx.moveTo(x0 + c.x * cw, y0 + c.y * ch); hctx.lineTo(x0 + (c.x + 1) * cw, y0 + c.y * ch); }
    if (c.walls[3]) { hctx.moveTo(x0 + c.x * cw, y0 + c.y * ch); hctx.lineTo(x0 + c.x * cw, y0 + (c.y + 1) * ch); }
    hctx.stroke();
  }
  hctx.fillStyle = '#c8a75a';
  hctx.beginPath(); hctx.arc(x0 + (exit.x + 0.5) * cw, y0 + (exit.y + 0.5) * ch, 4.5, 0, 7); hctx.fill();
  for (const k of keys) if (!k.taken && explored.has(`${k.x},${k.y}`)) {
    hctx.fillStyle = '#ffd34d';
    hctx.beginPath(); hctx.arc(x0 + (k.x + 0.5) * cw, y0 + (k.y + 0.5) * ch, 3.6, 0, 7); hctx.fill();
  }
  hctx.fillStyle = '#ffffff'; hctx.strokeStyle = '#ffcf5c'; hctx.lineWidth = 2;
  hctx.beginPath(); hctx.arc(x0 + player.x * cw, y0 + player.y * ch, 5, 0, 7); hctx.fill(); hctx.stroke();
}
function overlay(title, lines, foot) {
  hctx.fillStyle = 'rgba(2,3,10,0.66)'; hctx.fillRect(0, 0, W, H);
  hctx.textAlign = 'center';
  // self-play: seven warning lines outgrew the old fixed layout and
  // the start prompt printed through them. Space by line count.
  const many = lines.length > 5;
  const gap = many ? 34 : 40;
  const firstY = H / 2 - (many ? 86 : 52);
  hctx.fillStyle = '#ffe9a8'; hctx.font = 'bold 66px Georgia';
  hctx.fillText(title, W / 2, firstY - 76);
  hctx.fillStyle = '#dbe4ff'; hctx.font = `${many ? 22 : 24}px Georgia`;
  lines.forEach((l, i) => hctx.fillText(l, W / 2, firstY + i * gap));
  hctx.fillStyle = '#c8a75a'; hctx.font = 'bold 26px Verdana';
  hctx.fillText(foot, W / 2, firstY + lines.length * gap + 34);
  hctx.textAlign = 'left';
}

// ---------- boot + screenshot poses (real state, posed deterministically) ----------
// Is the straight line between two points free of walls? (sampled)
function clearRay(x1, y1, x2, y2) {
  const stepsN = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 0.04);
  for (let i = 1; i < stepsN; i++) {
    const x = x1 + (x2 - x1) * i / stepsN, y = y1 + (y2 - y1) * i / stepsN;
    const cx = Math.floor(x), cy = Math.floor(y);
    for (let yy = cy - 1; yy <= cy + 1; yy++) for (let xx = cx - 1; xx <= cx + 1; xx++) {
      const c = maze.at(xx, yy);
      if (!c) continue; // border walls live on the edge cells themselves
      const segs = [];
      if (c.walls[0]) segs.push([xx, yy, xx + 1, yy]);
      if (c.walls[1]) segs.push([xx + 1, yy, xx + 1, yy + 1]);
      if (c.walls[2]) segs.push([xx, yy + 1, xx + 1, yy + 1]);
      if (c.walls[3]) segs.push([xx, yy, xx, yy + 1]);
      for (const [ax, ay, bx, by] of segs) {
        const dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
        if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) < 0.10) return false;
      }
    }
  }
  return true;
}
// Best viewpoint with a clear line to the exit at about `want` cells.
function exitViewpoint(want) {
  let best = null;
  for (const c of maze.cells) {
    const px = c.x + 0.5, py = c.y + 0.5;
    const d = Math.hypot(exit.x + 0.5 - px, exit.y + 0.5 - py);
    if (d < 1.4 || d > want + 2.2) continue;
    if (!clearRay(px, py, exit.x + 0.5, exit.y + 0.5)) continue;
    const score = Math.abs(d - want);
    if (!best || score < best.score) best = { px, py, d, score };
  }
  if (best) return best;
  // fallback: the cell that opens into the exit, backed off a little
  const dist = bfsDistances(maze, exit.x, exit.y);
  for (const c of maze.cells) {
    if (dist[c.y * maze.cols + c.x] !== 1) continue;
    const px = c.x + 0.5, py = c.y + 0.5;
    const d = Math.hypot(exit.x + 0.5 - px, exit.y + 0.5 - py);
    return { px: px - (exit.x + 0.5 - px) * 0.35, py: py - (exit.y + 0.5 - py) * 0.35, d: d * 1.35 };
  }
  return null;
}
wireSettings();
applySettings();
if (shotMode) document.getElementById('gear').style.display = 'none';
loadLevel(0);
state = 'title'; // boot to the title screen; click / SPACE begins
if (shotMode === 'start' || shotMode === 'title') {
  loadLevel(1);
  state = 'title';
  // title over the longest corridor view we can find
  let best = null;
  for (const c of maze.cells) {
    for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
      let len = 0, x = c.x, y = c.y;
      while (true) {
        const cell = maze.at(x, y);
        const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
        if (!cell || cell.walls[w]) break;
        x += dx; y += dy; len++;
      }
      if (!best || len > best.len) best = { c, dx, dy, len };
    }
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy);
  monster.stunUntil = now() + 999999;
  const fc = farCell(8); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
}
if (shotMode === 'play' || shotMode === 'noise') {
  loadLevel(1);
  // One frame: 3D corridor, exit portal ahead, Warden lunging between.
  const pose = exitViewpoint(4.6) || exitViewpoint(3);
  if (pose) {
    player.x = pose.px; player.y = pose.py;
    const dx = (exit.x + 0.5 - player.x) / pose.d;
    const dy = (exit.y + 0.5 - player.y) / pose.d;
    player.yaw = Math.atan2(dx, dy);
    const ahead = Math.min(2.0, Math.max(1.25, pose.d * 0.72));
    monster.x = player.x + dx * ahead - dy * 0.40;
    monster.y = player.y + dy * ahead + dx * 0.40;
  }
  player.pitch = -0.03;
  monster.wx = player.x; monster.wy = player.y;
  monster.revealed = 1; monster.lunge = 0.55; monster.phase = 2.2;
  stamina = 62; // mid-chase: the bar shows sprint has been spent
  hp = 66; lives = 2; // she has already clawed you once
  monster.stunUntil = now() + 999999;
  for (let y = 0; y < maze.rows; y++) for (let x = 0; x < maze.cols; x++)
    if (Math.hypot(x - player.x, y - player.y) < 9 || x + y < 14) explored.add(`${x},${y}`);
  keys[0].taken = true; keysHeld = 1; coinCount = 5; steps = 47; elapsed = 38.4;
  startTime = now() - elapsed * 1000;
  if (shotMode === 'noise') { runNoise = 2.6; runNoiseWarned = true; }
  say(shotMode === 'noise' ? 'SHE HEARD YOU RUN — she cut you off!'
    : 'IT FOUND YOU — the portal is ahead, RUN!', 999999);
}
if (shotMode === 'end') {
  loadLevel(1);
  const pose = exitViewpoint(2.6) || exitViewpoint(3.6);
  if (pose) {
    player.x = pose.px; player.y = pose.py;
    player.yaw = Math.atan2(exit.x + 0.5 - player.x, exit.y + 0.5 - player.y);
  }
  for (const c of maze.cells) explored.add(`${c.x},${c.y}`);
  keys.forEach((k) => { k.taken = true; }); keysHeld = keys.length;
  coinCount = 9; steps = parSteps + 9; elapsed = 74.2; state = 'won';
  monster.stunUntil = now() + 999999;
  const fc = farCell(8); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
}
if (shotMode === 'scare') {
  loadLevel(1);
  state = 'scare'; scareUntil = now() + 999999;
  redFlash = 0.8; shake = 10; hp = 66; lives = 2;
  monster.revealed = 1; monster.lunge = 1;
  say('', 0);
}
if (shotMode === 'bolt') {
  // deterministic storm frame: flash-lit corridor, her black
  // silhouette standing in it, lantern just died
  loadLevel(1);
  // longest straight corridor: she stands in it, centred, 2.8 cells out
  let best = null;
  for (const c of maze.cells) {
    for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
      let len = 0, x = c.x, y = c.y;
      while (true) {
        const cell = maze.at(x, y);
        const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
        if (!cell || cell.walls[w]) break;
        x += dx; y += dy; len++;
      }
      if (!best || len > best.len) best = { c, dx, dy, len };
    }
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy);
  silhouette = { x: player.x + best.dx * 2.35, y: player.y + best.dy * 2.35,
    apparition: true, scale: 1.16, until: now() + 999999 };
  player.pitch = -0.02;
  lightning = 0.92;
  lanternLevel = 0.06; lanternOutUntil = now() + 999999;
  hp = 66; lives = 2; stamina = 58; steps = 41; elapsed = 52.6;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 4;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('The lantern died. A whisper, right beside your ear…', 999999);
}
if (shotMode === 'count') {
  // deterministic frame: twentieth step. She whispers the number,
  // the counter bleeds, her shadow crosses the corridor ahead.
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.02;
  shadowCross = { x: player.x + best.dx * 2.5 - best.dy * 0.3,
    y: player.y + best.dy * 2.5 + best.dx * 0.3,
    vx: 0, vy: 0, bornAt: now(), until: now() + 999999 };
  countFlashUntil = now() + 999999;
  steps = 20; hp = 82; lives = 3; stamina = 71; elapsed = 31.4;
  startTime = now() - elapsed * 1000;
  coinCount = 3;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('\u2026twenty. She is counting your steps.', 999999);
}
if (shotMode === 'phantom') {
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.03;
  handprint = { x: player.x + best.dx * 1.7 - best.dy * 0.42, y: player.y + best.dy * 1.7 + best.dx * 0.42, until: now() + 999999 };
  silhouette = { x: player.x + best.dx * 3.4 + best.dy * 0.18, y: player.y + best.dy * 3.4 - best.dx * 0.18,
    apparition: true, scale: 1.05, until: now() + 999999 };
  lightning = 0.55; lanternLevel = 0.35; lanternOutUntil = now() + 999999;
  hp = 66; lives = 2; stamina = 44; steps = 53; elapsed = 67.8;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('That key was never there. Something is breathing behind you…', 999999);
}
if (shotMode === 'watcher') {
  // deterministic frame: you turned around. She is simply there,
  // frozen in the corridor, rain stopped, lantern low.
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.02;
  watcher = { x: player.x + best.dx * 1.85, y: player.y + best.dy * 1.85,
    bornAt: now(), until: now() + 999999, stare: 0 };
  rainLevel = 0; hushUntil = now() + 999999;
  lanternLevel = 0.85; hp = 66; lives = 2; stamina = 47; steps = 58; elapsed = 71.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('You turned around. The rain has stopped…', 999999);
}
if (shotMode === 'hair') {
  // deterministic frame: hair hangs across the corridor, and she
  // stands frozen behind it, watching through the strands
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.02;
  hairCurtain = { x: player.x + best.dx * 1.85, y: player.y + best.dy * 1.85,
    yaw: player.yaw, bornAt: now() - 3000, until: now() + 999999, seed: 42.5 };
  watcher = { x: player.x + best.dx * 3.15, y: player.y + best.dy * 3.15,
    bornAt: now(), until: now() + 999999, stare: 0 };
  lanternLevel = 0.95; hp = 66; lives = 2; stamina = 49; steps = 57; elapsed = 69.3;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Hair, hanging in the corridor. Something stands behind it…', 999999);
}
if (shotMode === 'prints') {
  // deterministic frame: you looked down. Bare wet prints walk the
  // corridor toward you, and she is standing where they start.
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.30;
  const toward = Math.atan2(-best.dx, -best.dy); // toes point at you
  for (let i = 0; i < 7; i++) {
    const d = 3.1 - i * 0.42;
    const p = spawnFootprint(player.x + best.dx * d, player.y + best.dy * d, toward);
    p.bornAt = now() - 400 - i * 60;
  }
  watcher = { x: player.x + best.dx * 3.15, y: player.y + best.dy * 3.15,
    bornAt: now(), until: now() + 999999, stare: 0 };
  rainLevel = 0.35; lanternLevel = 0.9;
  hp = 66; lives = 2; stamina = 51; steps = 63; elapsed = 78.9;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Wet footprints. Bare feet. They are following your path…', 999999);
}
if (shotMode === 'shadow') {
  // deterministic frame: her shadow stands beside yours, head
  // already turned, ember eyes open; she herself is far away
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.10;
  secondShadow = { bornAt: now() - 4200, until: now() + 999999, side: -1 };
  lanternLevel = 0.95; hp = 66; lives = 2; stamina = 58; steps = 49; elapsed = 61.7;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 5;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Your shadow has company. Do not look at it…', 999999);
}
if (shotMode === 'scratch') {
  // deterministic frame: fresh gouges run down the wall beside you,
  // and she stands at the end of them, where the scratching stopped
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.04;
  // gouges on the side wall, marching away from the camera
  const sx = -best.dy, sy = best.dx;
  for (let i = 0; i < 6; i++) {
    const d = 0.75 + i * 0.58;
    scratchMarks.push({ x: player.x + best.dx * d + sx * 0.47,
      y: player.y + best.dy * d + sy * 0.47, bornAt: now() - 300 - i * 120 });
  }
  watcher = { x: player.x + best.dx * 3.6, y: player.y + best.dy * 3.6,
    bornAt: now(), until: now() + 999999, stare: 0 };
  lanternLevel = 0.95; hp = 66; lives = 2; stamina = 54; steps = 52; elapsed = 64.1;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 5;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Nails. Inside the wall, keeping pace with you…', 999999);
}
if (shotMode === 'press') {
  // deterministic frame: her palm is mid-drag inside the lantern
  // paper, five streaks above it, rain rising past the corridor
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.02;
  paperPress = { bornAt: now() - 6000, until: now() + 4000, side: 1, told: true };
  rainRise = 1;
  watcher = { x: player.x + best.dx * 3.8, y: player.y + best.dy * 3.8,
    bornAt: now(), until: now() + 999999, stare: 0 };
  lanternLevel = 0.92; hp = 66; lives = 2; stamina = 51; steps = 57; elapsed = 71.3;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('A hand is pressing the lantern paper. From the inside…', 999999);
}
if (shotMode === 'writing') {
  // deterministic frame: face a dead-end wall, the three characters
  // fully seeped through it, her silhouette waiting down the side
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
    if (!c.walls[w]) continue; // want stone right ahead of this cell
    let back = 0, x = c.x, y = c.y; // corridor length behind us
    while (true) {
      const cell = maze.at(x, y);
      const bw = dy === -1 ? 2 : dx === 1 ? 3 : dy === 1 ? 0 : 1;
      if (!cell || cell.walls[bw]) break;
      x -= dx; y -= dy; back++;
    }
    if (!best || back > best.back) best = { c, dx, dy, back };
  }
  player.x = best.c.x + 0.5 - best.dx * 0.55;
  player.y = best.c.y + 0.5 - best.dy * 0.55;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.02;
  wetWriting = { x: best.c.x + 0.5 + best.dx * 0.30,
    y: best.c.y + 0.5 + best.dy * 0.30,
    bornAt: now() - 4000, until: now() + 999999, read: true, told: true };
  lanternLevel = 0.94; hp = 66; lives = 2; stamina = 58; steps = 61; elapsed = 83.7;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('别回头 — don’t turn around. She knows you read it…', 999999);
}
if (shotMode === 'puddle') {
  // deterministic frame: you looked down at the puddle at your feet
  // and her face is in it, upside down, red eyes open — she is
  // standing behind you and the water is telling the truth
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.42;
  puddleFace = { x: player.x + best.dx * 1.32, y: player.y + best.dy * 1.32,
    yaw: player.yaw, bornAt: now() - 3000, until: now() + 999999,
    stare: 0.8, rose: false, told: true };
  watcher = { x: player.x + best.dx * 3.4, y: player.y + best.dy * 3.4,
    bornAt: now(), until: now() + 999999, stare: 0 };
  rainLevel = 0.5; lanternLevel = 0.94;
  hp = 66; lives = 2; stamina = 54; steps = 59; elapsed = 76.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('She is upside down. She is behind you. Do not stare…', 999999);
}
if (shotMode === 'mirror') {
  // deterministic frame: she stands mid-corridor walking backwards,
  // facing you, keeping her distance — advance and she retreats
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.06;
  mirrorWalker = { x: player.x + best.dx * 2.55, y: player.y + best.dy * 2.55,
    bornAt: now() - 3000, until: now() + 999999, keep: 2.6,
    corneredFor: 0, phase: 1.2, stepAt: 0, told: true };
  rainLevel = 0.7; lanternLevel = 0.94;
  hp = 66; lives = 2; stamina = 54; steps = 59; elapsed = 76.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Advance and she retreats. Retreat and she advances…', 999999);
}
if (shotMode === 'paper') {
  // deterministic frame: funeral paper laying its trail down the
  // longest corridor, slips at falling heights toward the camera
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.10;
  const slips = [];
  for (let i = 0; i < 7; i++) {
    const d = 1.1 + i * 0.42, side = Math.sin(i * 2.1) * 0.24;
    slips.push({ x: player.x + best.dx * d - best.dy * side,
      y: player.y + best.dy * d + best.dx * side,
      h: 0.35 + (i % 4) * 0.55, bornAt: now() - i * 900,
      phase: i * 1.7, counted: i === 0, sway: Math.sin(i * 2.6) * 0.1 });
  }
  paperTrail = { bornAt: now() - 4000, until: now() + 999999, slips,
    nextSlipAt: now() + 999999, followed: 1, told: true,
    startX: player.x, startY: player.y };
  rainLevel = 0.7; lanternLevel = 0.94;
  hp = 66; lives = 2; stamina = 54; steps = 59; elapsed = 76.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Paper money, drifting against the rain…', 999999);
}
if (shotMode === 'wallface') {
  // deterministic frame: her face pressing through the end wall of
  // the corridor, cracks running, red eyes open — you stared too long
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5;
  player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.04;
  // side wall ahead, same landing as the live event (self-play:
  // the end-wall pose hid her behind a crate prop)
  const rx = -best.dy, ry = best.dx;
  let side = 1;
  for (const s of [1, -1]) {
    const bx = player.x + best.dx * 2.0 + rx * s * 0.72;
    const by = player.y + best.dy * 2.0 + ry * s * 0.72;
    if (blocked(bx, by)) { side = s; break; }
  }
  wallFace = { x: player.x + best.dx * 2.0 + rx * side * 0.28,
    y: player.y + best.dy * 2.0 + ry * side * 0.28,
    bornAt: now() - 3000, until: now() + 999999, press: 0.78, told: true };
  player.yaw = Math.atan2(wallFace.x - player.x, wallFace.y - player.y);
  rainLevel = 0.7; lanternLevel = 0.94;
  hp = 66; lives = 2; stamina = 54; steps = 59; elapsed = 76.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Do not look at it. Looking is how she gets through…', 999999);
}
if (shotMode === 'cover') {
  // deterministic frame: lantern covered to a bean of fire, her red
  // eyes searching the corridor where your light died — you are not
  // there any more, and she does not know that yet
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.03;
  lanternCovered = true; coverTold = true;
  lastLitCell = { x: Math.floor(player.x + best.dx * 2.4),
    y: Math.floor(player.y + best.dy * 2.4) };
  monster.x = player.x + best.dx * 2.6; monster.y = player.y + best.dy * 2.6;
  monster.wx = monster.x; monster.wy = monster.y;
  monster.mode = 'search'; monster.revealed = 0.22; monster.lunge = 0;
  monster.stunUntil = now() + 999999;
  rainLevel = 0.7; lanternLevel = 0.07;
  hp = 66; lives = 2; stamina = 54; steps = 59; elapsed = 76.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  say('She is searching where your light died…', 999999);
}
if (shotMode === 'ceil') {
  // deterministic frame: she hangs upside down over the longest
  // corridor, hair falling, face already most of the way down —
  // because whoever took this picture looked up
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = 0.30;
  ceilFace = { x: player.x + best.dx * 1.65, y: player.y + best.dy * 1.65,
    bornAt: now() - 3000, until: now() + 999999, drop: 0.72, told: true,
    lastAt: now() };
  rainLevel = 0.7; lanternLevel = 0.94;
  hp = 66; lives = 2; stamina = 54; steps = 59; elapsed = 76.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Looking up lets her down. Eyes on the stone…', 999999);
}
if (shotMode === 'crawl') {
  // deterministic frame: she is on her belly in the longest
  // corridor, face low over the wet stone, eyes at ankle height —
  // and whoever took this picture is looking down at her
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.36;
  crawler = { x: player.x + best.dx * 2.25, y: player.y + best.dy * 2.25,
    bornAt: now() - 3000, until: now() + 999999, phase: 1.4, told: true,
    scrapeAt: 0, repath: 0, wx: player.x, wy: player.y, speedNow: 1.38 };
  rainLevel = 0.7; lanternLevel = 0.94;
  hp = 66; lives = 2; stamina = 54; steps = 59; elapsed = 76.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Do not look down at her. Looking pulls her closer…', 999999);
}
if (shotMode === 'shoes') {
  // deterministic frame: empty red embroidered shoes mid-step in
  // the longest corridor, toes pointed at the lantern, watcher
  // standing where the steps are coming from
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.42;
  redShoes = { x: player.x + best.dx * 1.62, y: player.y + best.dy * 1.62,
    bornAt: now() - 3000, until: now() + 999999, ageFor: 3, durSec: 999999,
    phase: 1.1, told: true,
    freezeTold: false, stepAt: 0, repath: 0,
    wx: player.x, wy: player.y, speedNow: 0.48, walking: true, lostFor: 0 };
  watcher = { x: player.x + best.dx * 3.15, y: player.y + best.dy * 3.15,
    bornAt: now(), until: now() + 999999, stare: 0 };
  rainLevel = 0.7; lanternLevel = 0.94;
  hp = 66; lives = 2; stamina = 54; steps = 59; elapsed = 76.4;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 6;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Empty red shoes. They walk in your light…', 999999);
}
if (shotMode === 'still') {
  // deterministic frame: she stands mid-corridor after the second
  // relight — closer than she was, still not moving, eyes burning
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.06;
  stillOne = { x: player.x + best.dx * 2.35, y: player.y + best.dy * 2.35,
    stage: 2, phase: 'lit', phaseFor: 0, ageFor: 8, unseenFor: 0, told: true, seenOnce: true };
  stillDim = 0.96; rainLevel = 0.75; lanternLevel = 0.94;
  hp = 66; lives = 2; stamina = 51; steps = 63; elapsed = 88.2;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 7;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Closer. Cover the lantern — or do not let it die again…', 999999);
}
if (shotMode === 'splash') {
  // deterministic frame: ripple rings walking down the longest
  // corridor toward the camera, the nearest already at her feet
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.30;
  splashRings = [3.4, 2.5, 1.65, 0.9].map((d, i) => ({
    x: player.x + best.dx * d, y: player.y + best.dy * d,
    bornAt: now(), age: 0.25 + i * 0.45, final: i === 3,
  }));
  splashWalk = { route: splashRings.map((r) => ({ x: r.x, y: r.y })),
    idx: 3, stepFor: 0, told: true, tx: player.x, ty: player.y };
  rainLevel = 0.85; lanternLevel = 0.96;
  hp = 66; lives = 2; stamina = 54; steps = 63; elapsed = 88.2;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 7;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('Three rings away. Leave this spot — sideways, not back…', 999999);
}
if (shotMode === 'effigy') {
  // deterministic frame: paper bride mid-corridor, head three
  // quarters turned because whoever took this picture looked away
  loadLevel(1);
  let best = null;
  for (const c of maze.cells) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]) {
    let len = 0, x = c.x, y = c.y;
    while (true) {
      const cell = maze.at(x, y);
      const w = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
      if (!cell || cell.walls[w]) break;
      x += dx; y += dy; len++;
    }
    if (!best || len > best.len) best = { c, dx, dy, len };
  }
  player.x = best.c.x + 0.5; player.y = best.c.y + 0.5;
  player.yaw = Math.atan2(best.dx, best.dy); player.pitch = -0.02;
  paperEffigy = { x: player.x + best.dx * 2.55, y: player.y + best.dy * 2.55,
    bornAt: now() - 6000, ageFor: 6, head: 0.72, unseenFor: 1.4,
    seenOnce: true, steps: 2, side: 1, told: true, creakStage: 2, hop: 0.35 };
  rainLevel = 0.78; lanternLevel = 0.95;
  hp = 66; lives = 2; stamina = 54; steps = 63; elapsed = 88.2;
  startTime = now() - elapsed * 1000;
  keys[0].taken = true; keysHeld = 1; coinCount = 7;
  monster.stunUntil = now() + 999999;
  const fc = farCell(9); monster.x = fc.x + 0.5; monster.y = fc.y + 0.5;
  say('One painted eye is on you. Look at her — now…', 999999);
}
if (shotMode) document.title = JSON.stringify({
  shot: shotMode, state, level, player, exit,
  monster: { x: monster.x, y: monster.y }, keysHeld,
});
window.LANTERNDEEP = {
  get state() { return state; },
  get player() { return player; },
  get monster() { return monster; },
  get monsters() { return monsters; },
  get lives() { return lives; },
  get stamina() { return stamina; },
  get hp() { return hp; },
  bolt: () => triggerLightning(),
  lanternOut: () => startLanternOut(),
  get lanternLevel() { return lanternLevel; },
  get flameMix() { return flameMix; },
  get lanternOutActive() { return now() < lanternOutUntil; },
  get silhouette() { return silhouette; },
  get events() { return { ...events }; },
  get settings() { return settings; },
  get menuOpen() { return menuOpen; },
  get rage() { return rage(); },
  get lightning() { return lightning; },
  setElapsed: (s) => { startTime = now() - s * 1000; elapsed = s; },
  loadLevel: (i) => loadLevel(i),
  get showMap() { return showMap; },
  get thirdPerson() { return thirdPerson; },
  ambush: () => startAmbush(),
  scare: () => jumpscare(),
  echo: () => echoStep(false),
  relightApproach: () => relightApproach(),
  phantom: () => spawnPhantomKey(),
  triggerPhantom: () => triggerPhantomKey(),
  get phantomKey() { return phantomKey; },
  get handprint() { return handprint; },
  hush: () => startHush(),
  cry: () => startCry(),
  armWatcher: () => armWatcher(),
  spawnWatcher: () => spawnWatcher(),
  get watcher() { return watcher; },
  get watcherArmed() { return now() < watcherArmedUntil; },
  secondShadow: () => startSecondShadow(),
  scratch: () => startScratchTrail(),
  paperPress: () => startPaperPress(),
  wetWriting: () => startWetWriting(),
  get writing() { return wetWriting && { ...wetWriting }; },
  puddleFace: () => startPuddleFace(),
  get puddle() { return puddleFace && { ...puddleFace }; },
  paperTrail: () => startPaperTrail(),
  get paper() { return paperTrail && { slips: paperTrail.slips.length,
    followed: paperTrail.followed,
    slipList: paperTrail.slips.map((s) => ({ x: s.x, y: s.y, h: s.h, counted: s.counted })) }; },
  toggleCover: () => toggleCover(),
  get lanternCovered() { return lanternCovered; },
  get lastLitCell() { return lastLitCell && { ...lastLitCell }; },
  wallFace: () => startWallFace(),
  get wallFaceState() { return wallFace && { ...wallFace }; },
  ceilFace: () => startCeilFace(),
  crawler: () => startCrawler(),
  get crawlerState() { return crawler && { ...crawler,
    dist: Math.hypot(crawler.x - player.x, crawler.y - player.y) }; },
  get ceilState() { return ceilFace && { ...ceilFace }; },
  redShoes: () => startRedShoes(),
  get shoeState() { return redShoes && { ...redShoes,
    dist: Math.hypot(redShoes.x - player.x, redShoes.y - player.y) }; },
  stillOne: () => startStillOne(),
  get stillState() { return stillOne && { ...stillOne,
    dist: Math.hypot(stillOne.x - player.x, stillOne.y - player.y) }; },
  get stillDim() { return stillDim; },
  splashWalk: () => startSplashWalk(),
  get splashState() { return splashWalk && { idx: splashWalk.idx,
    total: splashWalk.route.length, tx: splashWalk.tx, ty: splashWalk.ty,
    route: splashWalk.route.map((r) => ({ ...r })),
    rings: splashRings.length,
    distToTarget: Math.hypot(player.x - splashWalk.tx, player.y - splashWalk.ty) }; },
  get splashRings() { return splashRings.map((r) => ({ ...r })); },
  paperEffigy: () => startPaperEffigy(),
  get effigyState() { return paperEffigy && { ...paperEffigy,
    dist: Math.hypot(paperEffigy.x - player.x, paperEffigy.y - player.y) }; },
  setPitch: (v) => { player.pitch = v; },
  mirrorWalker: () => startMirrorWalker(),
  get mirror() { return mirrorWalker && { ...mirrorWalker,
    dist: Math.hypot(mirrorWalker.x - player.x, mirrorWalker.y - player.y) }; },
  get press() { return paperPress && { ...paperPress }; },
  get rainRise() { return rainRise; },
  get pressDraw() { return pressDraw; },
  get scratchMarks() { return scratchMarks.map((m) => ({ ...m })); },
  get scratchActive() { return !!scratchTrail; },
  get shadow() { return secondShadow && { ...secondShadow }; },
  get turnAcc() { return turnAcc; },
  get crySource() { return crySource; },
  get footprints() { return footprints.map((p) => ({ ...p })); },
  get trailCrumbs() { return trailCrumbs.length; },
  spawnFootprint: (x, y, yaw) => spawnFootprint(x, y, yaw),
  get rainLevel() { return rainLevel; },
  get hushActive() { return now() < hushUntil; },
  spawnHair: () => spawnHairCurtain(),
  touchHair: () => touchHairCurtain(),
  get hairCurtain() { return hairCurtain; },
  get idleStage() { return idleStage; },
  get stillFor() { return (now() - lastMoveAt) / 1000; },
  sheCounts: () => sheCounts(),
  get shadowCross() { return shadowCross; },
  get countFlash() { return now() < countFlashUntil; },
  get runNoise() { return runNoise; },
  setRunNoise: (v) => { runNoise = v; },
  noiseCutoff: () => triggerNoiseCutoff(true),
  get exitHunt() { return exitHunt; },
  get exit() { return exit; },
  get keysHeld() { return keysHeld; },
  startExitHunt: () => startExitHunt(),
  get dread() { return { name: dreadName, busy: now() < dreadUntil,
    remainMs: Math.max(0, dreadUntil - now()),
    reserved: dreadReserved,
    reservedRemainMs: Math.max(0, dreadReservedUntil - now()) }; },
  get autoScale() { return autoScale; },
  get fps() { return fpsEma > 0 ? Math.round(1 / fpsEma) : 0; },
};
let last = now(), fpsEma = 0, slowFor = 0;
function frame(ts) {
  const rawDt = (ts - last) / 1000;
  const dt = Math.min(0.25, rawDt); last = ts;
  // adaptive quality: sustained <24fps steps the render scale down
  // (never up, never in screenshot mode, user setting untouched) so
  // a weak GPU keeps the chase at full speed instead of slideshow
  if (!shotMode && rawDt > 0 && rawDt < 2) {
    fpsEma = fpsEma ? fpsEma * 0.92 + rawDt * 0.08 : rawDt;
    if (fpsEma > 1 / 24 && autoScale > 0.42) {
      slowFor += rawDt;
      if (slowFor > 2.5) {
        slowFor = 0;
        autoScale = Math.max(0.42, autoScale * 0.74);
        events.autoQualityDrops++;
        applySettings();
      }
    } else slowFor = 0;
  }
  // substep so low-fps devices do not fall into slow motion (she must stay fast)
  if (!shotMode && !menuOpen) { const n = Math.max(1, Math.ceil(dt / (1 / 60))); for (let i = 0; i < n; i++) update(dt / n); }
  render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
