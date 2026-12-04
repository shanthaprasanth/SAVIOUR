/* SAVIOUR — mission console UI */
(function (SV) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const $ = (sel, root = document) => root.querySelector(sel);
  const world = SV.world;
  const st = world.st;

  const ui = {
    running: true,
    speed: 1,
    lastTs: 0,
    hudAcc: 0,
    lastQueueRev: -1,
    lastDetailRev: -1,
    completeShown: false,
    scanFile: null,
    scanData: null,
    toastTimer: 0,
    sensorDrone: null,
    sensorMode: 'thermal',
    lastSensorKey: '',
    lastAnimalKey: '',
    captureTarget: null
  };
  let sceneSeq = 0;
  const refs = {};

  const esc = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const svgEl = (tag, attrs, parent) => {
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

  function fmtTime(t) {
    const total = Math.max(0, Math.floor(t || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `T+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function fmtEta(s) {
    if (!s || s.rescued) return 'Done';
    if (s.triage === 'green') return 'Safe';
    const eta = SV.sim.getEta(s);
    return eta === null ? '—' : `${Math.max(0, Math.ceil(eta))}s`;
  }

  function fmtCountdown(seconds) {
    const total = Math.max(0, Math.ceil(seconds || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  function timerClass(seconds, overdue) {
    if (overdue) return 'overdue';
    if (seconds == null) return '';
    if (seconds <= 10) return 'danger';
    if (seconds <= 25) return 'warn';
    return '';
  }

  function shortLabel(str) {
    return String(str || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 14) || 'REPORT';
  }

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------- boot ---------------- */

  function init() {
    [
      'clock', 'pause-btn', 'pause-icon', 'speed-btn', 'reset-btn',
      'fleet-list', 'crew-list', 'fleet-count', 'team-count',
      'stat-detected', 'stat-critical', 'stat-rescued', 'stat-ontime',
      'auto-toggle', 'auto-sub', 'map', 'cursor-coords', 'map-stage', 'next-window',
      'sensor-view', 'sensor-info', 'sensor-mode-label', 'sensor-modes', 'capture-open',
      'queue-list', 'queue-count', 'log-list', 'detail', 'mission-banner',
      'complete-copy', 'complete-pax', 'complete-on-time', 'complete-animals', 'complete-time',
      'animal-list', 'animal-count',
      'report-drawer', 'report-form', 'report-name', 'report-location',
      'report-type', 'report-priority', 'report-people', 'report-notes',
      'scrim', 'scan-modal', 'scan-file', 'scan-preview', 'drop-empty',
      'scan-analyze', 'scan-add', 'scan-result',
      'capture-modal', 'capture-title', 'capture-rgb', 'capture-thermal', 'capture-meta',
      'toast'
    ].forEach(id => {
      refs[id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = document.getElementById(id);
    });

    refs.gSurvivors = $('#g-survivors');
    refs.gDrones = $('#g-drones');
    refs.gCrews = $('#g-crews');
    refs.gLinks = $('#g-links');
    refs.gPaths = $('#g-paths');
    refs.gHazards = $('#g-hazards');
    refs.gAnimals = $('#g-animals');
    refs.gFx = $('#g-fx');
    refs.fleet = [];
    refs.crews = [];

    SV.buildTerrain();
    bind();
    resetAll();
    requestAnimationFrame(loop);
  }

  function resetAll() {
    SV.sim.reset();
    ui.running = true;
    ui.speed = 1;
    ui.hudAcc = 0;
    ui.lastTs = 0;
    ui.completeShown = false;
    ui.sensorDrone = world.drones[0] ? world.drones[0].id : null;
    ui.sensorMode = 'thermal';
    ui.lastSensorKey = '';
    ui.captureTarget = null;

    refs.missionBanner.classList.remove('show');
    refs.detail.classList.remove('show');
    refs.detail.innerHTML = '';
    ['g-paths', 'g-links', 'g-hazards', 'g-animals', 'g-crews', 'g-drones', 'g-survivors', 'g-fx'].forEach(id => {
      const g = document.getElementById(id);
      if (g) g.innerHTML = '';
    });
    document.querySelectorAll('.layers .chip').forEach(btn => btn.classList.add('on'));
    document.querySelectorAll('#sensor-modes .chip').forEach(btn => {
      btn.classList.toggle('on', btn.dataset.mode === ui.sensorMode);
    });
    ['g-flood', 'g-paths', 'g-grid', 'g-hazards'].forEach(id => {
      const g = document.getElementById(id);
      if (g) g.style.display = '';
    });

    setPaused(false);
    setSpeed(1);
    syncAuto();
    closeReport();
    closeScan();
    closeCapture();

    buildPaths();
    buildSurvivors();
    buildHazards();
    buildAnimals();
    buildDrones();
    buildCrews();
    buildPanels();

    refs.logList.innerHTML = '';
    drainLogs();
    renderQueue();
    renderAnimals(true);
    renderSensor(true);
    updateHud();

    ui.lastQueueRev = st.queueRev;
    ui.lastDetailRev = st.detailRev;
  }

  /* ---------------- controls ---------------- */

  function setPaused(paused) {
    ui.running = !paused;
    refs.pauseBtn.classList.toggle('accent', paused);
    refs.pauseIcon.innerHTML = paused
      ? '<path d="M4 2l10 6-10 6z"/>'
      : '<rect x="3" y="2" width="3.5" height="12" rx="1"/><rect x="9.5" y="2" width="3.5" height="12" rx="1"/>';
    refs.pauseBtn.setAttribute('aria-label', paused ? 'Resume simulation' : 'Pause simulation');
  }

  function setSpeed(speed) {
    ui.speed = speed;
    refs.speedBtn.textContent = speed + '×';
  }

  function syncAuto() {
    refs.autoToggle.classList.toggle('on', st.auto);
    refs.autoToggle.setAttribute('aria-checked', String(st.auto));
    refs.autoSub.textContent = st.auto ? 'Critical contacts assigned first' : 'Manual dispatch only';
  }

  function bind() {
    refs.pauseBtn.addEventListener('click', () => setPaused(ui.running));

    refs.speedBtn.addEventListener('click', () => {
      const speeds = [1, 2, 4];
      setSpeed(speeds[(speeds.indexOf(ui.speed) + 1) % speeds.length]);
    });

    refs.resetBtn.addEventListener('click', resetAll);
    $('#complete-reset').addEventListener('click', resetAll);

    refs.autoToggle.addEventListener('click', () => {
      SV.sim.setAuto(!st.auto);
      syncAuto();
      renderQueue();
      ui.lastQueueRev = st.queueRev;
    });

    document.querySelectorAll('.layers .chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const on = btn.classList.toggle('on');
        const map = { flood: 'g-flood', paths: 'g-paths', grid: 'g-grid', hazards: 'g-hazards' };
        const g = document.getElementById(map[btn.dataset.layer]);
        if (g) g.style.display = on ? '' : 'none';
      });
    });

    refs.fleetList.addEventListener('click', (e) => {
      const row = e.target.closest('.unit[data-drone]');
      if (!row) return;
      ui.sensorDrone = row.dataset.drone;
      renderSensor(true);
    });

    refs.sensorModes.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mode]');
      if (!btn) return;
      ui.sensorMode = btn.dataset.mode;
      refs.sensorModes.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b === btn));
      renderSensor(true);
    });

    refs.captureOpen.addEventListener('click', () => {
      const d = world.drones.find(x => x.id === ui.sensorDrone);
      const s = d && d.lastCapture ? SV.sim.getSurvivor(d.lastCapture.survivorId) : null;
      openCapture(s ? s.id : st.selected, ui.sensorDrone);
    });

    refs.animalList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-animal]');
      if (!btn) return;
      if (SV.sim.rescueAnimal(btn.dataset.animal)) {
        renderAnimals();
        updateHud();
        toast('Welfare team dispatched');
      }
    });

    refs.queueList.addEventListener('click', (e) => {
      const row = e.target.closest('.q-row');
      if (row) selectSurvivor(row.dataset.id);
    });

    refs.detail.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'close') { selectSurvivor(null); return; }
      if (btn.dataset.action === 'capture') { openCapture(st.selected); return; }
      if (btn.dataset.action === 'dispatch') {
        const s = SV.sim.getSurvivor(st.selected);
        if (!s) return;
        if (SV.sim.dispatchTo(s, SV.sim.nearestIdleCrew(s))) {
          renderDetail();
          renderQueue();
          ui.lastQueueRev = st.queueRev;
          ui.lastDetailRev = st.detailRev;
        }
      }
    });

    refs.map.addEventListener('click', (e) => {
      if (!e.target.closest('.survivor')) selectSurvivor(null);
    });

    refs.map.addEventListener('mousemove', (e) => {
      const pt = refs.map.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const m = refs.map.getScreenCTM();
      if (!m) return;
      const loc = pt.matrixTransform(m.inverse());
      const x = clamp(loc.x, 0, 1600);
      const y = clamp(loc.y, 0, 1000);
      const lat = (23.4680 - (y - 120) * 0.00021).toFixed(4);
      const lon = (85.2860 + (x - 120) * 0.00023).toFixed(4);
      refs.cursorCoords.textContent = `${lat} N / ${lon} E`;
    });

    /* panels */
    $('#report-open').addEventListener('click', openReport);
    $('#scan-open').addEventListener('click', openScan);
    refs.scrim.addEventListener('click', closeAllPanels);
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.close === 'report') closeReport();
        if (btn.dataset.close === 'scan') closeScan();
        if (btn.dataset.close === 'capture') closeCapture();
      });
    });

    refs.reportForm.addEventListener('submit', submitReport);
    refs.scanFile.addEventListener('change', () => setScanFile(refs.scanFile.files[0]));
    refs.scanAnalyze.addEventListener('click', analyseScan);
    refs.scanAdd.addEventListener('click', addScanContact);

    const drop = $('#dropzone');
    ['dragover', 'dragenter'].forEach(type => drop.addEventListener(type, (e) => {
      e.preventDefault();
      drop.classList.add('drag');
    }));
    ['dragleave', 'dragend'].forEach(type => drop.addEventListener(type, () => drop.classList.remove('drag')));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('drag');
      setScanFile(e.dataTransfer.files[0]);
    });

    document.addEventListener('keydown', (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      const typing = /INPUT|TEXTAREA|SELECT/.test(tag) || document.activeElement.isContentEditable;
      if (e.key === 'Escape') {
        if (refs.captureModal.classList.contains('show')) closeCapture();
        else if (refs.scanModal.classList.contains('show')) closeScan();
        else if (refs.reportDrawer.classList.contains('show')) closeReport();
        else selectSurvivor(null);
        return;
      }
      if (typing) return;
      if (e.key === ' ') {
        e.preventDefault();
        setPaused(ui.running);
      }
      if (e.key === 'r' || e.key === 'R') resetAll();
    });
  }

  /* ---------------- construction ---------------- */

  function buildPaths() {
    world.drones.forEach(d => {
      const pts = [{ x: d.pad.x, y: d.pad.y }, ...d.route];
      svgEl('polyline', {
        points: pts.map(p => `${p.x},${p.y}`).join(' '),
        class: 'flight-path',
        stroke: d.color
      }, refs.gPaths);
    });
  }

  function makeSurvivor(s) {
    const g = svgEl('g', {
      class: `survivor tri-${s.triage}${s.detected ? ' detected' : ''}${s.rescued ? ' rescued' : ''}${st.selected === s.id ? ' selected' : ''}`,
      transform: `translate(${s.x} ${s.y})`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${s.name}, ${SV.TRIAGE_LABEL[s.triage]}, ${s.pax} people`
    }, refs.gSurvivors);

    svgEl('title', { text: `${s.name} · ${s.pax} people · ${SV.TRIAGE_LABEL[s.triage]}` }, g);
    const inner = svgEl('g', { class: 'surv-inner' }, g);
    svgEl('circle', { class: 'halo', r: 15 }, inner);
    svgEl('circle', { class: 'core', r: 5.5 }, inner);
    svgEl('circle', { class: 'select-ring', r: 20 }, inner);
    const label = svgEl('text', { class: 'surv-name', y: -18, 'text-anchor': 'middle' }, inner);
    svgEl('text', { class: 'check', y: 3, 'text-anchor': 'middle', text: '✓' }, inner);

    s.el = g;
    s.labelEl = label;
    setSurvivorLabel(s);

    g.addEventListener('click', (e) => {
      e.stopPropagation();
      selectSurvivor(s.id);
    });
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        selectSurvivor(s.id);
      }
    });
    return g;
  }

  function setSurvivorLabel(s) {
    if (!s.labelEl) return;
    s.labelEl.textContent = s.rescued
      ? `${s.short} · RECOVERED`
      : s.detected ? `${s.short} · ${s.pax}` : '';
  }

  function buildSurvivors() {
    world.survivors.forEach(s => makeSurvivor(s));
  }

  function makeHazard(h) {
    const g = svgEl('g', {
      class: `hazard hz-${h.type}${h.detected ? ' detected' : ''}`,
      transform: `translate(${h.x} ${h.y})`
    }, refs.gHazards);
    svgEl('title', { text: `${h.name} · ${h.area}` }, g);
    const inner = svgEl('g', { class: 'hz-inner' }, g);
    svgEl('path', { class: 'hz-tri', d: 'M 0 -10 L 9 7 L -9 7 Z' }, inner);
    svgEl('text', { class: 'hz-mark', y: 4, 'text-anchor': 'middle', text: '!' }, inner);
    svgEl('text', { class: 'hz-name', y: -16, 'text-anchor': 'middle', text: h.label.toUpperCase() }, inner);
    h.el = g;
    return g;
  }

  function buildHazards() {
    world.hazards.forEach(h => makeHazard(h));
  }

  function makeAnimal(a) {
    const g = svgEl('g', {
      class: `animal animal-${a.species}`,
      transform: `translate(${a.x} ${a.y})`
    }, refs.gAnimals);
    svgEl('title', { text: `${a.name} · ${a.area}` }, g);
    const inner = svgEl('g', { class: 'animal-inner' }, g);
    svgEl('circle', { class: 'animal-halo', r: 14 }, inner);
    const paw = svgEl('g', { class: 'paw' }, inner);
    svgEl('circle', { cx: -4.6, cy: -4.2, r: 1.9 }, paw);
    svgEl('circle', { cx: 0, cy: -6.2, r: 1.9 }, paw);
    svgEl('circle', { cx: 4.6, cy: -4.2, r: 1.9 }, paw);
    svgEl('ellipse', { cx: 0, cy: 1.4, rx: 4.6, ry: 3.6 }, paw);
    svgEl('text', { class: 'animal-tag', y: -17, 'text-anchor': 'middle', text: a.name.toUpperCase() }, inner);
    const timer = svgEl('text', { class: 'animal-timer', y: 24, 'text-anchor': 'middle', text: '' }, inner);
    a.el = g;
    a.timerEl = timer;
    return g;
  }

  function buildAnimals() {
    world.animals.forEach(a => makeAnimal(a));
  }

  function buildDrones() {
    world.drones.forEach(d => {
      const g = svgEl('g', { class: 'drone', transform: `translate(${d.x} ${d.y})` }, refs.gDrones);
      svgEl('circle', { class: 'sweep', r: SV.DETECT_R, stroke: d.color }, g);
      svgEl('circle', { class: 'sweep-inner', r: SV.DETECT_R - 18, stroke: d.color }, g);
      const craft = svgEl('g', { class: 'craft' }, g);
      svgEl('circle', { class: 'craft-body', r: 11, stroke: d.color }, craft);
      svgEl('circle', { class: 'craft-core', r: 3, fill: d.color }, craft);
      svgEl('text', { class: 'unit-tag', y: 25, 'text-anchor': 'middle', text: d.short, fill: d.color }, g);
      d.el = g;
    });
  }

  function buildCrews() {
    world.crews.forEach(c => {
      const g = svgEl('g', { class: 'crew', transform: `translate(${c.x} ${c.y})` }, refs.gCrews);
      svgEl('circle', { class: 'crew-body', r: 8 }, g);
      svgEl('circle', { class: 'crew-core', r: 2.5 }, g);
      svgEl('text', { class: 'crew-tag', y: -14, 'text-anchor': 'middle', text: c.short }, g);
      const link = svgEl('line', {
        x1: c.x, y1: c.y, x2: c.x, y2: c.y,
        class: 'crew-link', 'stroke-opacity': 0
      }, refs.gLinks);
      c.el = g;
      c.link = link;
      c._lastState = c.state;
    });
  }

  function buildPanels() {
    refs.fleetList.innerHTML = '';
    refs.fleet = [];
    world.drones.forEach(d => {
      const row = document.createElement('div');
      row.className = 'unit unit-drone';
      row.dataset.drone = d.id;
      row.style.setProperty('--u', d.color);
      row.innerHTML = `
        <div class="unit-top">
          <span class="unit-name"><i class="unit-dot"></i>${esc(d.name)}<em class="unit-callsign">${esc(d.callsign || '')}</em></span>
          <span class="unit-state" data-el="state">Transit</span>
        </div>
        <div class="unit-meta"><span>Sector ${esc(d.sector.id)}</span><span>${esc(d.alt)} m</span><span>${esc(d.speedLabel)}</span><span>${esc(d.signal)}% link</span></div>
        <div class="unit-battery">
          <div class="battery"><i data-el="bat"></i></div>
          <span class="bat-text" data-el="batval">${esc(d.battery)}%</span>
        </div>
        <div class="unit-capture"><span>${esc(d.sensors || 'Thermal + RGB')}</span><span class="unit-capture-label" data-el="capture">Awaiting capture</span></div>`;
      refs.fleetList.appendChild(row);
      refs.fleet.push({
        row,
        state: row.querySelector('[data-el="state"]'),
        bat: row.querySelector('[data-el="bat"]'),
        batVal: row.querySelector('[data-el="batval"]'),
        capture: row.querySelector('[data-el="capture"]')
      });
    });

    refs.crewList.innerHTML = '';
    refs.crews = [];
    world.crews.forEach(c => {
      const row = document.createElement('div');
      row.className = 'unit';
      row.style.setProperty('--u', '#17181b');
      row.innerHTML = `
        <div class="unit-top">
          <span class="unit-name"><i class="unit-dot"></i>${esc(c.name)}</span>
          <span class="unit-state" data-el="state">Standby</span>
        </div>
        <div class="unit-meta"><span class="target" data-el="target">Holding at FOB-7</span><span data-el="eta">—</span></div>
        <div class="battery"><i data-el="bar"></i></div>`;
      refs.crewList.appendChild(row);
      refs.crews.push({
        state: row.querySelector('[data-el="state"]'),
        target: row.querySelector('[data-el="target"]'),
        eta: row.querySelector('[data-el="eta"]'),
        bar: row.querySelector('[data-el="bar"]')
      });
    });
  }

  /* ---------------- sensor feed + captures ---------------- */

  function sceneSVG(s, mode, drone) {
    const thermal = mode === 'thermal';
    const uid = 'cap' + (++sceneSeq);
    const r = mulberry32(hashStr((s && s.id || 'x') + ':' + (s && s.name || '') + ':' + mode));
    const W = 320, H = 184;
    const px = 120 + Math.round(r() * 78);
    const py = 92 + Math.round(r() * 16);
    const label = esc((s && s.short) || 'CONTACT');
    const out = [];

    out.push(`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${thermal ? 'Thermal body heat' : 'RGB surroundings'} capture">`);
    out.push(`<defs>
      <linearGradient id="${uid}sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${thermal ? '#0a1424' : '#e3ece9'}"/>
        <stop offset="1" stop-color="${thermal ? '#0f2334' : '#c8dbda'}"/>
      </linearGradient>
      <linearGradient id="${uid}water" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${thermal ? '#0c2638' : '#b9d3d8'}"/>
        <stop offset="1" stop-color="${thermal ? '#071726' : '#a8c6cf'}"/>
      </linearGradient>
      <radialGradient id="${uid}heat">
        <stop offset="0" stop-color="#fff8c7" stop-opacity=".98"/>
        <stop offset=".28" stop-color="#ffd166" stop-opacity=".92"/>
        <stop offset=".56" stop-color="#f97316" stop-opacity=".55"/>
        <stop offset=".82" stop-color="#dc2626" stop-opacity=".22"/>
        <stop offset="1" stop-color="#dc2626" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}peak">
        <stop offset="0" stop-color="#ffffff" stop-opacity=".95"/>
        <stop offset=".45" stop-color="#fff3b0" stop-opacity=".65"/>
        <stop offset="1" stop-color="#ffb703" stop-opacity="0"/>
      </radialGradient>
    </defs>`);
    out.push(`<rect width="${W}" height="${H}" fill="url(#${uid}sky)"/>`);

    // distant flood water
    out.push(`<rect y="58" width="${W}" height="${H - 58}" fill="url(#${uid}water)"/>`);
    for (let i = 0; i < 11; i++) {
      const y = 68 + i * 10 + r() * 3;
      const x = r() * 200;
      out.push(`<path d="M ${x.toFixed(0)} ${y.toFixed(0)} q 22 -3 44 0 t 44 0" fill="none" stroke="${thermal ? '#16405a' : '#9fc0c8'}" stroke-width="1" opacity="${thermal ? '.55' : '.7'}"/>`);
    }

    // rooftops and surrounding structures
    const roof = (x, y, w, h, extra) => {
      const fill = thermal ? (extra ? '#122b3d' : '#0f2536') : (extra ? '#cfdad7' : '#dce6e2');
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${fill}" stroke="${thermal ? '#1d425a' : '#b6c9c6'}" stroke-width="1"/>`);
      if (!thermal) {
        out.push(`<rect x="${x + 4}" y="${y + 4}" width="${w - 8}" height="${h - 8}" fill="none" stroke="#bccfcc" stroke-width=".8" stroke-dasharray="3 4"/>`);
      }
    };
    roof(14, 30, 86, 46);
    roof(226, 18, 74, 54, true);
    roof(204, 118, 98, 50);
    roof(px - 44, py - 34, 88, 56, true);

    // trees / debris for scale
    out.push(`<circle cx="64" cy="46" r="10" fill="${thermal ? '#0d2f3a' : '#a9c5b8'}" opacity=".9"/>`);
    out.push(`<circle cx="74" cy="50" r="7" fill="${thermal ? '#0d2f3a' : '#b6cec2'}" opacity=".9"/>`);
    out.push(`<rect x="244" y="142" width="30" height="5" rx="2" fill="${thermal ? '#1f3d50' : '#b0c4c4'}" transform="rotate(-12 244 142)"/>`);

    // person on the foreground roof
    if (thermal) {
      out.push(`<ellipse cx="${px}" cy="${py - 6}" rx="26" ry="31" fill="url(#${uid}heat)"/>`);
      out.push(`<ellipse cx="${px}" cy="${py - 4}" rx="12" ry="16" fill="url(#${uid}peak)" opacity=".85"/>`);
      out.push(`<circle cx="${px}" cy="${py - 20}" r="5.5" fill="#ffd166" opacity=".95"/>`);
      out.push(`<path d="M ${px - 6} ${py - 13} Q ${px} ${py - 16} ${px + 6} ${py - 13} L ${px + 7} ${py + 5} L ${px - 7} ${py + 5} Z" fill="#f97316" opacity=".8"/>`);
      out.push(`<circle cx="${px + 13}" cy="${py + 2}" r="6" fill="#ffb703" opacity=".25"/>`);
    } else {
      out.push(`<ellipse cx="${px}" cy="${py + 7}" rx="13" ry="4" fill="#8aa6a4" opacity=".35"/>`);
      out.push(`<circle cx="${px}" cy="${py - 20}" r="5.5" fill="#e8b48a" stroke="#b9855f" stroke-width="1"/>`);
      out.push(`<path d="M ${px - 6} ${py - 13} Q ${px} ${py - 16} ${px + 6} ${py - 13} L ${px + 7} ${py + 6} L ${px - 7} ${py + 6} Z" fill="#f97316" stroke="#c2410c" stroke-width=".8"/>`);
      out.push(`<path d="M ${px - 4} ${py + 6} L ${px - 3} ${py + 13} M ${px + 4} ${py + 6} L ${px + 3} ${py + 13}" stroke="#31414a" stroke-width="2.4" stroke-linecap="round"/>`);
    }

    // targeting box
    const accent = thermal ? '#fbbf24' : '#0f766e';
    const bx = px - 17, by = py - 32, bw = 34, bh = 48;
    out.push(`<g fill="none" stroke="${accent}" stroke-width="1.3">
      <path d="M ${bx} ${by + 10} L ${bx} ${by} L ${bx + 10} ${by}"/>
      <path d="M ${bx + bw - 10} ${by} L ${bx + bw} ${by} L ${bx + bw} ${by + 10}"/>
      <path d="M ${bx + bw} ${by + bh - 10} L ${bx + bw} ${by + bh} L ${bx + bw - 10} ${by + bh}"/>
      <path d="M ${bx + 10} ${by + bh} L ${bx} ${by + bh} L ${bx} ${by + bh - 10}"/>
    </g>`);
    out.push(`<rect x="${bx - 1}" y="${by - 17}" width="${thermal ? 64 : 70}" height="12" rx="2" fill="${thermal ? '#1a1406' : '#ffffff'}" opacity=".92"/>`);
    out.push(`<text x="${bx + 3}" y="${by - 8}" font-family="'JetBrains Mono', monospace" font-size="6.5" font-weight="600" fill="${accent}">${thermal ? 'BODY HEAT · 38.4°C' : 'PERSON · RGB'}</text>`);

    // frame furniture
    out.push(`<rect x="8" y="8" width="${thermal ? 56 : 40}" height="13" rx="2" fill="${thermal ? '#0a1523' : '#ffffff'}" opacity=".8"/>`);
    out.push(`<text x="12" y="17" font-family="'JetBrains Mono', monospace" font-size="6.5" font-weight="600" fill="${thermal ? '#fbbf24' : '#0f766e'}">${thermal ? 'THERMAL' : 'RGB'}</text>`);
    out.push(`<text x="${W - 10}" y="${H - 9}" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="6.5" fill="${thermal ? '#7ba7bd' : '#5f7d7b'}">${esc((drone && drone.short) || 'S1')} · ${label}</text>`);
    out.push(`<path d="M 16 ${H - 18} L 16 ${H - 10} L 24 ${H - 10} M ${W - 24} ${H - 10} L ${W - 16} ${H - 10} L ${W - 16} ${H - 18}" fill="none" stroke="${thermal ? '#315a70' : '#7f9c99'}" stroke-width="1"/>`);
    out.push('</svg>');
    return out.join('');
  }

  function scanningSVG(drone, mode) {
    const thermal = mode === 'thermal';
    const color = drone ? drone.color : '#2563eb';
    return `<svg viewBox="0 0 320 184" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Sensor scanning">
      <rect width="320" height="184" fill="${thermal ? '#0a1424' : '#e3ece9'}"/>
      <g stroke="${thermal ? '#173a50' : '#c3d5d2'}" stroke-width="1">
        ${Array.from({ length: 9 }, (_, i) => `<line x1="${i * 40}" y1="0" x2="${i * 40}" y2="184"/>`).join('')}
        ${Array.from({ length: 5 }, (_, i) => `<line x1="0" y1="${i * 40}" x2="320" y2="${i * 40}"/>`).join('')}
      </g>
      <circle cx="160" cy="92" r="54" fill="none" stroke="${color}" stroke-opacity=".35" stroke-dasharray="4 7"/>
      <circle cx="160" cy="92" r="30" fill="${color}" fill-opacity=".08" stroke="${color}" stroke-opacity=".45"/>
      <circle cx="160" cy="92" r="3" fill="${color}"/>
      <text x="160" y="166" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="7" letter-spacing="1.5" fill="${thermal ? '#7ba7bd' : '#6f8d8a'}">SCANNING SECTOR ${esc(drone ? drone.sector.id : '—')}</text>
    </svg>`;
  }

  function renderSensor(force) {
    const d = world.drones.find(x => x.id === ui.sensorDrone) || world.drones[0];
    if (!d) return;
    ui.sensorDrone = d.id;
    const s = d.lastCapture ? SV.sim.getSurvivor(d.lastCapture.survivorId) : null;
    const key = `${d.id}:${ui.sensorMode}:${s ? s.id : 'none'}`;
    if (!force && key === ui.lastSensorKey) return;
    ui.lastSensorKey = key;

    if (s) {
      refs.sensorView.innerHTML = sceneSVG(s, ui.sensorMode, d);
      refs.sensorInfo.innerHTML = `<b>${esc(s.short)}</b><span>${s.conf}% · ${esc(d.callsign || d.name)} · ${esc(d.alt)} m</span>`;
    } else {
      refs.sensorView.innerHTML = scanningSVG(d, ui.sensorMode);
      refs.sensorInfo.innerHTML = `<b>Scanning Sector ${esc(d.sector.id)}</b><span>No body-heat lock yet</span>`;
    }
    refs.sensorModeLabel.textContent = ui.sensorMode === 'thermal' ? 'Thermal' : 'RGB';
    refs.fleet.forEach(r => {
      if (r.row) r.row.classList.toggle('selected', r.row.dataset.drone === ui.sensorDrone);
    });
  }

  function renderAnimals(force) {
    const rescued = world.animals.filter(a => a.rescued).length;
    const key = world.animals.map(a => `${a.id}:${a.detected ? 1 : 0}:${a.status}:${a.rescued ? 1 : 0}:${a.missed ? 1 : 0}`).join('|');
    if (!force && key === ui.lastAnimalKey) return;
    ui.lastAnimalKey = key;

    refs.animalCount.textContent = `${rescued} / ${world.animals.length} rescued`;
    refs.animalList.innerHTML = world.animals.map(a => {
      const rem = SV.sim.getAnimalRemaining(a);
      let status = '<span class="a-wait">Not located</span>';
      let action = '';
      if (a.rescued) {
        status = '<span class="a-done">Rescued · safe</span>';
      } else if (a.missed) {
        status = '<span class="a-missed">Window lapsed</span>';
      } else if (a.status === 'responding') {
        status = `<span class="a-go" data-a-go="${esc(a.id)}">Team inbound · ${Math.max(0, Math.ceil(a.timer))}s</span>`;
      } else if (a.detected) {
        status = `<span class="a-timer ${timerClass(rem, false)}" data-a-timer="${esc(a.id)}">Window ${fmtCountdown(rem)}</span>`;
        action = `<button class="btn tiny" data-animal="${esc(a.id)}">Rescue</button>`;
      }
      return `<div class="a-row${a.rescued ? ' done' : ''}${a.missed ? ' missed' : ''}${a.status === 'responding' ? ' active' : ''}">
        <span class="a-icon a-${esc(a.species)}" aria-hidden="true"><svg viewBox="0 0 16 16"><circle cx="4" cy="5" r="1.7"/><circle cx="8" cy="3.6" r="1.7"/><circle cx="12" cy="5" r="1.7"/><ellipse cx="8" cy="10.4" rx="4.2" ry="3.2"/></svg></span>
        <div class="a-main"><b>${esc(a.name)}</b><span>${esc(a.area)}</span></div>
        <div class="a-side">${status}${action}</div>
      </div>`;
    }).join('');
  }

  function updateAnimalTimers() {
    refs.animalList.querySelectorAll('[data-a-timer]').forEach(el => {
      const a = SV.sim.getAnimal(el.dataset.aTimer);
      if (!a) return;
      const rem = SV.sim.getAnimalRemaining(a);
      el.textContent = `Window ${fmtCountdown(rem)}`;
      el.className = 'a-timer ' + timerClass(rem, false);
    });
    refs.animalList.querySelectorAll('[data-a-go]').forEach(el => {
      const a = SV.sim.getAnimal(el.dataset.aGo);
      if (!a) return;
      el.textContent = `Team inbound · ${Math.max(0, Math.ceil(a.timer))}s`;
    });
  }

  function openCapture(sId, droneId) {
    let s = sId ? SV.sim.getSurvivor(sId) : null;
    let d = world.drones.find(x => x.id === droneId) || null;
    if (!s && d && d.lastCapture) s = SV.sim.getSurvivor(d.lastCapture.survivorId);
    if (!s) s = world.survivors.find(x => x.detected && !x.rescued) || world.survivors.find(x => x.detected) || null;
    if (!s) {
      toast('No capture yet — drones are still sweeping');
      return;
    }
    if (!d) d = world.drones.find(x => x.lastCapture && x.lastCapture.survivorId === s.id) || world.drones[0];
    ui.captureTarget = s.id;
    closeReport();
    closeScan();

    refs.captureTitle.textContent = `Sensor capture · ${s.short}`;
    refs.captureRgb.innerHTML = sceneSVG(s, 'rgb', d);
    refs.captureThermal.innerHTML = sceneSVG(s, 'thermal', d);

    const rem = SV.sim.getRescueRemaining(s);
    const windowText = s.rescued
      ? (s.onTime ? 'On time' : 'Overdue')
      : s.triage === 'green' ? 'No window'
      : s.overdue ? 'Overdue' : rem == null ? '—' : fmtCountdown(rem);
    refs.captureMeta.innerHTML = `
      <div><span>Contact</span><b>${esc(s.name)}</b></div>
      <div><span>Capture drone</span><b>${esc(d ? d.name : '—')}</b></div>
      <div><span>Sensor fusion</span><b>${esc(s.sensor)}</b></div>
      <div><span>Confidence</span><b>${s.conf}%</b></div>
      <div><span>Rescue window</span><b class="${timerClass(rem, s.overdue)}">${esc(windowText)}</b></div>
      <div><span>Surroundings</span><b>${esc(s.area)}</b></div>`;

    refs.captureModal.classList.add('show');
    refs.captureModal.setAttribute('aria-hidden', 'false');
    refs.scrim.classList.add('show');
  }

  function closeCapture() {
    refs.captureModal.classList.remove('show');
    refs.captureModal.setAttribute('aria-hidden', 'true');
    if (!refs.reportDrawer.classList.contains('show') && !refs.scanModal.classList.contains('show')) {
      refs.scrim.classList.remove('show');
    }
  }

  /* ---------------- rendering ---------------- */

  function queueStatus(s) {
    if (s.assigned) {
      const c = SV.sim.getCrewFor(s);
      const phase = c && c.state === 'recovering' ? 'on scene' : 'en route';
      return { text: `${c ? c.name : 'Team'} · ${phase}`, assigned: true };
    }
    if (s.triage === 'green') return { text: 'Marked safe · no extraction', assigned: false };
    return { text: 'Awaiting team', assigned: false };
  }

  function renderQueue() {
    const list = world.survivors
      .filter(s => s.detected && !s.rescued)
      .sort((a, b) => (SV.PRIORITY[a.triage] - SV.PRIORITY[b.triage]) || (b.pax - a.pax));

    refs.queueCount.textContent = list.length ? `${list.length} contact${list.length > 1 ? 's' : ''}` : 'Clear';

    if (!list.length) {
      refs.queueList.innerHTML = '<div class="empty"><b>No confirmed contacts</b><p>Drones are sweeping sectors A–C. AI triage populates this queue as contacts are verified.</p></div>';
      return;
    }

    refs.queueList.innerHTML = list.map(s => {
      const status = queueStatus(s);
      const remaining = SV.sim.getRescueRemaining(s);
      const tClass = timerClass(remaining, s.overdue);
      const timer = remaining == null
        ? (s.triage === 'green' ? '<span class="q-timer muted">No window</span>' : '')
        : `<span class="q-timer ${tClass}" data-timer="${esc(s.id)}">${s.overdue ? 'OVERDUE' : fmtCountdown(remaining)}</span>`;
      return `<button class="q-row${st.selected === s.id ? ' active' : ''}${s.overdue ? ' overdue' : ''}" data-id="${esc(s.id)}" style="--c:${SV.COLORS[s.triage]}">
        <i class="q-dot"></i>
        <div class="q-main">
          <div class="q-name"><span>${esc(s.name)}</span><span class="q-right"><span class="q-pax">${s.pax} pax</span>${timer}</span></div>
          <div class="q-meta">${esc(s.area)} · ${s.conf}% conf</div>
          <div class="q-status${status.assigned ? ' assigned' : ''}">${esc(status.text)}</div>
        </div>
        <span class="q-tag">${esc(SV.TRIAGE_LABEL[s.triage])}</span>
      </button>`;
    }).join('');
  }

  function renderDetail() {
    const s = SV.sim.getSurvivor(st.selected);
    if (!s || !s.detected) {
      refs.detail.classList.remove('show');
      return;
    }

    const kind = s.rescued ? 'green' : s.triage;
    const crew = SV.sim.getCrewFor(s);
    let buttonText = 'Dispatch nearest team';
    let disabled = false;

    if (s.rescued) {
      buttonText = 'Survivor recovered';
      disabled = true;
    } else if (s.triage === 'green') {
      buttonText = 'Safe zone — no extraction';
      disabled = true;
    } else if (s.assigned) {
      buttonText = `${crew ? crew.name : 'Team'} ${crew && crew.state === 'recovering' ? 'on scene' : 'en route'}`;
      disabled = true;
    } else if (!SV.sim.nearestIdleCrew(s)) {
      buttonText = 'All teams deployed';
      disabled = true;
    }

    const remaining = SV.sim.getRescueRemaining(s);
    const etaValue = s.rescued ? 'Done' : s.triage === 'green' ? 'Safe' : fmtEta(s);
    let windowValue = '—';
    let windowLabel = 'Rescue window';
    if (s.rescued) {
      windowValue = s.onTime ? 'On time' : 'Overdue';
      windowLabel = 'Window result';
    } else if (s.triage === 'green') {
      windowValue = 'No window';
    } else if (s.overdue) {
      windowValue = 'OVERDUE';
    } else if (remaining != null) {
      windowValue = fmtCountdown(remaining);
    }

    refs.detail.style.setProperty('--c', SV.COLORS[kind]);
    refs.detail.innerHTML = `
      <button class="detail-close" data-action="close" aria-label="Close">×</button>
      <div class="detail-top">
        <span class="tag">${esc(s.rescued ? 'Recovered' : SV.TRIAGE_LABEL[s.triage])}</span>
        <span class="detail-by">${esc(s.detectedBy || 'Prior intel')}</span>
      </div>
      <h3>${esc(s.name)}</h3>
      <div class="addr">${esc(s.area)}</div>
      <p class="note">${esc(s.note)}</p>
      <div class="metrics">
        <div><b>${s.conf}%</b><span>AI conf.</span></div>
        <div><b>${s.pax}</b><span>People</span></div>
        <div><b data-eta>${esc(etaValue)}</b><span>Team ETA</span></div>
        <div><b data-window class="window-val ${timerClass(remaining, s.overdue)}">${esc(windowValue)}</b><span>${esc(windowLabel)}</span></div>
      </div>
      <div class="detail-actions">
        <button class="btn primary" data-action="dispatch" ${disabled ? 'disabled' : ''}>${esc(buttonText)}</button>
        <button class="btn" data-action="capture">Capture</button>
      </div>
      <p class="detail-foot">Detected ${fmtTime(s.detectedAt || 0)} · ${esc(s.sensor)}</p>`;
    refs.detail.classList.add('show');
  }

  function selectSurvivor(id) {
    if (id) {
      const s = SV.sim.getSurvivor(id);
      if (!s || !s.detected) id = null;
    }
    SV.sim.select(id);
    world.survivors.forEach(s => {
      if (s.el) s.el.classList.toggle('selected', s.id === id);
    });
    if (id) renderDetail();
    else refs.detail.classList.remove('show');
    renderQueue();
    ui.lastQueueRev = st.queueRev;
    ui.lastDetailRev = st.detailRev;
  }

  function appendLog(item) {
    const row = document.createElement('div');
    row.className = 'log-item ' + item.kind;
    row.innerHTML = `<span class="log-time">${fmtTime(item.time)}</span>
      <div class="log-body"><b class="log-title">${esc(item.title)}</b>${esc(item.text)}<span class="log-sub">${esc(item.sub)}</span></div>`;
    refs.logList.prepend(row);
    while (refs.logList.children.length > 60) refs.logList.lastElementChild.remove();
  }

  function drainLogs() {
    if (!world.logs.length) return;
    for (const item of world.logs) appendLog(item);
    world.logs.length = 0;
  }

  function ping(x, y, color) {
    const c = svgEl('circle', { cx: x, cy: y, r: 56, fill: 'none', stroke: color, 'stroke-width': 1.2, class: 'fx-ping' }, refs.gFx);
    setTimeout(() => c.remove(), 1000);
  }

  function showCompletion() {
    const recovered = world.survivors.filter(s => s.rescued);
    const pax = recovered.reduce((n, s) => n + s.pax, 0);
    const onTime = recovered.filter(s => s.onTime).length;
    const overdue = recovered.length - onTime;
    const animals = world.animals.filter(a => a.rescued).length;
    refs.completePax.textContent = pax;
    refs.completeOnTime.textContent = `${onTime}/${recovered.length}`;
    refs.completeAnimals.textContent = animals;
    refs.completeTime.textContent = fmtTime(st.completedAt);
    refs.completeCopy.textContent = `${recovered.length} sites cleared · ${animals} animal rescues · ${overdue ? overdue + ' overdue' : 'all inside window'}`;
    refs.missionBanner.classList.add('show');
  }

  function syncMarkers() {
    for (const s of world.survivors) {
      if (!s.el) makeSurvivor(s);
      if (s.detected && !s._revealed) {
        s._revealed = true;
        s.el.classList.add('detected');
        setSurvivorLabel(s);
        ping(s.x, s.y, SV.COLORS[s.triage]);
      }
      if (s.rescued && !s._rescued) {
        s._rescued = true;
        s.el.classList.add('rescued');
        setSurvivorLabel(s);
        ping(s.x, s.y, SV.COLORS.green);
      }
    }
    for (const h of world.hazards) {
      if (h.detected && !h._revealed) {
        h._revealed = true;
        h.el.classList.add('detected');
        ping(h.x, h.y, h.type === 'fire' ? SV.COLORS.red : h.type === 'water' ? '#1d4ed8' : SV.COLORS.amber);
      }
    }
    for (const a of world.animals) {
      if (!a.el) continue;
      if (a.detected && !a._revealed) {
        a._revealed = true;
        a.el.classList.add('detected');
        ping(a.x, a.y, SV.COLORS.amber);
      }
      if (a.rescued && !a._rescued) {
        a._rescued = true;
        a.el.classList.add('rescued');
        ping(a.x, a.y, SV.COLORS.green);
      }
      if (a.missed && !a._missed) {
        a._missed = true;
        a.el.classList.add('missed');
        ping(a.x, a.y, SV.COLORS.red);
      }
      if (a.el) {
        a.el.classList.toggle('detected', a.detected);
        a.el.classList.toggle('rescued', a.rescued);
        a.el.classList.toggle('missed', a.missed);
      }
      if (a.timerEl) {
        const rem = SV.sim.getAnimalRemaining(a);
        a.timerEl.textContent = a.rescued ? 'SAFE' : a.missed ? 'LAPSED' : rem == null ? '' : fmtCountdown(rem);
        a.timerEl.classList.toggle('warn', rem != null && rem <= 25);
        a.timerEl.classList.toggle('danger', rem != null && rem <= 10);
      }
    }
    for (const c of world.crews) {
      if (c.state === 'recovering' && c._lastState !== 'recovering') {
        const s = SV.sim.getSurvivor(c.target);
        if (s) ping(s.x, s.y, '#17181b');
      }
      c._lastState = c.state;
    }
  }

  function syncEntities() {
    for (const d of world.drones) {
      if (d.el) d.el.setAttribute('transform', `translate(${d.x.toFixed(2)} ${d.y.toFixed(2)})`);
    }
    for (const c of world.crews) {
      if (!c.el) continue;
      c.el.setAttribute('transform', `translate(${c.x.toFixed(2)} ${c.y.toFixed(2)})`);
      const s = c.target ? SV.sim.getSurvivor(c.target) : null;
      if (s && (c.state === 'enroute' || c.state === 'recovering')) {
        c.link.setAttribute('x1', c.x.toFixed(1));
        c.link.setAttribute('y1', c.y.toFixed(1));
        c.link.setAttribute('x2', s.x);
        c.link.setAttribute('y2', s.y);
        c.link.setAttribute('stroke-opacity', c.state === 'recovering' ? '.45' : '.25');
      } else {
        c.link.setAttribute('stroke-opacity', '0');
      }
    }
  }

  function updateRescueHud() {
    refs.queueList.querySelectorAll('[data-timer]').forEach(el => {
      const s = SV.sim.getSurvivor(el.dataset.timer);
      if (!s) return;
      const rem = SV.sim.getRescueRemaining(s);
      if (s.overdue) {
        el.textContent = 'OVERDUE';
        el.className = 'q-timer overdue';
      } else if (rem == null) {
        el.textContent = '';
        el.className = 'q-timer';
      } else {
        el.textContent = fmtCountdown(rem);
        el.className = 'q-timer ' + timerClass(rem, false);
      }
    });

    let min = null;
    let overdue = 0;
    for (const s of world.survivors) {
      if (!s.detected || s.rescued || s.triage === 'green') continue;
      if (s.overdue) { overdue++; continue; }
      const rem = SV.sim.getRescueRemaining(s);
      if (rem != null && (min == null || rem < min)) min = rem;
    }
    if (min == null) {
      refs.nextWindow.textContent = overdue ? `${overdue} overdue` : 'Next window —';
      refs.nextWindow.className = 'next-window' + (overdue ? ' danger' : '');
    } else if (overdue) {
      refs.nextWindow.textContent = `Next window ${fmtCountdown(min)} · ${overdue} overdue`;
      refs.nextWindow.className = 'next-window ' + timerClass(min, false);
    } else {
      refs.nextWindow.textContent = `Next window ${fmtCountdown(min)}`;
      refs.nextWindow.className = 'next-window ' + timerClass(min, false);
    }

    if (st.selected) {
      const s = SV.sim.getSurvivor(st.selected);
      const w = refs.detail.querySelector('[data-window]');
      if (s && w) {
        const rem = SV.sim.getRescueRemaining(s);
        const val = s.rescued
          ? (s.onTime ? 'On time' : 'Overdue')
          : s.triage === 'green' ? 'No window'
          : s.overdue ? 'OVERDUE' : rem == null ? '—' : fmtCountdown(rem);
        w.textContent = val;
        w.className = 'window-val ' + timerClass(rem, s.overdue);
      }
    }
  }

  function updateHud() {
    refs.clock.textContent = fmtTime(st.time);

    const detected = world.survivors.filter(s => s.detected).length;
    const critical = world.survivors.filter(s => s.detected && !s.rescued && s.triage === 'red').length;
    const rescued = world.survivors.filter(s => s.rescued).length;
    const onTime = world.survivors.filter(s => s.rescued && s.onTime).length;
    refs.statDetected.textContent = detected;
    refs.statCritical.textContent = critical;
    refs.statRescued.textContent = rescued;
    refs.statOntime.textContent = onTime;
    refs.fleetCount.textContent = `${world.drones.length} airborne`;
    refs.teamCount.textContent = `${world.crews.filter(c => c.state === 'idle').length} ready`;

    if (st.complete && !ui.completeShown) {
      ui.completeShown = true;
      showCompletion();
    } else if (!st.complete && ui.completeShown) {
      ui.completeShown = false;
      refs.missionBanner.classList.remove('show');
    }

    world.drones.forEach((d, i) => {
      const r = refs.fleet[i];
      if (!r) return;
      const low = d.battery < 30;
      r.state.textContent = low ? 'Low battery' : d.entered ? 'Sweeping' : 'Transit';
      r.state.classList.toggle('warn', low);
      r.bat.style.width = `${Math.round(d.battery)}%`;
      r.bat.classList.toggle('low', low);
      if (r.batVal) {
        r.batVal.textContent = `${Math.round(d.battery)}%`;
        r.batVal.classList.toggle('low', low);
      }
      if (r.capture) {
        const cs = d.lastCapture ? SV.sim.getSurvivor(d.lastCapture.survivorId) : null;
        r.capture.textContent = cs ? `Locked · ${cs.short}` : 'Awaiting capture';
        r.capture.classList.toggle('has', !!cs);
      }
    });

    const crewLabels = { idle: 'Standby', enroute: 'En route', recovering: 'On scene', returning: 'Returning' };
    world.crews.forEach((c, i) => {
      const r = refs.crews[i];
      if (!r) return;
      const s = c.target ? SV.sim.getSurvivor(c.target) : null;
      r.state.textContent = crewLabels[c.state];
      r.state.classList.toggle('active', c.state !== 'idle');
      r.target.textContent = s ? (c.state === 'recovering' ? `At ${s.short}` : `→ ${s.short}`) : 'Holding at FOB-7';
      r.eta.textContent = s && c.state === 'enroute'
        ? `${Math.ceil(distance(c, s) / SV.CREW_SPEED)}s`
        : c.state === 'recovering' ? '0s' : '—';
      let pct = 0;
      if (c.state === 'enroute' && s) pct = (1 - distance(c, s) / Math.max(1, c.startDist)) * 100;
      if (c.state === 'recovering') pct = 100;
      r.bar.style.width = `${clamp(pct, 0, 100)}%`;
    });

    if (st.selected) {
      const s = SV.sim.getSurvivor(st.selected);
      const etaEl = refs.detail.querySelector('[data-eta]');
      if (s && etaEl) etaEl.textContent = s.rescued ? 'Done' : s.triage === 'green' ? 'Safe' : fmtEta(s);
    }

    updateRescueHud();
    updateAnimalTimers();
    renderAnimals(false);
    renderSensor(false);
  }

  /* ---------------- report drawer ---------------- */

  function openReport() {
    closeScan();
    closeCapture();
    refs.reportDrawer.classList.add('show');
    refs.reportDrawer.setAttribute('aria-hidden', 'false');
    refs.scrim.classList.add('show');
    setTimeout(() => refs.reportName.focus(), 60);
  }

  function closeReport() {
    refs.reportDrawer.classList.remove('show');
    refs.reportDrawer.setAttribute('aria-hidden', 'true');
    if (!refs.scanModal.classList.contains('show') && !refs.captureModal.classList.contains('show')) refs.scrim.classList.remove('show');
  }

  function closeAllPanels() {
    closeReport();
    closeScan();
    closeCapture();
  }

  function submitReport(e) {
    e.preventDefault();
    const name = refs.reportName.value.trim();
    const location = refs.reportLocation.value.trim();
    if (!name || !location) return;

    const type = refs.reportType.value;
    const priority = refs.reportPriority.value;
    const people = clamp(parseInt(refs.reportPeople.value, 10) || 1, 1, 50);
    const notes = refs.reportNotes.value.trim();
    const triage = { Critical: 'red', Warning: 'amber', Low: 'green' }[priority] || 'amber';
    const site = SV.sim.pickReportSite();

    const s = SV.sim.addContact({
      name: location,
      short: shortLabel(location),
      area: `${site.area} · civilian report`,
      triage,
      pax: people,
      conf: 100,
      sensor: 'Civilian report',
      detectedBy: 'Civilian',
      note: notes || `${type} reported by ${name}.`,
      x: site.x,
      y: site.y
    });

    refs.reportForm.reset();
    refs.reportPeople.value = 2;
    closeReport();
    selectSurvivor(s.id);
    toast('Report added to the triage queue');
  }

  /* ---------------- image scan ---------------- */

  function openScan() {
    closeReport();
    closeCapture();
    refs.scanModal.classList.add('show');
    refs.scanModal.setAttribute('aria-hidden', 'false');
    refs.scrim.classList.add('show');
  }

  function closeScan() {
    refs.scanModal.classList.remove('show');
    refs.scanModal.setAttribute('aria-hidden', 'true');
    if (!refs.reportDrawer.classList.contains('show') && !refs.captureModal.classList.contains('show')) refs.scrim.classList.remove('show');
  }

  function setScanFile(file) {
    if (!file) return;
    ui.scanFile = file;
    if (refs.scanPreview.dataset.url) URL.revokeObjectURL(refs.scanPreview.dataset.url);
    const url = URL.createObjectURL(file);
    refs.scanPreview.dataset.url = url;
    refs.scanPreview.src = url;
    refs.scanPreview.hidden = false;
    refs.dropEmpty.hidden = true;
    refs.scanResult.hidden = true;
    refs.scanResult.innerHTML = '';
    refs.scanAnalyze.disabled = false;
    refs.scanAdd.disabled = true;
    ui.scanData = null;
  }

  function analyseScan() {
    if (!ui.scanFile) return;
    const r = mulberry32(hashStr(ui.scanFile.name + ':' + ui.scanFile.size));
    const hazards = ['standing water', 'structural damage', 'fuel spill', 'debris field'];
    const data = {
      flood: Math.round(38 + r() * 48),
      structures: Math.round(3 + r() * 15),
      people: Math.round(1 + r() * 5),
      confidence: Math.round(86 + r() * 13),
      hazard: hazards[Math.floor(r() * hazards.length)]
    };
    ui.scanData = data;

    refs.scanResult.innerHTML = `
      <div class="result-head"><span>Edge CV assessment</span><b>${data.confidence}%</b></div>
      <div class="result-grid">
        <div><b>${data.flood}%</b><span>Inundation</span></div>
        <div><b>${data.structures}</b><span>Structures hit</span></div>
        <div><b>${data.people}</b><span>Possible people</span></div>
        <div><b>${esc(data.hazard)}</b><span>Primary hazard</span></div>
      </div>
      <p class="result-note">Processed locally. ${data.people} probable contact${data.people > 1 ? 's' : ''} near the frame centre; rescue access is degraded.</p>`;
    refs.scanResult.hidden = false;
    refs.scanAdd.disabled = false;
    toast('Frame analysed on device');
  }

  function addScanContact() {
    const data = ui.scanData;
    if (!data) return;
    const site = SV.sim.pickReportSite();
    const triage = data.people >= 4 || data.hazard === 'fuel spill' ? 'red' : 'amber';
    const s = SV.sim.addContact({
      name: `Aerial contact · ${site.area}`,
      short: 'SCAN',
      area: `${site.area} · image scan`,
      triage,
      pax: data.people,
      conf: data.confidence,
      sensor: 'Edge CV · RGB',
      detectedBy: 'Edge CV',
      note: `Edge CV flagged ${data.flood}% inundation and ${data.structures} damaged structures, with a ${data.hazard} near the approach. ${data.people} probable contact${data.people > 1 ? 's' : ''}.`,
      x: site.x,
      y: site.y
    });

    refs.scanAdd.disabled = true;
    closeScan();
    selectSurvivor(s.id);
    toast('Detected contact added to the triage queue');
  }

  function toast(message) {
    refs.toast.textContent = message;
    refs.toast.classList.add('show');
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => refs.toast.classList.remove('show'), 2400);
  }

  /* ---------------- main loop ---------------- */

  function loop(ts) {
    if (!ui.lastTs) ui.lastTs = ts;
    let dt = (ts - ui.lastTs) / 1000;
    ui.lastTs = ts;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.06);

    if (ui.running) SV.sim.step(dt * ui.speed);

    syncEntities();
    drainLogs();

    if (st.queueRev !== ui.lastQueueRev) {
      ui.lastQueueRev = st.queueRev;
      renderQueue();
    }
    if (st.detailRev !== ui.lastDetailRev) {
      ui.lastDetailRev = st.detailRev;
      if (st.selected) renderDetail();
    }

    ui.hudAcc += dt;
    if (ui.hudAcc >= 0.15) {
      ui.hudAcc = 0;
      syncMarkers();
      updateHud();
    }

    requestAnimationFrame(loop);
  }

  init();
})(window.SV);
