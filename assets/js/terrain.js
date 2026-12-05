/* SAVIOUR — procedural tactical map (static terrain layer). */
(function (SV) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const M = SV.MAP;
  const W = SV.WORLD.w;
  const H = SV.WORLD.h;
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

  const TINTS = SV.BUILDING_TINTS || [
    { facade: M.building, edge: M.buildingEdge }
  ];
  const ACCENTS = SV.BUILDING_ACCENTS || [M.boatAccent || '#c2543f'];

  function buildTerrain() {
    const gRoads = document.getElementById('g-roads');
    const gBuildings = document.getElementById('g-buildings');
    const gHills = document.getElementById('g-hills');
    const gRiver = document.getElementById('g-river');
    const gFlood = document.getElementById('g-flood');
    const gCanals = document.getElementById('g-canals');
    const gLandmarks = document.getElementById('g-landmarks');
    const gGrid = document.getElementById('g-grid');
    const gGeo = document.getElementById('g-geo');
    const map = document.getElementById('map');

    /* ---------- shared gradients ---------- */
    const defs = el('defs', null, map);
    const grad = (id, stops, vertical) => {
      const g = el('linearGradient', {
        id, x1: '0', y1: '0', x2: vertical ? '0' : '1', y2: vertical ? '1' : '0'
      }, defs);
      stops.forEach(([o, c, a]) => el('stop', { offset: o, 'stop-color': c, 'stop-opacity': a == null ? 1 : a }, g));
    };
    const radial = (id, stops) => {
      const g = el('radialGradient', { id, cx: '50%', cy: '46%', r: '62%' }, defs);
      stops.forEach(([o, c, a]) => el('stop', { offset: o, 'stop-color': c, 'stop-opacity': a == null ? 1 : a }, g));
    };
    grad('ground-grad', [[0, '#f1f3e9'], [.55, '#edf0e6'], [1, '#e4eadd']], true);
    radial('flood-grad', [[0, '#4eaed4', .72], [.55, '#74c5e3', .62], [1, '#a9dced', .42]]);
    radial('hill-grad', [[0, '#e4f0da'], [.7, '#d9e9cd'], [1, '#cedebb']]);
    grad('river-grad', [[0, '#5fb4d7'], [.5, '#79c6e2'], [1, '#4ea8cd']]);

    /* ---------- base ground wash ---------- */
    el('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#ground-grad)' }, gRoads);

    /* ---------- street grid ---------- */
    const roadCasing = M.roadCasing || '#dcded4';
    for (let x = 380; x <= 2020; x += 100) {
      el('line', { x1: x, y1: 60, x2: x, y2: 1460, stroke: roadCasing, 'stroke-width': 9.5 }, gRoads);
      el('line', { x1: x, y1: 60, x2: x, y2: 1460, stroke: M.road, 'stroke-width': 7 }, gRoads);
    }
    for (let y = 120; y <= 1360; y += 100) {
      el('line', { x1: 320, y1: y, x2: 2060, y2: y, stroke: roadCasing, 'stroke-width': 9.5 }, gRoads);
      el('line', { x1: 320, y1: y, x2: 2060, y2: y, stroke: M.road, 'stroke-width': 7 }, gRoads);
    }
    // primary avenue + east-west arterial with a soft casing for depth
    el('line', { x1: 860, y1: 40, x2: 860, y2: 1480, stroke: roadCasing, 'stroke-width': 15 }, gRoads);
    el('line', { x1: 300, y1: 580, x2: 2100, y2: 580, stroke: roadCasing, 'stroke-width': 14 }, gRoads);
    el('line', { x1: 860, y1: 40, x2: 860, y2: 1480, stroke: M.road, 'stroke-width': 12 }, gRoads);
    el('line', { x1: 300, y1: 580, x2: 2100, y2: 580, stroke: M.road, 'stroke-width': 11 }, gRoads);
    el('line', { x1: 860, y1: 40, x2: 860, y2: 1480, stroke: M.roadLane, 'stroke-width': 1.2, 'stroke-dasharray': '10 9', 'stroke-opacity': .8 }, gRoads);
    el('line', { x1: 300, y1: 580, x2: 2100, y2: 580, stroke: M.roadLane, 'stroke-width': 1.2, 'stroke-dasharray': '10 9', 'stroke-opacity': .8 }, gRoads);

    /* street trees give the grid a little life without hiding roads */
    for (let x = 420; x <= 1780; x += 110) {
      [52, 1460].forEach(y => {
        if (y > H - 20) return;
        el('circle', { cx: x, cy: y + (rng() - .5) * 6, r: 2.4 + rng() * 1.6, fill: M.tree, stroke: M.treeDark, 'stroke-width': .5, opacity: .9 }, gRoads);
      });
    }

    /* broken/fallen trees for realism (flood damage) */
    const broken = [
      {x:560,y:760,a:-18},{x:910,y:1040,a:24},{x:1280,y:930,a:-35},{x:1460,y:640,a:12},
      {x:430,y:1010,a:40},{x:1680,y:520,a:-22},{x:760,y:430,a:16},{x:1120,y:1180,a:-8}
    ];
    broken.forEach((b) => {
      const g = el('g', { transform: `translate(${b.x} ${b.y}) rotate(${b.a})`, opacity: .85 }, gRoads);
      el('line', { x1: -18, y1: 0, x2: 18, y2: 0, stroke: '#7a5a3a', 'stroke-width': 3.2, 'stroke-linecap': 'round' }, g);
      el('line', { x1: 8, y1: 0, x2: 16, y2: -6, stroke: '#6a4c30', 'stroke-width': 2, 'stroke-linecap': 'round' }, g);
      el('line', { x1: -4, y1: 0, x2: -12, y2: 5, stroke: '#6a4c30', 'stroke-width': 2, 'stroke-linecap': 'round' }, g);
      el('circle', { cx: 20, cy: 0, r: 2.2, fill: '#8f7a5e' }, g);
      el('ellipse', { cx: -14, cy: -2, rx: 7, ry: 3.2, fill: M.treeWarm || '#9b8f5a', opacity: .55 }, g);
    });

    /* ---------- buildings ----------
       Shared plan (SV.CITY) so the 2D blocks, the 3D towers and the boat
       navigation grid are always identical. Buildings get a tinted palette,
       a soft drop shadow and rooftop plant so the flat map reads as a city. */
    const shadowLayer = el('g', { class: 'bldg-shadows' }, gBuildings);
    const blockLayer = el('g', { class: 'bldg-blocks' }, gBuildings);
    (SV.CITY || []).forEach((b, i) => {
      const x = b.x - b.w / 2, y = b.y - b.h / 2;
      const tint = TINTS[i % TINTS.length];
      const fill = tint.facade || M.building;
      const edge = tint.edge || M.buildingEdge;
      const tall = b.height > 46;

      // offset shadow — cheap depth cue on a flat map
      el('rect', {
        x: x + 3.2, y: y + 3.8, width: b.w, height: b.h, rx: 2.5,
        fill: '#8f938a', opacity: tall ? .2 : .13
      }, shadowLayer);

      el('rect', { x, y, width: b.w, height: b.h, rx: 2, fill, stroke: edge, 'stroke-width': .9 }, blockLayer);

      // roof inset + hatching: reads like a real roof plan
      el('rect', {
        x: x + 4, y: y + 4, width: b.w - 8, height: b.h - 8, rx: 1,
        fill: 'none', stroke: edge, 'stroke-width': .6, 'stroke-opacity': .55
      }, blockLayer);

      if (b.detail) {
        const rw = b.w * .3, rh = b.h * .26;
        el('rect', { x: x + 5, y: y + 5, width: rw, height: rh, rx: 1, fill: 'rgba(255,255,255,.5)', stroke: edge, 'stroke-width': .5 }, blockLayer);
      }
      if (tall) {
        // rooftop water tank / HVAC cluster
        const rx = x + b.w * .62, ry = y + b.h * .58;
        el('rect', { x: rx, y: ry, width: b.w * .18, height: b.h * .18, rx: 1, fill: tint.roof || '#cfc9ba', stroke: edge, 'stroke-width': .55 }, blockLayer);
        el('circle', { cx: x + b.w * .28, cy: y + b.h * .3, r: Math.min(b.w, b.h) * .08, fill: tint.roof || '#cfc9ba', stroke: edge, 'stroke-width': .5 }, blockLayer);
      }
      if (i % 5 === 0) {
        // colourful street-level awning / signage on the south face
        el('rect', {
          x: x + b.w * .12, y: y + b.h - 3.4, width: b.w * .46, height: 2.6, rx: 1,
          fill: ACCENTS[i % ACCENTS.length], opacity: .82
        }, blockLayer);
      }
      if (b.height > 78) {
        el('rect', { x: x + b.w * .38, y: y + b.h * .36, width: b.w * .24, height: b.h * .24, rx: 1, fill: 'none', stroke: edge, 'stroke-width': .7, 'stroke-dasharray': '2 2' }, blockLayer);
      }
    });

    /* ---------- high ground ---------- */
    const hill = (cx, cy, rx, ry) => {
      el('ellipse', { cx, cy, rx, ry, fill: 'url(#hill-grad)', stroke: M.hillEdge, 'stroke-width': 1 }, gHills);
      el('ellipse', { cx, cy, rx: rx * .7, ry: ry * .7, fill: 'none', stroke: M.hillEdge, 'stroke-width': 1, 'stroke-dasharray': '3 7', opacity: .8 }, gHills);
      el('ellipse', { cx, cy, rx: rx * .42, ry: ry * .42, fill: 'none', stroke: M.hillEdge, 'stroke-width': .8, 'stroke-dasharray': '2 8', opacity: .5 }, gHills);
    };
    hill(330, 250, 238, 178);
    hill(1770, 190, 138, 102);

    for (let i = 0; i < 46; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng());
      const x = 330 + Math.cos(a) * 224 * r;
      const y = 250 + Math.sin(a) * 166 * r;
      if (!inEllipse(x, y, 330, 250, 226, 168)) continue;
      const dark = rng() < .42;
      el('circle', {
        cx: x, cy: y, r: 2 + rng() * 2.8,
        fill: dark ? M.treeDark : M.tree, stroke: M.hillEdge, 'stroke-width': .5, opacity: .9
      }, gHills);
    }
    for (let i = 0; i < 12; i++) {
      const x = 1700 + rng() * 130, y = 130 + rng() * 120;
      if (!inEllipse(x, y, 1770, 190, 128, 92)) continue;
      el('circle', { cx: x, cy: y, r: 1.8 + rng() * 2.2, fill: rng() < .4 ? M.treeDark : M.tree, stroke: M.hillEdge, 'stroke-width': .5, opacity: .8 }, gHills);
    }

    /* ---------- river ---------- */
    const riverPath =
      'M 2000 0 L 2000 1250 L 1690 1250 ' +
      'C 1740 1140, 1770 1020, 1740 900 ' +
      'C 1710 790, 1680 700, 1710 590 ' +
      'C 1740 480, 1790 380, 1760 260 ' +
      'C 1730 150, 1810 60, 1900 0 Z';
    el('path', { d: riverPath, fill: 'url(#river-grad)', stroke: M.riverEdge, 'stroke-width': 1.4 }, gRiver);
    el('path', {
      d: 'M 1770 0 C 1780 140, 1830 180, 1812 300 C 1792 430, 1752 500, 1780 620 C 1800 720, 1818 790, 1792 900 C 1768 1000, 1790 1120, 1752 1250',
      fill: 'none', stroke: M.riverDeep, 'stroke-width': 1.1, opacity: .85
    }, gRiver);
    el('path', {
      d: 'M 1840 0 C 1852 180, 1888 320, 1858 520 C 1834 700, 1872 900, 1840 1250',
      fill: 'none', stroke: '#ffffff', 'stroke-width': 1, opacity: .35, 'stroke-dasharray': '2 10'
    }, gRiver);

    /* FOB-7 rescue harbour — an inlet off the river where the lifesaver
       boats are moored. Same water colour as the flood extent. */
    el('ellipse', { cx: SV.HARBOUR.x, cy: SV.HARBOUR.y, rx: SV.HARBOUR.rx, ry: SV.HARBOUR.ry, fill: 'url(#river-grad)' }, gRiver);
    el('path', {
      d: 'M 1810 900 C 1720 930, 1640 960, 1580 1000 C 1500 1050, 1460 1120, 1520 1180 ' +
         'C 1580 1230, 1700 1210, 1780 1170 C 1840 1130, 1850 1010, 1810 900 Z',
      fill: 'url(#river-grad)', stroke: M.riverEdge, 'stroke-width': 1.1
    }, gRiver);
    el('path', {
      d: 'M 1580 1010 C 1650 1020, 1710 1000, 1790 970 M 1510 1120 C 1590 1138, 1680 1120, 1760 1090',
      fill: 'none', stroke: M.riverDeep, 'stroke-width': 1, opacity: .7
    }, gRiver);

    /* ---------- flood extent ---------- */
    const flood = { cx: SV.WATER.x, cy: SV.WATER.y, rx: SV.WATER.rx, ry: SV.WATER.ry };
    el('ellipse', { cx: flood.cx, cy: flood.cy, rx: flood.rx, ry: flood.ry, fill: 'url(#flood-grad)' }, gFlood);
    el('ellipse', { cx: flood.cx, cy: flood.cy, rx: flood.rx, ry: flood.ry, fill: 'none', stroke: M.floodEdge, 'stroke-width': 1.5, 'stroke-dasharray': '6 5' }, gFlood);
    // depth bands
    el('ellipse', { cx: flood.cx, cy: flood.cy, rx: flood.rx * .7, ry: flood.ry * .72, fill: 'none', stroke: M.floodEdge, 'stroke-width': 1, 'stroke-opacity': .35 }, gFlood);
    el('ellipse', { cx: 820, cy: 880, rx: 250, ry: 118, fill: M.floodDeep, opacity: .52 }, gFlood);
    el('ellipse', { cx: 1220, cy: 700, rx: 220, ry: 96, fill: M.floodDeep, opacity: .44 }, gFlood);
    el('ellipse', { cx: 1000, cy: 760, rx: 120, ry: 62, fill: M.canalDeep, opacity: .32 }, gFlood);

    // soft current lines clipped to the flood extent give the water some texture
    const floodClip = el('clipPath', { id: 'flood-clip' }, defs);
    el('ellipse', { cx: flood.cx, cy: flood.cy, rx: flood.rx, ry: flood.ry }, floodClip);
    const waves = el('g', { 'clip-path': 'url(#flood-clip)', opacity: .72 }, gFlood);
    for (let i = 0; i < 38; i++) {
      const x = 360 + rng() * 1220;
      const y = 420 + rng() * 640;
      const w = 26 + rng() * 64;
      el('path', {
        d: `M ${x.toFixed(1)} ${y.toFixed(1)} q ${(w / 4).toFixed(1)} -4 ${(w / 2).toFixed(1)} 0 t ${(w / 2).toFixed(1)} 0`,
        fill: 'none', stroke: i % 3 === 0 ? '#ffffff' : M.floodEdge, 'stroke-width': .9,
        'stroke-linecap': 'round', opacity: (.2 + rng() * .24).toFixed(2)
      }, waves);
    }

    /* ---------- carved canals ----------
       Wide, building-free water lanes. These are the routes the boats take,
       so they read clearly on the map and never cut through a block. */
    (SV.CANALS || []).forEach(c => {
      const line = { x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2 };
      el('line', { ...line, stroke: M.canalEdge, 'stroke-width': c.w + 6, 'stroke-linecap': 'round' }, gCanals);
      el('line', { ...line, stroke: M.canal, 'stroke-width': c.w, 'stroke-linecap': 'round' }, gCanals);
      el('line', { ...line, stroke: M.floodDeep, 'stroke-width': c.w * .46, 'stroke-linecap': 'round', opacity: .55 }, gCanals);
      el('line', { ...line, stroke: '#ffffff', 'stroke-width': 1, 'stroke-linecap': 'round', opacity: .22, 'stroke-dasharray': '2 14' }, gCanals);
    });
    (SV.CANAL_JUNCTIONS || []).forEach(j => {
      el('circle', { cx: j.x, cy: j.y, r: j.r + 3, fill: M.canalEdge }, gCanals);
      el('circle', { cx: j.x, cy: j.y, r: j.r, fill: M.canal }, gCanals);
      el('circle', { cx: j.x, cy: j.y, r: j.r * .5, fill: M.floodDeep, opacity: .5 }, gCanals);
    });

    const harbourWaves = el('g', { opacity: .55 }, gRiver);
    for (let i = 0; i < 6; i++) {
      el('path', {
        d: `M ${1490 + i * 6} ${1090 + i * 12} q 54 ${7 + i * 2} 108 0`,
        fill: 'none', stroke: i % 2 ? '#ffffff' : M.floodEdge, 'stroke-width': .9, 'stroke-linecap': 'round', opacity: .32
      }, harbourWaves);
    }

    /* ---------- landmark structures ---------- */
    const roof = M.landmark, edge = M.landmarkEdge;
    const shadow = (x, y, w, h) =>
      el('rect', { x: x + 4, y: y + 5, width: w, height: h, rx: 3, fill: '#93968c', opacity: .34 }, gLandmarks);

    SV.SURVIVORS.forEach(s => {
      const g = el('g', { class: 'lm' }, gLandmarks);
      if (s.kind === 'rect' || s.kind === 'temple') {
        const x = s.x - s.w / 2, y = s.y - s.h / 2;
        shadow(x, y, s.w, s.h);
        el('rect', { x, y, width: s.w, height: s.h, rx: 3, fill: roof, stroke: edge, 'stroke-width': 1.1 }, g);
        el('rect', { x: x + 6, y: y + 6, width: s.w - 12, height: s.h - 12, rx: 2, fill: 'none', stroke: edge, 'stroke-width': .8, 'stroke-dasharray': '3 4' }, g);
        el('rect', { x: s.x - 9, y: s.y - 7, width: 18, height: 14, rx: 1, fill: '#c4bdae', opacity: .95 }, g);
        if (s.kind === 'temple') {
          [0, 1, 2].forEach(i => el('line', { x1: s.x - 44 - i * 3, y1: s.y + s.h / 2 + 5 + i * 4, x2: s.x + 44 + i * 3, y2: s.y + s.h / 2 + 5 + i * 4, stroke: edge, 'stroke-width': 1, opacity: .8 }, g));
          el('rect', { x: s.x - 10, y: s.y - 34, width: 20, height: 18, rx: 2, fill: roof, stroke: edge, 'stroke-width': .9 }, g);
          el('path', { d: `M ${s.x - 15} ${s.y - 34} L ${s.x} ${s.y - 48} L ${s.x + 15} ${s.y - 34} Z`, fill: '#c9a46a', stroke: edge, 'stroke-width': .9 }, g);
        }
        if (s.id === 's8') {
          el('rect', { x: s.x - 12, y: s.y + 8, width: 24, height: 8, rx: 1, fill: '#e5b9b9', opacity: .9 }, g);
          el('path', { d: `M ${s.x - 4} ${s.y + 10} L ${s.x - 4} ${s.y + 14} M ${s.x + 4} ${s.y + 10} L ${s.x + 4} ${s.y + 14}`, stroke: '#dc2626', 'stroke-width': 1.5, opacity: .8 }, g);
        }
      } else if (s.kind === 'tank') {
        el('ellipse', { cx: s.x, cy: s.y + 14, rx: 27, ry: 9, fill: '#9ba096', opacity: .45 }, g);
        el('circle', { cx: s.x, cy: s.y, r: 22, fill: roof, stroke: edge, 'stroke-width': 1.2 }, g);
        el('circle', { cx: s.x, cy: s.y, r: 11, fill: '#efeee8', stroke: edge, 'stroke-width': .8 }, g);
        el('circle', { cx: s.x, cy: s.y, r: 30, fill: 'none', stroke: edge, 'stroke-width': .8, 'stroke-dasharray': '3 5' }, g);
        [-16, 16].forEach(dx => el('line', { x1: s.x + dx, y1: s.y + 15, x2: s.x + dx * 1.15, y2: s.y + 28, stroke: edge, 'stroke-width': 1.3 }, g));
      } else if (s.kind === 'ramp') {
        const rg = el('g', { transform: `rotate(-9 ${s.x} ${s.y})` }, g);
        el('rect', { x: s.x - 102, y: s.y - 17, width: 204, height: 34, rx: 3, fill: roof, stroke: edge, 'stroke-width': 1 }, rg);
        el('line', { x1: s.x - 96, y1: s.y, x2: s.x + 96, y2: s.y, stroke: M.roadLane, 'stroke-width': 1.2, 'stroke-dasharray': '11 11' }, rg);
        [-56, 0, 56].forEach(dx => el('line', { x1: s.x + dx, y1: s.y + 17, x2: s.x + dx, y2: s.y + 38, stroke: '#b7b3a7', 'stroke-width': 2 }, rg));
      } else if (s.kind === 'tents') {
        const tent = (x, y) => {
          el('path', { d: `M ${x - 16} ${y + 10} L ${x} ${y - 12} L ${x + 16} ${y + 10} Z`, fill: '#cfe3c8', stroke: M.hillEdge, 'stroke-width': 1 }, g);
          el('line', { x1: x - 21, y1: y + 10, x2: x - 16, y2: y + 10, stroke: M.hillEdge, 'stroke-width': .8 }, g);
          el('line', { x1: x + 16, y1: y + 10, x2: x + 21, y2: y + 10, stroke: M.hillEdge, 'stroke-width': .8 }, g);
        };
        tent(s.x - 33, s.y + 4); tent(s.x + 2, s.y - 17); tent(s.x + 34, s.y + 6);
      } else if (s.kind === 'canopy') {
        shadow(s.x - 40, s.y - 24, 80, 48);
        el('rect', { x: s.x - 40, y: s.y - 24, width: 80, height: 48, rx: 2, fill: roof, stroke: edge, 'stroke-width': 1.1 }, g);
        el('rect', { x: s.x - 32, y: s.y - 16, width: 64, height: 32, rx: 1, fill: 'none', stroke: edge, 'stroke-width': .8, 'stroke-dasharray': '4 4' }, g);
        [[-32, -16], [32, -16], [-32, 16], [32, 16]].forEach(([dx, dy]) => el('circle', { cx: s.x + dx, cy: s.y + dy, r: 3, fill: '#c4bdae', stroke: edge, 'stroke-width': .8 }, g));
      } else if (s.kind === 'bridge') {
        shadow(s.x - 78, s.y - 8, 156, 22);
        el('rect', { x: s.x - 80, y: s.y - 10, width: 160, height: 20, rx: 2, fill: roof, stroke: edge, 'stroke-width': 1 }, g);
        el('line', { x1: s.x - 74, y1: s.y, x2: s.x + 74, y2: s.y, stroke: M.roadLane, 'stroke-width': 1, 'stroke-dasharray': '8 8' }, g);
        [-54, 54].forEach(dx => {
          el('rect', { x: s.x + dx - 5, y: s.y + 10, width: 10, height: 24, fill: roof, stroke: edge, 'stroke-width': .8 }, g);
        });
      } else if (s.kind === 'shed') {
        const x = s.x - s.w / 2, y = s.y - s.h / 2;
        shadow(x, y, s.w, s.h);
        el('rect', { x, y, width: s.w, height: s.h, rx: 2, fill: roof, stroke: edge, 'stroke-width': 1 }, g);
        el('path', { d: `M ${x - 4} ${y} L ${s.x} ${y - 21} L ${x + s.w + 4} ${y} Z`, fill: '#c46a4f', stroke: edge, 'stroke-width': 1 }, g);
      }
    });

    /* ---------- forward base ---------- */
    el('circle', { cx: SV.BASE.x, cy: SV.BASE.y, r: 74, fill: 'none', stroke: M.base, 'stroke-opacity': .38, 'stroke-width': 1, 'stroke-dasharray': '4 7' }, gLandmarks);
    el('circle', { cx: SV.BASE.x, cy: SV.BASE.y, r: 42, fill: M.base, 'fill-opacity': .07, stroke: M.base, 'stroke-opacity': .4, 'stroke-width': 1 }, gLandmarks);
    SV.FLEET.forEach(d => {
      el('circle', { cx: d.pad.x, cy: d.pad.y, r: 9, fill: '#ffffff', stroke: d.color, 'stroke-opacity': .85, 'stroke-width': 1 }, gLandmarks);
      el('line', { x1: d.pad.x - 3, y1: d.pad.y, x2: d.pad.x + 3, y2: d.pad.y, stroke: d.color, 'stroke-width': 1.2 }, gLandmarks);
      el('line', { x1: d.pad.x, y1: d.pad.y - 3, x2: d.pad.x, y2: d.pad.y + 3, stroke: d.color, 'stroke-width': 1.2 }, gLandmarks);
    });
    SV.CREWS.forEach(c => {
      const dock = el('g', { transform: `translate(${c.pad.x} ${c.pad.y + 12})` }, gLandmarks);
      el('rect', { x: -13, y: -2.6, width: 26, height: 5.2, rx: 1.2, fill: '#cdbfa6', stroke: '#9c8763', 'stroke-width': .8 }, dock);
      el('circle', { cx: -10, cy: 0, r: 1.2, fill: '#76644a' }, dock);
      el('circle', { cx: 10, cy: 0, r: 1.2, fill: '#76644a' }, dock);
    });
    el('text', { x: 1560, y: 1218, 'text-anchor': 'middle', class: 'geo-label base-label', text: 'FOB-7 · FORWARD BASE' }, gLandmarks);

    /* ---------- sector grid ---------- */
    SV.FLEET.forEach(d => {
      const s = d.sector;
      el('rect', { x: s.x, y: s.y, width: s.w, height: s.h, fill: d.color, 'fill-opacity': .035, stroke: 'none' }, gGrid);
      el('rect', { x: s.x, y: s.y, width: s.w, height: s.h, fill: 'none', stroke: M.grid, 'stroke-opacity': .5, 'stroke-width': 1, 'stroke-dasharray': '5 7' }, gGrid);
      [[s.x, s.y, 1, 1], [s.x + s.w, s.y, -1, 1], [s.x, s.y + s.h, 1, -1], [s.x + s.w, s.y + s.h, -1, -1]].forEach(([x, y, sx, sy]) => {
        el('path', { d: `M ${x} ${y + sy * 12} L ${x} ${y} L ${x + sx * 12} ${y}`, fill: 'none', stroke: d.color, 'stroke-opacity': .55, 'stroke-width': 1.3 }, gGrid);
      });
      el('text', { x: s.x + 10, y: s.y + 20, class: 'sector-label', text: `SECTOR ${s.id}` }, gGrid);
    });

    /* ---------- geographic labels ---------- */
    const geo = (x, y, str, cls, extra) => el('text', { x, y, class: `geo-label ${cls || ''}`, text: str, 'text-anchor': 'middle', ...extra }, gGeo);
    geo(330, 222, 'HIGH GROUND · SAFE ZONE', 'green');
    geo(330, 240, 'ELEV 22 M · 12 CIVILIANS', 'green faint');
    geo(1000, 806, 'FLOOD EXTENT', 'faint');
    geo(990, 120, 'JALPUR', 'faint');
    geo(960, 1180, 'SECTOR 7 · OPERATIONS AREA', 'tiny');
    el('text', { x: 1830, y: 700, class: 'geo-label river-label', text: 'RIVER KOSI', transform: 'rotate(90 1830 700)' }, gGeo);
  }

  SV.buildTerrain = buildTerrain;
})(window.SV);
