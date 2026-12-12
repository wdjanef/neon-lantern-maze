// Lanterndeep maze core.
//
// Everything here is deterministic: the same seed always carves the same
// corridors, drops the exit in the same far corner and scatters keys and
// coins in the same cells. That matters for fairness (a level can be
// replayed and learned) and for screenshots (a pose URL reproduces a shot).
//
// Wall convention, used by every other module:
//   walls[0] = north edge, walls[1] = east, walls[2] = south, walls[3] = west.
// A true entry means stone; false means the corridor continues that way.
// Neighbouring cells always agree: if my east is open, your west is open.

// Direction table: [dx, dy, myWall, theirWall].
const DIRS = [
  [0, -1, 0, 2], // north
  [1, 0, 1, 3], // east
  [0, 1, 2, 0], // south
  [-1, 0, 3, 1], // west
];

// Small fast LCG. Not cryptographic; it only needs to be stable across
// browsers and cheap enough to call thousands of times per level.
export function makeRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    // A second xor-fold keeps low bits from cycling visibly in placement.
    const mixed = state ^ (state >>> 13);
    return (mixed >>> 0) / 4294967296;
  };
}

function blankCells(cols, rows) {
  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      cells.push({
        x,
        y,
        walls: [true, true, true, true],
        carved: false,
      });
    }
  }
  return cells;
}

// Recursive-backtracker carve, written iteratively so a big grid cannot
// blow the call stack. Afterwards we braid the maze: roughly half of the
// dead ends get one extra wall knocked through, turning traps into loops.
// Loops are what let a chased player break line of sight instead of dying
// in a cul-de-sac, so the horror stays tense rather than unfair.
export function generateMaze(cols, rows, seed) {
  const rand = makeRng(seed);
  const cells = blankCells(cols, rows);
  const at = (x, y) => {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
    return cells[y * cols + x];
  };

  const start = at(0, 0);
  start.carved = true;
  const stack = [start];

  while (stack.length > 0) {
    const here = stack[stack.length - 1];
    const options = [];
    for (const [dx, dy, wall, opposite] of DIRS) {
      const next = at(here.x + dx, here.y + dy);
      if (next && !next.carved) options.push([next, wall, opposite]);
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const pick = options[Math.floor(rand() * options.length)];
    const [next, wall, opposite] = pick;
    here.walls[wall] = false;
    next.walls[opposite] = false;
    next.carved = true;
    stack.push(next);
  }

  braidDeadEnds(cells, at, rand);
  return { cols, rows, cells, at };
}

function braidDeadEnds(cells, at, rand) {
  for (const cell of cells) {
    const closedCount = cell.walls.reduce((n, w) => n + (w ? 1 : 0), 0);
    if (closedCount !== 3) continue; // only true dead ends
    if (rand() >= 0.45) continue; // keep some dead ends for hiding spots
    const candidates = [];
    for (const [dx, dy, wall, opposite] of DIRS) {
      const neighbour = at(cell.x + dx, cell.y + dy);
      if (cell.walls[wall] && neighbour) {
        candidates.push([neighbour, wall, opposite]);
      }
    }
    if (candidates.length === 0) continue;
    const [neighbour, wall, opposite] =
      candidates[Math.floor(rand() * candidates.length)];
    cell.walls[wall] = false;
    neighbour.walls[opposite] = false;
  }
}

// Breadth-first distances over open corridors. Returns a flat array indexed
// y * cols + x; -1 means unreachable (should not happen after carving, but
// callers treat -1 as "do not place anything here" just in case).
export function bfsDistances(maze, sx, sy) {
  const { cols, rows, at } = maze;
  const dist = new Array(cols * rows).fill(-1);
  const queue = [[sx, sy]];
  dist[sy * cols + sx] = 0;
  let head = 0; // index pointer instead of shift(): O(1) dequeue
  while (head < queue.length) {
    const [x, y] = queue[head++];
    const cell = at(x, y);
    const here = dist[y * cols + x];
    for (const [dx, dy, wall] of DIRS) {
      if (cell.walls[wall]) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (dist[ny * cols + nx] !== -1) continue;
      dist[ny * cols + nx] = here + 1;
      queue.push([nx, ny]);
    }
  }
  return dist;
}

// Placement rules:
//   - Exit: the single farthest cell from spawn by corridor distance, so a
//     level always asks for a real journey, never a lucky early turn.
//   - Keys: drawn from the far half of the maze, spread at least 4 cells
//     (Manhattan) apart, so collecting them means crossing the map.
//   - Coins: anywhere reachable beyond the opening steps, same spacing,
//     rewarding detours without clustering all value in one corridor.
// parSteps is the exit distance; the HUD uses it for the par timer.
export function placeItems(maze, seed, keyCount, coinCount) {
  const rand = makeRng(seed * 7919 + 13);
  const dist = bfsDistances(maze, 0, 0);
  const ranked = maze.cells
    .map((cell) => ({ cell, d: dist[cell.y * maze.cols + cell.x] }))
    .filter((entry) => entry.d > 4)
    .sort((a, b) => b.d - a.d);

  const exit = ranked[0].cell;
  const taken = new Set(['0,0', exit.x + ',' + exit.y]);

  function pickSpread(count, pool) {
    const picks = [];
    let guard = 0;
    while (picks.length < count && guard++ < 600) {
      const entry = pool[Math.floor(rand() * pool.length)];
      const id = entry.cell.x + ',' + entry.cell.y;
      if (taken.has(id)) continue;
      const tooClose = picks.some(
        (p) => Math.abs(p.x - entry.cell.x) + Math.abs(p.y - entry.cell.y) < 4,
      );
      if (tooClose) continue;
      taken.add(id);
      picks.push(entry.cell);
    }
    return picks;
  }

  const farPool = ranked.slice(0, Math.max(12, ranked.length >> 1));
  const keys = pickSpread(keyCount, farPool);
  const coins = pickSpread(coinCount, ranked);
  return { exit, keys, coins, parSteps: ranked[0].d };
}
