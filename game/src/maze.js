// Seeded maze generation: recursive backtracker with braided loops,
// key/coin placement on far cells, and BFS distances for fair placement.

export function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function generateMaze(cols, rows, seed) {
  const rand = makeRng(seed);
  const cells = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++)
      cells.push({ x, y, walls: [true, true, true, true], seen: false });
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? null : cells[y * cols + x]);
  const stack = [at(0, 0)];
  at(0, 0).seen = true;
  const dirs = [[0, -1, 0, 2], [1, 0, 1, 3], [0, 1, 2, 0], [-1, 0, 3, 1]];
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = dirs.filter(([dx, dy]) => { const n = at(cur.x + dx, cur.y + dy); return n && !n.seen; });
    if (!options.length) { stack.pop(); continue; }
    const [dx, dy, wall, opp] = options[Math.floor(rand() * options.length)];
    const next = at(cur.x + dx, cur.y + dy);
    cur.walls[wall] = false;
    next.walls[opp] = false;
    next.seen = true;
    stack.push(next);
  }
  // Braid: knock out some dead-end walls so wrong turns loop back instead of trapping.
  for (const c of cells) {
    if (c.walls.filter(Boolean).length === 3 && rand() < 0.45) {
      const closed = dirs.filter(([dx, dy, w]) => c.walls[w] && at(c.x + dx, c.y + dy));
      if (closed.length) {
        const [dx, dy, w, opp] = closed[Math.floor(rand() * closed.length)];
        c.walls[w] = false;
        at(c.x + dx, c.y + dy).walls[opp] = false;
      }
    }
  }
  return { cols, rows, cells, at };
}

export function bfsDistances(maze, sx, sy) {
  const dist = new Array(maze.cols * maze.rows).fill(-1);
  const queue = [[sx, sy]];
  dist[sy * maze.cols + sx] = 0;
  const dirs = [[0, -1, 0], [1, 0, 1], [0, 1, 2], [-1, 0, 3]];
  while (queue.length) {
    const [x, y] = queue.shift();
    const cell = maze.at(x, y);
    for (const [dx, dy, w] of dirs) {
      if (cell.walls[w]) continue;
      const nx = x + dx, ny = y + dy;
      if (dist[ny * maze.cols + nx] === -1) {
        dist[ny * maze.cols + nx] = dist[y * maze.cols + x] + 1;
        queue.push([nx, ny]);
      }
    }
  }
  return dist;
}

export function placeItems(maze, seed, keyCount, coinCount) {
  const rand = makeRng(seed * 7919 + 13);
  const dist = bfsDistances(maze, 0, 0);
  const ranked = maze.cells
    .map((c) => ({ c, d: dist[c.y * maze.cols + c.x] }))
    .filter((e) => e.d > 4)
    .sort((a, b) => b.d - a.d);
  const exit = ranked[0].c;
  const used = new Set([`0,0`, `${exit.x},${exit.y}`]);
  const pickSpread = (count, pool) => {
    const picks = [];
    let guard = 0;
    while (picks.length < count && guard++ < 400) {
      const e = pool[Math.floor(rand() * pool.length)];
      const id = `${e.c.x},${e.c.y}`;
      if (used.has(id)) continue;
      if (picks.some((p) => Math.abs(p.x - e.c.x) + Math.abs(p.y - e.c.y) < 4)) continue;
      used.add(id);
      picks.push(e.c);
    }
    return picks;
  };
  const farPool = ranked.slice(0, Math.max(12, ranked.length >> 1));
  const keys = pickSpread(keyCount, farPool);
  const coins = pickSpread(coinCount, ranked);
  return { exit, keys, coins, parSteps: ranked[0].d };
}
