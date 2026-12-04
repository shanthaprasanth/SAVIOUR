/* SAVIOUR — procedural tactical map (static terrain layer). */
(function (SV) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const M = SV.MAP;
  const el = (tag, attrs, parent) => {
    const node = document.createElementNS(NS, tag);
    if (attrs) {
      for (const k in attrs) {
        if (k === 'text') node.textContent = attrs[k];
        else node.setAttribute(k, attrs[k]);
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  };

  const mulberry32 = (seed) => () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = mulberry32(0x5A71C0DE);

  const inEllipse = (x, y, cx, cy, rx, ry) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

  const FLOOD_PATH =
    'M 356 452 ' +
    'C 392 370, 500 326, 618 356 ' +
    'C 700 314, 816 300, 902 344 ' +
    'C 986 312, 1092 338, 1156 398 ' +
    'C 1206 448, 1258 500, 1292 552 ' +
    'C 1322 600, 1300 656, 1252 696 ' +
    'C 1264 744, 1218 786, 1150 800 ' +
    'C 1080 820, 980 848, 900 836 ' +
    'C 816 862, 690 866, 616 826 ' +
    'C 540 848, 448 808, 412 750 ' +
    'C 352 702, 328 620, 356 552 ' +
    'C 330 518, 332 484, 356 452 Z';

  function buildTerrain() {
    const gRoads = document.getElementById('g-roads');
    const gBuildings = document.getElementById('g-buildings');
    const gHills = document.getElementById('g-hills');
    const gRiver = document.getElementById('g-river');
    const gFlood = document.getElementById('g-flood');
    const gLandmarks = document.getElementById('g-landmarks');
    const gGrid = document.getElementById('g-grid');
    const gGeo = document.getElementById('g-geo');

    /* ---------- street grid ---------- */
    for (let x = 340; x <= 1240; x += 100) {
      el('line', { x1: x, y1: 36, x2: x, y2: 968, stroke: M.road, 'stroke-width': 7 }, gRoads);
    }
    for (let y = 80; y <= 940; y += 100) {
      el('line', { x1: 320, y1: y, x2: 1262, y2: y, stroke: M.road, 'stroke-width': 7 }, gRoads);
    }
    // primary avenue + east-west arterial
    el('line', { x1: 740, y1: 20, x2: 740, y2: 980, stroke: M.road, 'stroke-width': 12 }, gRoads);
    el('line', { x1: 300, y1: 460, x2: 1270, y2: 460, stroke: M.road, 'stroke-width': 11 }, gRoads);
    el('line', { x1: 740, y1: 20, x2: 740, y2: 980, stroke: M.roadLane, 'stroke-width': 1, 'stroke-dasharray': '9 8' }, gRoads);
    el('line', { x1: 300, y1: 460, x2: 1270, y2: 460, stroke: M.roadLane, 'stroke-width': 1, 'stroke-dasharray': '9 8' }, gRoads);

    /* ---------- buildings ---------- */
    const nearLandmark = (x, y) => SV.SURVIVORS.some(s => Math.hypot(x - s.x, y - s.y) < 74);
    const blocked = (x, y) =>
      x > 1248 ||
      inEllipse(x, y, 300, 240, 232, 178) ||
      inEllipse(x, y, 1195, 878, 182, 120) ||
      nearLandmark(x, y);

    for (let gx = 340; gx < 1240; gx += 100) {
      for (let gy = 80; gy < 940; gy += 100) {
        const cx = gx + 50, cy = gy + 50;
        if (blocked(cx, cy) || rng() < 0.18) continue;
        const w = 44 + rng() * 22;
        const h = 38 + rng() * 22;
        el('rect', { x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: 2, fill: M.building, stroke: M.buildingEdge, 'stroke-width': .8 }, gBuildings);
        if (rng() < .5) {
          el('rect', { x: cx - w / 2 + 6, y: cy - h / 2 + 6, width: w * .3, height: h * .26, rx: 1, fill: '#f4f3ee', opacity: .9 }, gBuildings);
        }
      }
    }
    for (let i = 0; i < 12; i++) {
      const x = 430 + rng() * 700, y = 760 + rng() * 150;
      if (blocked(x, y) || nearLandmark(x, y)) continue;
      el('rect', { x: x - 26, y: y - 18, width: 52, height: 36, rx: 2, fill: M.building, stroke: M.buildingEdge, 'stroke-width': .7 }, gBuildings);
    }

    /* ---------- high ground ---------- */
    const hill = (cx, cy, rx, ry) => {
      el('ellipse', { cx, cy, rx, ry, fill: M.hill, stroke: M.hillEdge, 'stroke-width': 1 }, gHills);
      el('ellipse', { cx, cy, rx: rx * .7, ry: ry * .7, fill: 'none', stroke: M.hillEdge, 'stroke-width': 1, 'stroke-dasharray': '3 7', opacity: .8 }, gHills);
    };
    hill(300, 240, 208, 152);
    hill(1195, 878, 168, 108);

    for (let i = 0; i < 26; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng());
      const x = 300 + Math.cos(a) * 196 * r;
      const y = 240 + Math.sin(a) * 140 * r;
      if (!inEllipse(x, y, 300, 240, 198, 144)) continue;
      el('circle', { cx: x, cy: y, r: 2 + rng() * 2.6, fill: '#d5e6d1', stroke: M.hillEdge, 'stroke-width': .5, opacity: .8 }, gHills);
    }
    for (let i = 0; i < 8; i++) {
      const x = 1100 + rng() * 170, y = 820 + rng() * 100;
      if (!inEllipse(x, y, 1195, 878, 150, 92)) continue;
      el('circle', { cx: x, cy: y, r: 1.8 + rng() * 2, fill: '#d5e6d1', stroke: M.hillEdge, 'stroke-width': .5, opacity: .7 }, gHills);
    }

    /* ---------- river ---------- */
    const riverPath =
      'M 1600 0 L 1600 1000 L 1330 1000 ' +
      'C 1374 900, 1404 812, 1384 730 ' +
      'C 1362 646, 1330 600, 1350 516 ' +
      'C 1368 438, 1408 366, 1390 282 ' +
      'C 1372 198, 1428 90, 1520 0 Z';
    el('path', { d: riverPath, fill: M.river, stroke: M.riverEdge, 'stroke-width': 1.2 }, gRiver);
    el('path', {
      d: 'M 1348 0 C 1360 120, 1428 150, 1412 262 C 1396 366, 1352 420, 1370 522 C 1386 610, 1404 668, 1380 760 C 1358 846, 1370 928, 1342 1000',
      fill: 'none', stroke: M.riverEdge, 'stroke-width': 1, opacity: .8
    }, gRiver);

    /* ---------- flood extent ---------- */
    el('path', { d: FLOOD_PATH, fill: M.flood }, gFlood);
    el('path', { d: FLOOD_PATH, fill: 'none', stroke: M.floodEdge, 'stroke-width': 1.2, 'stroke-dasharray': '6 5' }, gFlood);
    el('ellipse', { cx: 690, cy: 650, rx: 190, ry: 90, fill: M.floodDeep, opacity: .55 }, gFlood);
    el('ellipse', { cx: 1010, cy: 740, rx: 160, ry: 70, fill: M.floodDeep, opacity: .45 }, gFlood);

    /* ---------- landmark structures ---------- */
    const roof = M.landmark, edge = M.landmarkEdge;
    const shadow = (x, y, w, h) =>
      el('rect', { x: x + 4, y: y + 5, width: w, height: h, rx: 3, fill: '#c9c7bf', opacity: .5 }, gLandmarks);

    SV.SURVIVORS.forEach(s => {
      const g = el('g', { class: 'lm' }, gLandmarks);
      if (s.kind === 'rect' || s.kind === 'temple') {
        const x = s.x - s.w / 2, y = s.y - s.h / 2;
        shadow(x, y, s.w, s.h);
        el('rect', { x, y, width: s.w, height: s.h, rx: 3, fill: roof, stroke: edge, 'stroke-width': 1.1 }, g);
        el('rect', { x: x + 6, y: y + 6, width: s.w - 12, height: s.h - 12, rx: 2, fill: 'none', stroke: edge, 'stroke-width': .8, 'stroke-dasharray': '3 4' }, g);
        el('rect', { x: s.x - 9, y: s.y - 7, width: 18, height: 14, rx: 1, fill: '#c8c6be', opacity: .9 }, g);
        if (s.kind === 'temple') {
          [0, 1, 2].forEach(i => el('line', { x1: s.x - 44 - i * 3, y1: s.y + s.h / 2 + 5 + i * 4, x2: s.x + 44 + i * 3, y2: s.y + s.h / 2 + 5 + i * 4, stroke: edge, 'stroke-width': 1, opacity: .8 }, g));
          el('rect', { x: s.x - 10, y: s.y - 34, width: 20, height: 18, rx: 2, fill: roof, stroke: edge, 'stroke-width': .9 }, g);
          el('path', { d: `M ${s.x - 15} ${s.y - 34} L ${s.x} ${s.y - 48} L ${s.x + 15} ${s.y - 34} Z`, fill: roof, stroke: edge, 'stroke-width': .9 }, g);
        }
        if (s.id === 's8') {
          el('rect', { x: s.x - 12, y: s.y + 8, width: 24, height: 8, rx: 1, fill: '#e5b9b9', opacity: .9 }, g);
          el('path', { d: `M ${s.x - 4} ${s.y + 10} L ${s.x - 4} ${s.y + 14} M ${s.x + 4} ${s.y + 10} L ${s.x + 4} ${s.y + 14}`, stroke: '#dc2626', 'stroke-width': 1.5, opacity: .8 }, g);
        }
      } else if (s.kind === 'tank') {
        el('ellipse', { cx: s.x, cy: s.y + 14, rx: 27, ry: 9, fill: '#c9c7bf', opacity: .6 }, g);
        el('circle', { cx: s.x, cy: s.y, r: 22, fill: roof, stroke: edge, 'stroke-width': 1.2 }, g);
        el('circle', { cx: s.x, cy: s.y, r: 11, fill: '#efeee8', stroke: edge, 'stroke-width': .8 }, g);
        el('circle', { cx: s.x, cy: s.y, r: 30, fill: 'none', stroke: edge, 'stroke-width': .8, 'stroke-dasharray': '3 5' }, g);
        [-16, 16].forEach(dx => el('line', { x1: s.x + dx, y1: s.y + 15, x2: s.x + dx * 1.15, y2: s.y + 28, stroke: edge, 'stroke-width': 1.3 }, g));
      } else if (s.kind === 'ramp') {
        const rg = el('g', { transform: `rotate(-9 ${s.x} ${s.y})` }, g);
        el('rect', { x: s.x - 102, y: s.y - 17, width: 204, height: 34, rx: 3, fill: roof, stroke: edge, 'stroke-width': 1 }, rg);
        el('line', { x1: s.x - 96, y1: s.y, x2: s.x + 96, y2: s.y, stroke: '#b4b2aa', 'stroke-width': 1, 'stroke-dasharray': '11 11' }, rg);
        [-56, 0, 56].forEach(dx => el('line', { x1: s.x + dx, y1: s.y + 17, x2: s.x + dx, y2: s.y + 38, stroke: '#c2c0b8', 'stroke-width': 2 }, rg));
      } else if (s.kind === 'tents') {
        const tent = (x, y) => {
          el('path', { d: `M ${x - 16} ${y + 10} L ${x} ${y - 12} L ${x + 16} ${y + 10} Z`, fill: '#d9e8d5', stroke: M.hillEdge, 'stroke-width': 1 }, g);
          el('line', { x1: x - 21, y1: y + 10, x2: x - 16, y2: y + 10, stroke: M.hillEdge, 'stroke-width': .8 }, g);
          el('line', { x1: x + 16, y1: y + 10, x2: x + 21, y2: y + 10, stroke: M.hillEdge, 'stroke-width': .8 }, g);
        };
        tent(s.x - 33, s.y + 4); tent(s.x + 2, s.y - 17); tent(s.x + 34, s.y + 6);
      } else if (s.kind === 'canopy') {
        shadow(s.x - 40, s.y - 24, 80, 48);
        el('rect', { x: s.x - 40, y: s.y - 24, width: 80, height: 48, rx: 2, fill: roof, stroke: edge, 'stroke-width': 1.1 }, g);
        el('rect', { x: s.x - 32, y: s.y - 16, width: 64, height: 32, rx: 1, fill: 'none', stroke: edge, 'stroke-width': .8, 'stroke-dasharray': '4 4' }, g);
        [[-32, -16], [32, -16], [-32, 16], [32, 16]].forEach(([dx, dy]) => el('circle', { cx: s.x + dx, cy: s.y + dy, r: 3, fill: '#c8c6be', stroke: edge, 'stroke-width': .8 }, g));
      } else if (s.kind === 'bridge') {
        shadow(s.x - 78, s.y - 8, 156, 22);
        el('rect', { x: s.x - 80, y: s.y - 10, width: 160, height: 20, rx: 2, fill: roof, stroke: edge, 'stroke-width': 1 }, g);
        el('line', { x1: s.x - 74, y1: s.y, x2: s.x + 74, y2: s.y, stroke: '#b4b2aa', 'stroke-width': 1, 'stroke-dasharray': '8 8' }, g);
        [-54, 54].forEach(dx => {
          el('rect', { x: s.x + dx - 5, y: s.y + 10, width: 10, height: 24, fill: roof, stroke: edge, 'stroke-width': .8 }, g);
        });
      } else if (s.kind === 'shed') {
        const x = s.x - s.w / 2, y = s.y - s.h / 2;
        shadow(x, y, s.w, s.h);
        el('rect', { x, y, width: s.w, height: s.h, rx: 2, fill: roof, stroke: edge, 'stroke-width': 1 }, g);
        el('path', { d: `M ${x - 4} ${y} L ${s.x} ${y - 21} L ${x + s.w + 4} ${y} Z`, fill: roof, stroke: edge, 'stroke-width': 1 }, g);
      }
    });

    /* ---------- forward base ---------- */
    el('circle', { cx: SV.BASE.x, cy: SV.BASE.y, r: 62, fill: 'none', stroke: M.base, 'stroke-opacity': .35, 'stroke-width': 1, 'stroke-dasharray': '4 7' }, gLandmarks);
    el('circle', { cx: SV.BASE.x, cy: SV.BASE.y, r: 36, fill: M.base, 'fill-opacity': .05, stroke: M.base, 'stroke-opacity': .35, 'stroke-width': 1 }, gLandmarks);
    SV.FLEET.forEach(d => {
      el('circle', { cx: d.pad.x, cy: d.pad.y, r: 9, fill: '#ffffff', stroke: d.color, 'stroke-opacity': .8, 'stroke-width': 1 }, gLandmarks);
      el('line', { x1: d.pad.x - 3, y1: d.pad.y, x2: d.pad.x + 3, y2: d.pad.y, stroke: d.color, 'stroke-width': 1.2 }, gLandmarks);
      el('line', { x1: d.pad.x, y1: d.pad.y - 3, x2: d.pad.x, y2: d.pad.y + 3, stroke: d.color, 'stroke-width': 1.2 }, gLandmarks);
    });
    SV.CREWS.forEach(c => {
      el('circle', { cx: c.pad.x, cy: c.pad.y, r: 7, fill: '#ffffff', stroke: '#17181b', 'stroke-opacity': .5, 'stroke-width': 1 }, gLandmarks);
    });
    el('text', { x: 1192, y: 958, 'text-anchor': 'middle', class: 'geo-label base-label', text: 'FOB-7 · FORWARD BASE' }, gLandmarks);

    /* ---------- sector grid ---------- */
    SV.FLEET.forEach(d => {
      const s = d.sector;
      el('rect', { x: s.x, y: s.y, width: s.w, height: s.h, fill: 'none', stroke: M.grid, 'stroke-opacity': .5, 'stroke-width': 1, 'stroke-dasharray': '5 7' }, gGrid);
      [[s.x, s.y, 1, 1], [s.x + s.w, s.y, -1, 1], [s.x, s.y + s.h, 1, -1], [s.x + s.w, s.y + s.h, -1, -1]].forEach(([x, y, sx, sy]) => {
        el('path', { d: `M ${x} ${y + sy * 12} L ${x} ${y} L ${x + sx * 12} ${y}`, fill: 'none', stroke: d.color, 'stroke-opacity': .5, 'stroke-width': 1.3 }, gGrid);
      });
      el('text', { x: s.x + 10, y: s.y + 20, class: 'sector-label', text: `SECTOR ${s.id}` }, gGrid);
    });

    /* ---------- geographic labels ---------- */
    const geo = (x, y, str, cls, extra) => el('text', { x, y, class: `geo-label ${cls || ''}`, text: str, 'text-anchor': 'middle', ...extra }, gGeo);
    geo(300, 214, 'HIGH GROUND · SAFE ZONE', 'green');
    geo(300, 231, 'ELEV 22 M · 12 CIVILIANS', 'green faint');
    geo(790, 648, 'FLOOD EXTENT', 'faint');
    geo(828, 132, 'JALPUR', 'faint');
    geo(762, 930, 'SECTOR 7 · OPERATIONS AREA', 'tiny');
    el('text', { x: 1450, y: 560, class: 'geo-label river-label', text: 'RIVER KOSI', transform: 'rotate(90 1450 560)' }, gGeo);
  }

  SV.buildTerrain = buildTerrain;
})(window.SV);
