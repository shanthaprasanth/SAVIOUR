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
    toastTimer: 0
  };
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
      'stat-detected', 'stat-critical', 'stat-rescued',
      'auto-toggle', 'auto-sub', 'map', 'cursor-coords', 'map-stage',
      'queue-list', 'queue-count', 'log-list', 'detail', 'mission-banner',
      'complete-copy', 'complete-pax', 'complete-safe', 'complete-time',
      'report-drawer', 'report-form', 'report-name', 'report-location',
      'report-type', 'report-priority', 'report-people', 'report-notes',
      'scrim', 'scan-modal', 'scan-file', 'scan-preview', 'drop-empty',
      'scan-analyze', 'scan-add', 'scan-result', 'toast'
    ].forEach(id => {
      refs[id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = document.getElementById(id);
    });

    refs.gSurvivors = $('#g-survivors');
    refs.gDrones = $('#g-drones');
    refs.gCrews = $('#g-crews');
    refs.gLinks = $('#g-links');
    refs.gPaths = $('#g-paths');
    refs.gHazards = $('#g-hazards');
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

    refs.missionBanner.classList.remove('show');
    refs.detail.classList.remove('show');
    refs.detail.innerHTML = '';
    ['g-paths', 'g-links', 'g-hazards', 'g-crews', 'g-drones', 'g-survivors', 'g-fx'].forEach(id => {
      const g = document.getElementById(id);
      if (g) g.innerHTML = '';
    });
    document.querySelectorAll('.chip').forEach(btn => btn.classList.add('on'));
    ['g-flood', 'g-paths', 'g-grid', 'g-hazards'].forEach(id => {
      const g = document.getElementById(id);
      if (g) g.style.display = '';
    });

    setPaused(false);
    setSpeed(1);
    syncAuto();
    closeReport();
    closeScan();

    buildPaths();
    buildSurvivors();
    buildHazards();
    buildDrones();
    buildCrews();
    buildPanels();

    refs.logList.innerHTML = '';
    drainLogs();
    renderQueue();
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

    document.querySelectorAll('.chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const on = btn.classList.toggle('on');
        const map = { flood: 'g-flood', paths: 'g-paths', grid: 'g-grid', hazards: 'g-hazards' };
        const g = document.getElementById(map[btn.dataset.layer]);
        if (g) g.style.display = on ? '' : 'none';
      });
    });

    refs.queueList.addEventListener('click', (e) => {
      const row = e.target.closest('.q-row');
      if (row) selectSurvivor(row.dataset.id);
    });

    refs.detail.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'close') { selectSurvivor(null); return; }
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
        if (refs.scanModal.classList.contains('show')) closeScan();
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
      row.className = 'unit';
      row.style.setProperty('--u', d.color);
      row.innerHTML = `
        <div class="unit-top">
          <span class="unit-name"><i class="unit-dot"></i>${esc(d.name)}</span>
          <span class="unit-state" data-el="state">Transit</span>
        </div>
        <div class="unit-meta"><span>Sector ${esc(d.sector.id)}</span><span>${esc(d.alt)} m</span><span>${esc(d.speedLabel)}</span></div>
        <div class="battery"><i data-el="bat"></i></div>`;
      refs.fleetList.appendChild(row);
      refs.fleet.push({
        state: row.querySelector('[data-el="state"]'),
        bat: row.querySelector('[data-el="bat"]')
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
      return `<button class="q-row${st.selected === s.id ? ' active' : ''}" data-id="${esc(s.id)}" style="--c:${SV.COLORS[s.triage]}">
        <i class="q-dot"></i>
        <div class="q-main">
          <div class="q-name"><span>${esc(s.name)}</span><span class="q-pax">${s.pax} pax</span></div>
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

    const thirdLabel = s.rescued || s.triage === 'green' ? 'Status' : 'Team ETA';
    const thirdValue = s.rescued ? 'Done' : s.triage === 'green' ? 'Safe' : fmtEta(s);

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
        <div><b data-eta>${esc(thirdValue)}</b><span>${esc(thirdLabel)}</span></div>
      </div>
      <div class="detail-actions">
        <button class="btn primary" data-action="dispatch" ${disabled ? 'disabled' : ''}>${esc(buttonText)}</button>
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
    const safePax = world.survivors.filter(s => s.triage === 'green').reduce((n, s) => n + s.pax, 0);
    refs.completePax.textContent = pax;
    refs.completeSafe.textContent = safePax;
    refs.completeTime.textContent = fmtTime(st.completedAt);
    refs.completeCopy.textContent = `${recovered.length} sites cleared · every contact classified`;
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

  function updateHud() {
    refs.clock.textContent = fmtTime(st.time);

    const detected = world.survivors.filter(s => s.detected).length;
    const critical = world.survivors.filter(s => s.detected && !s.rescued && s.triage === 'red').length;
    const rescued = world.survivors.filter(s => s.rescued).length;
    refs.statDetected.textContent = detected;
    refs.statCritical.textContent = critical;
    refs.statRescued.textContent = rescued;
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
  }

  /* ---------------- report drawer ---------------- */

  function openReport() {
    closeScan();
    refs.reportDrawer.classList.add('show');
    refs.reportDrawer.setAttribute('aria-hidden', 'false');
    refs.scrim.classList.add('show');
    setTimeout(() => refs.reportName.focus(), 60);
  }

  function closeReport() {
    refs.reportDrawer.classList.remove('show');
    refs.reportDrawer.setAttribute('aria-hidden', 'true');
    if (!refs.scanModal.classList.contains('show')) refs.scrim.classList.remove('show');
  }

  function closeAllPanels() {
    closeReport();
    closeScan();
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
    refs.scanModal.classList.add('show');
    refs.scanModal.setAttribute('aria-hidden', 'false');
    refs.scrim.classList.add('show');
  }

  function closeScan() {
    refs.scanModal.classList.remove('show');
    refs.scanModal.setAttribute('aria-hidden', 'true');
    if (!refs.reportDrawer.classList.contains('show')) refs.scrim.classList.remove('show');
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
