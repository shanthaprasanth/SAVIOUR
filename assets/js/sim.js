/* SAVIOUR — simulation engine (pure state, no DOM). */
(function (SV) {
  'use strict';

  const world = {
    survivors: [],
    drones: [],
    crews: [],
    hazards: [],
    logs: [],
    st: { time: 0, auto: true, selected: null, queueRev: 0, detailRev: 0, complete: false, completedAt: 0, reportSeq: 0 }
  };
  const st = world.st;

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const kindFor = (triage) => triage === 'red' ? 'danger' : triage === 'amber' ? 'warn' : 'safe';

  function addLog(kind, title, text, sub) {
    world.logs.push({ kind, title, text, sub, time: st.time });
  }

  function makeRoute(sector) {
    const gap = 100, inset = 34;
    const x0 = sector.x + inset;
    const x1 = sector.x + sector.w - inset;
    const pts = [];
    let dir = 1;
    for (let y = sector.y + 26; y <= sector.y + sector.h - 18; y += gap) {
      pts.push({ x: dir > 0 ? x0 : x1, y });
      pts.push({ x: dir > 0 ? x1 : x0, y });
      dir *= -1;
    }
    return pts;
  }

  const getSurvivor = (id) => world.survivors.find(s => s.id === id) || null;
  const getCrewFor = (s) => s && s.assigned ? world.crews.find(c => c.id === s.assigned) || null : null;

  function reset() {
    st.time = 0;
    st.selected = null;
    st.auto = true;
    st.complete = false;
    st.completedAt = 0;
    st.reportSeq = 0;
    st.queueRev++;
    st.detailRev++;
    world.logs.length = 0;

    world.survivors.length = 0;
    SV.SURVIVORS.forEach(src => {
      world.survivors.push({ ...src, detected: false, rescued: false, assigned: null, detectedBy: null, detectedAt: 0 });
    });

    world.hazards.length = 0;
    SV.HAZARDS.forEach(src => world.hazards.push({ ...src, detected: false, detectedBy: null, detectedAt: 0 }));

    world.drones.length = 0;
    SV.FLEET.forEach(src => {
      world.drones.push({
        ...src,
        sector: { ...src.sector },
        pad: { ...src.pad },
        route: makeRoute(src.sector),
        idx: 0,
        dir: 1,
        x: src.pad.x,
        y: src.pad.y,
        battery: src.battery,
        entered: false,
        onStation: false,
        heading: 0
      });
    });

    world.crews.length = 0;
    SV.CREWS.forEach(src => {
      world.crews.push({
        ...src,
        pad: { ...src.pad },
        state: 'idle',
        x: src.pad.x,
        y: src.pad.y,
        target: null,
        timer: 0,
        heading: 0,
        startDist: 0
      });
    });

    // Contacts confirmed before the live mission
    world.survivors.forEach(s => {
      if (s.preset) {
        s.detected = true;
        s.detectedBy = s.by;
        s.detectedAt = 0;
      }
    });

    addLog('info', 'FLEET LAUNCHED', '3 drones airborne · sectors A–C assigned', 'Launch from FOB-7 · 60 m AGL');
    addLog('info', 'EDGE LINK', 'On-device AI online · GPS lock', 'Offline mesh ready · 3 aircraft');
    addLog('safe', 'AI TRIAGE · SAFE', 'High Ground Camp — 12 pax', 'Satellite + field report · 99% confidence');
    addLog('safe', 'AI TRIAGE · SAFE', 'Highway Ramp — 7 pax', 'Garuda-03 optics · 97% confidence');
    addLog('danger', 'AI TRIAGE · CRITICAL', 'Primary School — 8 pax', 'Garuda-02 thermal · 99% confidence');
    addLog('danger', 'AI TRIAGE · CRITICAL', 'Sector 4 Apartments — 3 pax', 'Garuda-01 thermal · 98% confidence');
  }

  function step(dt) {
    st.time += dt;
    moveDrones(dt);
    runDetection();
    moveCrews(dt);
    autoAssign();
    checkComplete();
  }

  function advanceRoute(d) {
    d.idx += d.dir;
    if (d.idx >= d.route.length) {
      d.dir = -1;
      d.idx = d.route.length - 2;
    } else if (d.idx < 0) {
      d.dir = 1;
      d.idx = 1;
    }
  }

  function moveDrones(dt) {
    for (const d of world.drones) {
      let budget = SV.DRONE_SPEED * dt;
      let guard = 0;
      while (budget > 1e-4 && guard < 8) {
        const target = d.route[d.idx];
        const dx = target.x - d.x, dy = target.y - d.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) {
          d.entered = true;
          advanceRoute(d);
          guard++;
          continue;
        }
        if (len <= budget) {
          d.x = target.x;
          d.y = target.y;
          budget -= len;
          d.entered = true;
          if (!d.onStation) {
            d.onStation = true;
            addLog('info', 'ON STATION', `${d.name} sweeping Sector ${d.sector.id}`, `${d.route.length} waypoints · ${d.alt} m AGL`);
          }
          advanceRoute(d);
          guard++;
        } else {
          d.x += (dx / len) * budget;
          d.y += (dy / len) * budget;
          d.heading = Math.atan2(dy, dx) * 180 / Math.PI;
          budget = 0;
        }
      }
      d.battery = Math.max(14, d.battery - dt * 0.045);
    }
  }

  function runDetection() {
    for (const d of world.drones) {
      if (!d.entered) continue;
      for (const s of world.survivors) {
        if (!s.detected && distance(d, s) < SV.DETECT_R) detectSurvivor(s, d);
      }
      for (const h of world.hazards) {
        if (!h.detected && distance(d, h) < SV.DETECT_R * 0.9) detectHazard(h, d);
      }
    }
  }

  function detectSurvivor(s, d) {
    s.detected = true;
    s.detectedBy = d.name;
    s.detectedAt = st.time;
    addLog(
      kindFor(s.triage),
      'AI TRIAGE · ' + SV.TRIAGE_LABEL[s.triage].toUpperCase(),
      `${s.name} — ${s.pax} pax`,
      `${d.name} · ${s.conf}% conf · ${s.sensor}`
    );
    st.queueRev++;
  }

  function detectHazard(h, d) {
    h.detected = true;
    h.detectedBy = d.name;
    h.detectedAt = st.time;
    addLog(
      h.type === 'fire' ? 'danger' : 'warn',
      'HAZARD · ' + h.label.toUpperCase(),
      h.name,
      `${h.area} · ${d.name} · ${h.conf}% conf`
    );
  }

  function moveCrews(dt) {
    for (const c of world.crews) {
      if (c.state === 'enroute') {
        const s = getSurvivor(c.target);
        if (!s) {
          c.state = 'returning';
          c.target = null;
          continue;
        }
        const dx = s.x - c.x, dy = s.y - c.y;
        const len = Math.hypot(dx, dy);
        const targetHeading = Math.atan2(dy, dx) * 180 / Math.PI;
        if (len <= SV.CREW_SPEED * dt) {
          c.x = s.x;
          c.y = s.y;
          c.heading = targetHeading;
          c.state = 'recovering';
          c.timer = SV.RECOVER_TIME;
          addLog('warn', 'TEAM ON SCENE', `${c.name} reached ${s.name}`, `Extraction in progress · ${s.pax} pax`);
          st.detailRev++;
        } else {
          c.x += (dx / len) * SV.CREW_SPEED * dt;
          c.y += (dy / len) * SV.CREW_SPEED * dt;
          c.heading = targetHeading;
        }
      } else if (c.state === 'recovering') {
        c.timer -= dt;
        if (c.timer <= 0) completeRescue(c);
      } else if (c.state === 'returning') {
        const dx = c.pad.x - c.x, dy = c.pad.y - c.y;
        const len = Math.hypot(dx, dy);
        if (len <= SV.CREW_SPEED * dt) {
          c.x = c.pad.x;
          c.y = c.pad.y;
          c.state = 'idle';
          c.target = null;
          c.startDist = 0;
        } else {
          c.x += (dx / len) * SV.CREW_SPEED * dt;
          c.y += (dy / len) * SV.CREW_SPEED * dt;
          c.heading = Math.atan2(dy, dx) * 180 / Math.PI;
        }
      }
    }
  }

  function completeRescue(c) {
    const s = getSurvivor(c.target);
    if (s && !s.rescued) {
      s.rescued = true;
      s.assigned = null;
      addLog('safe', 'SURVIVOR RECOVERED', `${s.pax} pax extracted from ${s.name}`, `${c.name} · en route to FOB-7`);
      st.queueRev++;
      st.detailRev++;
    }
    c.state = 'returning';
    c.target = null;
    c.timer = 0;
  }

  function nearestIdleCrew(s) {
    const idle = world.crews.filter(c => c.state === 'idle');
    if (!idle.length) return null;
    let best = idle[0];
    let bestD = distance(best, s);
    for (let i = 1; i < idle.length; i++) {
      const d = distance(idle[i], s);
      if (d < bestD) { best = idle[i]; bestD = d; }
    }
    return best;
  }

  function dispatchTo(s, c) {
    if (!s || !c) return false;
    if (c.state !== 'idle' || s.rescued || s.assigned || !s.detected || s.triage === 'green') return false;
    c.state = 'enroute';
    c.target = s.id;
    c.startDist = Math.max(1, distance(c, s));
    s.assigned = c.id;
    addLog('info', 'TEAM DISPATCHED', `${c.name} → ${s.name}`, `ETA ${Math.ceil(distance(c, s) / SV.CREW_SPEED)}s · ${s.pax} pax`);
    st.queueRev++;
    st.detailRev++;
    return true;
  }

  function autoAssign() {
    if (!st.auto) return;

    // Critical sites always move first; stable contacts wait until the critical
    // phase is clear so the rescue order stays honest.
    const redLeft = world.survivors.some(s => s.triage === 'red' && !s.rescued);
    const waiting = world.survivors
      .filter(s => s.detected && !s.rescued && !s.assigned && s.triage === (redLeft ? 'red' : 'amber'))
      .sort((a, b) => (a.detectedAt || 0) - (b.detectedAt || 0));

    for (const s of waiting) {
      const c = nearestIdleCrew(s);
      if (!c) break;
      dispatchTo(s, c);
    }
  }

  function checkComplete() {
    if (st.complete) return;
    const allDetected = world.survivors.every(s => s.detected);
    const allSafe = world.survivors.every(s => s.triage === 'green' || s.rescued);
    if (!allDetected || !allSafe) return;

    st.complete = true;
    st.completedAt = st.time;

    const recovered = world.survivors.filter(s => s.rescued);
    const pax = recovered.reduce((n, s) => n + s.pax, 0);
    const safePax = world.survivors.filter(s => s.triage === 'green').reduce((n, s) => n + s.pax, 0);
    addLog('safe', 'SECTOR 7 CLEAR', `${pax} people recovered · ${safePax} safe`, 'All contacts classified · no open extractions');
    st.queueRev++;
    st.detailRev++;
  }

  /* Pick the report site with the most clearance, so new contacts do not stack. */
  function pickReportSite() {
    let best = SV.REPORT_SITES[0];
    let bestD = -1;
    for (const p of SV.REPORT_SITES) {
      let min = Infinity;
      for (const s of world.survivors) min = Math.min(min, distance(p, s));
      if (min > bestD) { bestD = min; best = p; }
    }
    if (bestD > 55) return { x: best.x, y: best.y, area: best.area };
    return { x: best.x + (Math.random() - .5) * 70, y: best.y + (Math.random() - .5) * 70, area: best.area };
  }

  /* Add a contact from a civilian report or an image scan. */
  function addContact(data) {
    const s = {
      id: 'r' + (++st.reportSeq),
      kind: 'report',
      w: 0,
      h: 0,
      detected: true,
      rescued: false,
      assigned: null,
      detectedAt: st.time,
      preset: false,
      ...data
    };
    world.survivors.push(s);

    if (st.complete && s.triage !== 'green') {
      st.complete = false;
      st.completedAt = 0;
    }

    addLog(
      kindFor(s.triage),
      'CONTACT · ' + SV.TRIAGE_LABEL[s.triage].toUpperCase(),
      `${s.name} — ${s.pax} pax`,
      `${s.area} · ${s.sensor}`
    );
    st.queueRev++;
    st.detailRev++;
    return s;
  }

  function getEta(s) {
    if (!s || s.rescued || s.triage === 'green') return null;
    const c = s.assigned ? getCrewFor(s) : nearestIdleCrew(s);
    if (!c) return null;
    if (c.state === 'recovering') return 0;
    return distance(c, s) / SV.CREW_SPEED;
  }

  function select(id) {
    st.selected = id;
    st.detailRev++;
  }

  function setAuto(v) {
    st.auto = !!v;
    if (st.auto) autoAssign();
  }

  SV.world = world;
  SV.sim = {
    reset,
    step,
    select,
    setAuto,
    autoAssign,
    nearestIdleCrew,
    getEta,
    getSurvivor,
    getCrewFor,
    dispatchTo,
    pickReportSite,
    addContact
  };
})(window.SV);
