/* SAVIOUR — boat navigation.
   A small, fast A* layer over the deterministic city plan shared by the 2D
   map and the 3D scene. Boats get a water-preferring route that goes around
   buildings and stop at a clear approach point beside each rescue site
   instead of steering through the landmark itself.

   Performance notes:
   - Obstacle occupancy is rasterised once per clearance level and cached.
   - A* reuses scratch typed arrays instead of allocating per search.
   - Paths are cached by start/goal cell, so re-dispatching to the same site
     from the same dock costs a Map lookup instead of another search. */
(function (SV) {
  'use strict';

  const W = SV.WORLD.w;
  const H = SV.WORLD.h;
  const EPS = 1e-6;
  const MAX_CACHE = 96;

  /* Water now includes the explicit canal network carved through the city.
     data.js owns the test so the map, the 3D water and the router agree. */
  const waterAt = (x, y) => SV.isWaterAt ? SV.isWaterAt(x, y) : false;

  const rectClear = (x, y, o, radius) =>
    Math.abs(x - o.x) >= (o.w || 0) / 2 + radius ||
    Math.abs(y - o.y) >= (o.h || 0) / 2 + radius;

  /* All static obstacles: generated blocks plus landmark footprints. */
  function blocked(x, y, radius, ignoreId) {
    const r = radius || 0;
    const city = SV.CITY || [];
    for (let i = 0; i < city.length; i++) {
      if (!rectClear(x, y, city[i], r)) return true;
    }
    const sites = SV.SITE_OBSTACLES || [];
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      if (ignoreId && s.id === ignoreId) continue;
      if (!rectClear(x, y, s, r)) return true;
    }
    return false;
  }

  function lineClear(ax, ay, bx, by, radius) {
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(dist / 7));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (blocked(ax + (bx - ax) * t, ay + (by - ay) * t, radius)) return false;
    }
    return true;
  }

  function pathLength(points) {
    let n = 0;
    for (let i = 1; i < (points ? points.length : 0); i++) {
      n += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return n;
  }

  /* ---- rasterised occupancy, cached per clearance ---- */
  const CELL = 12;
  const COLS = Math.ceil(W / CELL);
  const ROWS = Math.ceil(H / CELL);
  const COUNT = COLS * ROWS;
  const grids = new Map();
  let waterMask = null;

  /* One pass over the cell centres; A* then reads a byte instead of testing
     every canal segment for every neighbour. */
  function waterCells() {
    if (waterMask) return waterMask;
    waterMask = new Uint8Array(COUNT);
    for (let r = 0; r < ROWS; r++) {
      const wy = (r + 0.5) * CELL;
      for (let c = 0; c < COLS; c++) {
        if (waterAt((c + 0.5) * CELL, wy)) waterMask[r * COLS + c] = 1;
      }
    }
    return waterMask;
  }

  function gridFor(clearance) {
    const key = clearance | 0;
    let grid = grids.get(key);
    if (grid) return grid;
    grid = new Uint8Array(COUNT);
    for (let r = 0; r < ROWS; r++) {
      const wy = (r + 0.5) * CELL;
      for (let c = 0; c < COLS; c++) {
        if (blocked((c + 0.5) * CELL, wy, key)) grid[r * COLS + c] = 1;
      }
    }
    grids.set(key, grid);
    return grid;
  }

  /* ---- binary min-heap for A* ---- */
  function Heap() { this.a = []; }
  Heap.prototype.push = function (v) {
    const a = this.a;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      const t = a[p]; a[p] = a[i]; a[i] = t;
      i = p;
    }
  };
  Heap.prototype.pop = function () {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length && last) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        const t = a[m]; a[m] = a[i]; a[i] = t;
        i = m;
      }
    }
    return top;
  };
  Heap.prototype.size = function () { return this.a.length; };

  /* Scratch buffers — one allocation, reset with fill() per search. */
  let gScore = null;
  let cameFrom = null;
  let closed = null;

  function ensureScratch() {
    if (!gScore) {
      gScore = new Float32Array(COUNT);
      cameFrom = new Int32Array(COUNT);
      closed = new Uint8Array(COUNT);
    }
  }

  function search(start, goal, opts) {
    const clearance = opts.clearance == null ? 11 : opts.clearance;
    const waterCost = opts.waterCost == null ? 5 : opts.waterCost;
    const grid = gridFor(clearance);
    const wet = waterCells();
    ensureScratch();

    const toCell = (p) => ({
      c: Math.max(0, Math.min(COLS - 1, Math.floor(p.x / CELL))),
      r: Math.max(0, Math.min(ROWS - 1, Math.floor(p.y / CELL)))
    });
    const sc = toCell(start);
    const gc = toCell(goal);
    const sIdx = sc.r * COLS + sc.c;
    const gIdx = gc.r * COLS + gc.c;

    gScore.fill(Infinity);
    cameFrom.fill(-1);
    closed.fill(0);
    const open = new Heap();

    const h = (c, r) => {
      const dx = Math.abs(c - gc.c);
      const dy = Math.abs(r - gc.r);
      return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy);
    };

    gScore[sIdx] = 0;
    open.push({ i: sIdx, c: sc.c, r: sc.r, f: h(sc.c, sc.r) });

    let guard = 0;
    while (open.size() && guard++ < COUNT * 2) {
      const cur = open.pop();
      if (cur.i === gIdx) break;
      if (closed[cur.i]) continue;
      closed[cur.i] = 1;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nc = cur.c + dx;
          const nr = cur.r + dy;
          if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
          const ni = nr * COLS + nc;
          if (closed[ni]) continue;

          // Start and goal cells are always allowed; they may sit on a
          // landmark footprint (the boat is heading to its approach point).
          if (ni !== sIdx && ni !== gIdx && grid[ni]) continue;
          if (dx && dy) {
            if (grid[cur.r * COLS + nc] || grid[nr * COLS + cur.c]) continue;
          }

          const step = dx && dy ? Math.SQRT2 : 1;
          const land = wet[ni] ? 1 : waterCost;
          const ng = gScore[cur.i] + step * land;
          if (ng + EPS >= gScore[ni]) continue;
          gScore[ni] = ng;
          cameFrom[ni] = cur.i;
          open.push({ i: ni, c: nc, r: nr, f: ng + h(nc, nr) * 1.02 });
        }
      }
    }

    if (cameFrom[gIdx] === -1 && gIdx !== sIdx) return null;

    const cells = [];
    let at = gIdx;
    let safety = 0;
    while (at !== -1 && safety++ < COUNT) {
      const c = at % COLS;
      const r = (at / COLS) | 0;
      cells.push({ x: (c + 0.5) * CELL, y: (r + 0.5) * CELL });
      if (at === sIdx) break;
      at = cameFrom[at];
    }
    cells.reverse();
    if (!cells.length) return null;

    // Snap the ends to the real world positions so the boat starts and stops
    // exactly where the simulation expects.
    cells[0] = { x: start.x, y: start.y };
    const last = cells[cells.length - 1];
    if (lineClear(last.x, last.y, goal.x, goal.y, Math.max(8, clearance * 0.8))) {
      cells[cells.length - 1] = { x: goal.x, y: goal.y };
    } else {
      cells.push({ x: goal.x, y: goal.y });
    }

    // String-pull: keep only the furthest visible waypoint from each corner.
    // Clearance must exceed the hull radius, otherwise a smoothed segment can
    // clip a corner and the collision guard will bring the boat to a stop.
    // A shortcut may only leave the water briefly; otherwise smoothing would
    // cut across a city block and the boat would appear to drive on land.
    const drySamples = (ax, ay, bx, by) => {
      const dist = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(dist / 10));
      let dry = 0;
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        if (!waterAt(ax + (bx - ax) * t, ay + (by - ay) * t)) dry++;
      }
      return dry;
    };
    const goalOnWater = waterAt(goal.x, goal.y);
    const smooth = [cells[0]];
    let i = 0;
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      for (; j > i + 1; j--) {
        if (!lineClear(cells[i].x, cells[i].y, cells[j].x, cells[j].y, Math.max(8, clearance * 0.8))) continue;
        const dry = drySamples(cells[i].x, cells[i].y, cells[j].x, cells[j].y);
        // The last hop may finish on dry ground when the berth itself is dry.
        const allowance = (j === cells.length - 1 && !goalOnWater) ? 99 : 0;
        if (dry <= allowance) break;
      }
      smooth.push(cells[j]);
      i = j;
    }
    return smooth;
  }

  const pathCache = new Map();
  const cacheKey = (a, b) =>
    `${Math.round(a.x / 8)},${Math.round(a.y / 8)}|${Math.round(b.x / 8)},${Math.round(b.y / 8)}`;

  function findPath(start, goal) {
    if (!start || !goal) return [];
    if (Math.hypot(goal.x - start.x, goal.y - start.y) < 4) return [{ ...start }, { ...goal }];

    const key = cacheKey(start, goal);
    const hit = pathCache.get(key);
    if (hit) return hit.map(p => ({ x: p.x, y: p.y }));

    const attempts = [
      { clearance: 12, waterCost: 6 },
      { clearance: 10, waterCost: 3 },
      { clearance: 8, waterCost: 1.3 }
    ];
    let path = null;
    for (const a of attempts) {
      path = search(start, goal, a);
      if (path && path.length) break;
    }
    if (!path || !path.length) path = [{ x: start.x, y: start.y }, { x: goal.x, y: goal.y }];

    if (pathCache.size >= MAX_CACHE) pathCache.clear();
    pathCache.set(key, path.map(p => ({ x: p.x, y: p.y })));
    return path;
  }

  /* Find a point beside the site that is clear of its footprint (and other
     blocks) and preferably on water. The angle closest to the approaching
     boat wins, so the hull does not have to loop around a building. */
  function findApproach(site, from) {
    if (!site) return null;
    const fp = SV.siteFootprint(site);
    const base = Math.max(fp.w, fp.d) / 2 + 20;
    const px = from ? from.x : SV.BASE.x;
    const py = from ? from.y : SV.BASE.y;
    const preferred = Math.atan2(py - site.y, px - site.x);

    let best = null;
    let bestScore = Infinity;
    for (let ri = 0; ri < 18; ri++) {
      const r = base + ri * 13;
      for (let i = 0; i < 24; i++) {
        const a = i * (Math.PI * 2 / 24);
        let diff = Math.abs(((a - preferred + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        const x = site.x + Math.cos(a) * r;
        const y = site.y + Math.sin(a) * r;
        if (x < 18 || y < 18 || x > W - 18 || y > H - 18) continue;
        if (blocked(x, y, 8, site.id)) continue;
        const water = waterAt(x, y);
        // Prefer a berth on a canal, then any flood water, then dry ground.
        const canal = SV.canalClearance ? SV.canalClearance(x, y) : 0;
        const score = (water ? 0 : 220) + (water && canal > 0 ? canal * 0.5 : 0) +
          diff * 13 + (r - base) * 0.7;
        if (score < bestScore) {
          bestScore = score;
          best = { x, y, water };
        }
      }
      if (best && best.water) break;
    }
    if (best) return best;

    // Last resort: a point just outside the site on the harbour side.
    const a = Math.atan2(SV.BASE.y - site.y, SV.BASE.x - site.x);
    return { x: site.x + Math.cos(a) * base, y: site.y + Math.sin(a) * base, water: waterAt(site.x, site.y) };
  }

  SV.nav = {
    isWater: waterAt,
    isBlocked: blocked,
    lineClear,
    pathLength,
    findPath,
    findApproach
  };
})(window.SV);
