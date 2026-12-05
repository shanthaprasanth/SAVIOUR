/* SAVIOUR — simulation engine (pure state, no DOM). */
(function (SV) {
  'use strict';

  const world = {
    survivors: [],
    drones: [],
    crews: [],
    hazards: [],
    animals: [],
    logs: [],
    st: { time: 0, auto: true, selected: null, queueRev: 0, detailRev: 0, complete: false, completedAt: 0, reportSeq: 0 }
  };
  const st = world.st;

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const kindFor = (triage) => triage === 'red' ? 'danger' : triage === 'amber' ? 'warn' : 'safe';
  const windowFor = (triage) => SV.RESCUE_WINDOW[triage] || 0;
  const fmtClock = (t) => {
    const total = Math.max(0, Math.round(t || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };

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
      world.survivors.push({
        ...src,
        window: src.window || windowFor(src.triage),
        deadline: 0,
        overdue: false,
        rescuedAt: 0,
        onTime: null,
        detected: false,
        rescued: false,
        assigned: null,
        detectedBy: null,
        detectedAt: 0
      });
    });

    world.hazards.length = 0;
    SV.HAZARDS.forEach(src => world.hazards.push({ ...src, detected: false, detectedBy: null, detectedAt: 0 }));

    world.animals.length = 0;
    SV.ANIMALS.forEach(src => {
      world.animals.push({
        ...src,
        window: src.window || SV.ANIMAL_WINDOW,
        deadline: 0,
        detected: false,
        rescued: false,
        missed: false,
        status: 'hidden',
        detectedAt: 0,
        respondedAt: 0,
        rescuedAt: 0,
        onTime: null,
        timer: 0,
        detectedBy: null
      });
    });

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
    SV.CREWS.forEach((src, i) => {
      world.crews.push({
        ...src,
        pad: { ...src.pad },
        state: 'idle',
        x: src.pad.x,
        y: src.pad.y,
        target: null,
        animalTarget: null,
        job: 'rescue',
        timer: 0,
        heading: -90,
        speed: 0,
        turnRate: 0,
        startDist: 0,
        route: null,
        routeIdx: 0,
        routeGoal: null,
        stuckT: 0,
        wake: [],
        wakeClock: 0,
        bob: (i * 1.7) % (Math.PI * 2),
        onWater: true,
        recovered: null,
        trips: 0,
        patients: 0
      });
    });

    // Contacts confirmed before the live mission
    world.survivors.forEach(s => {
      if (s.preset) {
        s.detected = true;
        s.detectedBy = s.by;
        s.detectedAt = 0;
        if (s.triage !== 'green') s.deadline = s.window;
        const d = world.drones.find(x => x.name === s.by);
        if (d) d.lastCapture = { survivorId: s.id, at: 0, mode: 'thermal' };
      }
    });

    addLog('info', 'FLEET LAUNCHED', `${world.drones.length} drones airborne · sectors A–F assigned`, 'Launch from FOB-7 · 60 m AGL');
    addLog('info', 'LIFESAVER BOATS', `${world.crews.length} surface boats on station`, `${world.crews.filter(c => c.role !== 'welfare').length} rescue hulls + ${world.crews.filter(c => c.role === 'welfare').length} welfare launches · FOB-7 harbour`);
    addLog('info', 'EDGE LINK', 'On-device AI online · GPS lock', `Offline mesh ready · ${world.drones.length} aircraft`);
    addLog('safe', 'AI TRIAGE · SAFE', 'High Ground Camp — 12 pax', 'Satellite + field report · 99% confidence');
    addLog('safe', 'AI TRIAGE · SAFE', 'Highway Ramp — 7 pax', 'SAVIOUR-3 optics · 97% confidence');
    addLog('danger', 'AI TRIAGE · CRITICAL', 'Primary School — 8 pax', 'SAVIOUR-2 thermal · 99% confidence');
    addLog('danger', 'AI TRIAGE · CRITICAL', 'Sector 4 Apartments — 3 pax', 'SAVIOUR-1 thermal · 98% confidence');
  }

  function step(dt) {
    st.time += dt;
    moveDrones(dt);
    runDetection();
    updateAnimals(dt);
    tickRescueWindows();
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
      for (const a of world.animals) {
        if (!a.detected && distance(d, a) < SV.DETECT_R * 0.82) detectAnimal(a, d);
      }
    }
  }

  function detectSurvivor(s, d) {
    s.detected = true;
    s.detectedBy = d.name;
    s.detectedAt = st.time;
    if (s.triage !== 'green') s.deadline = st.time + s.window;
    d.lastCapture = { survivorId: s.id, at: st.time, mode: 'thermal' };
    addLog(
      kindFor(s.triage),
      'AI TRIAGE · ' + SV.TRIAGE_LABEL[s.triage].toUpperCase(),
      `${s.name} — ${s.pax} pax`,
      `${d.name} · ${s.conf}% conf · ${s.sensor}` + (s.triage === 'green' ? '' : ` · ${Math.round(s.window)}s window`)
    );
    st.queueRev++;
    st.detailRev++;
  }

  function detectAnimal(a, d) {
    a.detected = true;
    a.status = 'detected';
    a.detectedBy = d.name;
    a.detectedAt = st.time;
    a.deadline = st.time + a.window;
    addLog(
      'warn',
      'SIDE QUEST · ANIMAL',
      `${a.name} — ${a.area}`,
      `${d.name} · body-heat lock · ${Math.round(a.window)}s window`
    );
    st.queueRev++;
    st.detailRev++;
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
      c.onWater = isWater(c.x, c.y);

      const animal = c.job === 'animal' && c.animalTarget ? getAnimal(c.animalTarget) : null;
      const survivor = c.job !== 'animal' && c.target ? getSurvivor(c.target) : null;
      const target = c.job === 'animal' ? animal : survivor;

      if (c.state === 'enroute') {
        if (!target) {
          c.state = 'returning';
          c.target = null;
          c.animalTarget = null;
          c.job = 'rescue';
          c.route = null;
          continue;
        }
        if (!c.route) planRoute(c, target.x, target.y, animal ? null : target.id);
        if (navigateTo(c, dt)) {
          c.state = 'recovering';
          c.timer = animal ? SV.ANIMAL_RECOVER_TIME : SV.RECOVER_TIME;
          if (animal) {
            addLog('warn', 'WELFARE BOAT ON SCENE', `${c.name} reached ${animal.name}`, `${animal.area} · recovery in progress`);
          } else {
            addLog('warn', 'BOAT ON SCENE', `${c.name} reached ${survivor.name}`, `Extraction in progress · ${survivor.pax} pax`);
          }
          st.detailRev++;
        }
      } else if (c.state === 'recovering') {
        c.speed *= Math.max(0, 1 - dt * 5);
        c.timer -= dt;
        if (c.timer <= 0) {
          if (c.job === 'animal') completeAnimalRescue(animal, c);
          else completeRescue(c);
        }
      } else if (c.state === 'returning') {
        if (!c.route) planRoute(c, c.pad.x, c.pad.y, null);
        if (navigateTo(c, dt)) {
          c.state = 'idle';
          c.target = null;
          c.animalTarget = null;
          c.job = 'rescue';
          c.startDist = 0;
          c.speed = 0;
          c.patients = 0;
          c.route = null;
        }
      } else {
        // Moored: settle, engines idle.
        c.speed += (0 - c.speed) * Math.min(1, dt * 4);
        c.turnRate *= Math.max(0, 1 - dt * 6);
      }

      updateWake(c, dt);
    }
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rad = (d) => d * Math.PI / 180;
  const normAngle = (a) => {
    while (a > 180) a -= 360;
    while (a < -180) a += 360;
    return a;
  };
  const normHeading = (a) => ((a % 360) + 360) % 360;

  /* The floodplain, FOB harbour and carved canals — where boats bob, throw a
     wake and run at full speed. Off the water they throttle back. */
  function isWater(x, y) {
    if (SV.isWaterAt) return SV.isWaterAt(x, y);
    return false;
  }

  function updateWake(c, dt) {
    for (let i = c.wake.length - 1; i >= 0; i--) {
      c.wake[i].life -= dt * 0.55;
      if (c.wake[i].life <= 0) c.wake.splice(i, 1);
    }
    if (c.speed < 18) return;
    c.wakeClock += dt;
    if (c.wakeClock < 0.05) return;
    c.wakeClock = 0;
    const h = rad(c.heading);
    c.wake.push({
      x: c.x - Math.cos(h) * 13,
      y: c.y - Math.sin(h) * 13,
      heading: c.heading,
      life: 1
    });
    if (c.wake.length > 34) c.wake.shift();
  }

  /* Turn-limited steering with acceleration. Small distances are handled
     directly so a boat can never get stuck circling a contact. A collision
     guard keeps the hull out of building footprints even during a wide turn. */
  const HULL_RADIUS = 7;

  function hullBlockedAt(x, y) {
    if (!SV.nav) return false;
    return SV.nav.isBlocked(x, y, HULL_RADIUS);
  }

  function moveHull(c, nx, ny) {
    const curBlocked = hullBlockedAt(c.x, c.y);
    if (!hullBlockedAt(nx, ny) || curBlocked) {
      c.x = nx;
      c.y = ny;
      return true;
    }
    // Blocked head-on: slide along the clear axis instead of stopping dead.
    // This lets the hull round a corner when it carries a little too much
    // speed, without ever entering the footprint.
    if (!hullBlockedAt(nx, c.y)) {
      c.x = nx;
      c.speed *= 0.55;
      return true;
    }
    if (!hullBlockedAt(c.x, ny)) {
      c.y = ny;
      c.speed *= 0.55;
      return true;
    }
    c.speed *= 0.2;
    return false;
  }

  function steerBoat(c, tx, ty, dt) {
    const dx = tx - c.x, dy = ty - c.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-4) { c.speed = 0; return true; }
    const desired = Math.atan2(dy, dx) * 180 / Math.PI;
    const cruise = SV.CREW_SPEED * (c.onWater ? 1 : 0.72);
    const accel = SV.BOAT_ACCEL * dt;

    if (dist < 30) {
      c.heading = desired;
      const step = Math.min(Math.max(c.speed, cruise * 0.35) * dt, dist);
      moveHull(c, c.x + (dx / dist) * step, c.y + (dy / dist) * step);
      c.speed = Math.max(c.speed, cruise * 0.45);
      return dist <= step + 3;
    }

    const diff = normAngle(desired - c.heading);
    const maxSpeed = cruise;
    const maxTurn = SV.BOAT_TURN_RATE * dt;
    const turn = clamp(diff, -maxTurn, maxTurn);
    c.heading = normHeading(c.heading + turn);
    c.turnRate = turn / Math.max(dt, 1e-3);
    c.speed += clamp(maxSpeed - c.speed, -accel * 1.8, accel);

    const h = rad(c.heading);
    moveHull(c, c.x + Math.cos(h) * c.speed * dt, c.y + Math.sin(h) * c.speed * dt);
    return false;
  }

  /* Plan a building-avoiding route once per trip. The target is either an
     animal's position or a clear approach point beside the rescue site. */
  function planRoute(c, gx, gy, siteId) {
    if (!SV.nav) {
      c.route = [{ x: gx, y: gy }];
      c.routeIdx = 0;
      c.routeGoal = { x: gx, y: gy };
      return;
    }
    const site = siteId ? getSurvivor(siteId) : null;
    const goal = site ? SV.nav.findApproach(site, c) : { x: gx, y: gy };
    c.routeGoal = goal;
    c.route = SV.nav.findPath({ x: c.x, y: c.y }, goal);
    c.routeIdx = c.route.length > 1 ? 1 : 0;
    c.stuckT = 0;
  }

  /* Follow the cached waypoints. Before each step we skip ahead to any
     waypoint the hull can actually see at full clearance, so the boat never
     cuts a corner into a building. No pathfinding happens per frame. */
  function navigateTo(c, dt) {
    const path = c.route;
    if (!path || !path.length) return true;

    const last = path.length - 1;
    if (SV.nav) {
      while (c.routeIdx < last &&
             SV.nav.lineClear(c.x, c.y, path[c.routeIdx + 1].x, path[c.routeIdx + 1].y, HULL_RADIUS + 2)) {
        c.routeIdx++;
      }
    }

    const idx = Math.min(c.routeIdx, last);
    const wp = path[idx];
    const px = c.x, py = c.y;
    steerBoat(c, wp.x, wp.y, dt);
    const moved = Math.hypot(c.x - px, c.y - py);
    const dist = Math.hypot(wp.x - c.x, wp.y - c.y);

    // Wedged against a wall (usually a wide turn)? Drop the route so the next
    // tick replans from the current position, then let the hull slide clear.
    c.stuckT = moved < 0.35 ? (c.stuckT || 0) + dt : 0;
    if (c.stuckT > 0.7) {
      c.stuckT = 0;
      c.route = null;
      c.speed *= 0.4;
      return false;
    }

    const tolerance = idx === last ? 30 : 8;
    if (dist < tolerance) {
      c.routeIdx++;
      if (c.routeIdx >= path.length) {
        c.route = null;
        c.speed *= 0.55;
        return true;
      }
    }
    return false;
  }


  function completeRescue(c) {
    const s = getSurvivor(c.target);
    if (s && !s.rescued) {
      s.rescued = true;
      s.rescuedAt = st.time;
      s.onTime = !s.overdue && s.deadline > 0 && st.time <= s.deadline;
      s.assigned = null;
      c.trips = (c.trips || 0) + 1;
      c.patients = (c.patients || 0) + (s.pax || 0);
      addLog(
        s.onTime ? 'safe' : 'warn',
        s.onTime ? 'ON-TIME RECOVERY' : 'OVERDUE RECOVERY',
        `${s.pax} pax extracted from ${s.name}`,
        `${c.name} · ${s.onTime ? 'inside rescue window' : 'past rescue window'} · ${fmtClock(st.time - s.detectedAt)} elapsed`
      );
      st.queueRev++;
      st.detailRev++;
    }
    c.state = 'returning';
    c.target = null;
    c.timer = 0;
    c.route = null;
  }

  function nearestIdleCrew(s) {
    const idle = world.crews.filter(c => c.state === 'idle' && c.role !== 'welfare');
    if (!idle.length) return null;
    let best = idle[0];
    let bestD = distance(best, s);
    for (let i = 1; i < idle.length; i++) {
      const d = distance(idle[i], s);
      if (d < bestD) { best = idle[i]; bestD = d; }
    }
    return best;
  }

  function nearestIdleWelfare(a) {
    const idle = world.crews.filter(c => c.state === 'idle' && c.role === 'welfare');
    if (!idle.length) return null;
    let best = idle[0];
    let bestD = distance(best, a);
    for (let i = 1; i < idle.length; i++) {
      const d = distance(idle[i], a);
      if (d < bestD) { best = idle[i]; bestD = d; }
    }
    return best;
  }

  function dispatchTo(s, c) {
    if (!s || !c) return false;
    if (c.state !== 'idle' || c.role === 'welfare' || s.rescued || s.assigned || !s.detected || s.triage === 'green') return false;
    c.state = 'enroute';
    c.job = 'rescue';
    c.target = s.id;
    c.animalTarget = null;
    c.route = null;
    planRoute(c, s.x, s.y, s.id);
    const routeDist = SV.nav ? SV.nav.pathLength(c.route) : distance(c, s);
    c.startDist = Math.max(1, routeDist);
    s.assigned = c.id;
    addLog('info', 'BOAT DISPATCHED', `${c.name} → ${s.name}`, `ETA ${Math.ceil(routeDist / SV.CREW_SPEED)}s · ${s.pax} pax`);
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

  function tickRescueWindows() {
    for (const s of world.survivors) {
      if (!s.detected || s.rescued || s.triage === 'green' || s.overdue || !s.deadline) continue;
      if (st.time >= s.deadline) {
        s.overdue = true;
        addLog('danger', 'RESCUE WINDOW LAPSED', `${s.name} — ${s.pax} pax`, 'Contact overdue · extraction remains top priority');
        st.queueRev++;
        st.detailRev++;
      }
    }
  }

  function updateAnimals(dt) {
    for (const a of world.animals) {
      if (!a.detected || a.rescued || a.missed) continue;

      if (a.status === 'responding') {
        const c = world.crews.find(x => x.id === a.responder && x.job === 'animal');
        if (c) {
          a.timer = Math.ceil(distance(c, a) / SV.CREW_SPEED + (c.state === 'recovering' ? Math.max(0, c.timer) : 0));
        } else {
          a.status = 'requested';
          a.responder = null;
        }
        continue;
      }

      if (st.auto && st.time - a.detectedAt > 3 && a.status !== 'requested') {
        rescueAnimal(a.id);
      }

      if (a.status === 'requested') {
        const c = nearestIdleWelfare(a);
        if (c) dispatchWelfare(a, c);
      }

      if (a.status !== 'responding' && st.time >= a.deadline) {
        a.missed = true;
        a.status = 'missed';
        addLog('danger', 'SIDE QUEST FAILED', `${a.name} — window lapsed`, `${a.area} · welfare boat not dispatched in time`);
        st.detailRev++;
      }
    }
  }

  function dispatchWelfare(a, c) {
    if (!a || !c) return false;
    c.state = 'enroute';
    c.job = 'animal';
    c.target = null;
    c.animalTarget = a.id;
    c.route = null;
    planRoute(c, a.x, a.y, null);
    const routeDist = SV.nav ? SV.nav.pathLength(c.route) : distance(c, a);
    c.startDist = Math.max(1, routeDist);
    a.status = 'responding';
    a.responder = c.id;
    a.timer = Math.ceil(routeDist / SV.CREW_SPEED + SV.ANIMAL_RECOVER_TIME);
    addLog(
      'info',
      'WELFARE BOAT DISPATCHED',
      `${a.name} — ${a.area}`,
      `${c.name} · ETA ${Math.ceil(routeDist / SV.CREW_SPEED)}s · animal recovery`
    );
    st.detailRev++;
    return true;
  }

  function completeAnimalRescue(a, c) {
    if (a && !a.rescued) {
      a.rescued = true;
      a.status = 'rescued';
      a.rescuedAt = st.time;
      a.onTime = st.time <= a.deadline;
      a.responder = null;
      if (c) c.trips = (c.trips || 0) + 1;
      addLog(
        'safe',
        'ANIMAL RESCUED',
        `${a.name} — safe`,
        `${a.area} · ${a.onTime ? 'inside' : 'past'} rescue window${c ? ' · ' + c.name : ''}`
      );
      st.detailRev++;
    }
    if (c) {
      c.state = 'returning';
      c.animalTarget = null;
      c.route = null;
      c.timer = 0;
    }
  }

  function rescueAnimal(id) {
    const a = getAnimal(id);
    if (!a || !a.detected || a.rescued || a.missed || a.status === 'responding') return false;
    if (a.status !== 'requested') {
      a.status = 'requested';
      a.respondedAt = st.time;
      addLog('warn', 'WELFARE REQUEST', a.name, `${a.area} · queued for the welfare launch`);
      st.detailRev++;
    }
    const c = nearestIdleWelfare(a);
    if (c) dispatchWelfare(a, c);
    return true;
  }

  function getAnimal(id) {
    return world.animals.find(a => a.id === id) || null;
  }

  function getAnimalRemaining(a) {
    if (!a || !a.detected || a.rescued || a.missed) return null;
    return Math.max(0, a.deadline - st.time);
  }

  function getRescueRemaining(s) {
    if (!s || !s.detected || s.rescued || s.triage === 'green' || !s.deadline) return null;
    return Math.max(0, s.deadline - st.time);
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
    const onTime = recovered.filter(s => s.onTime).length;
    const animals = world.animals.filter(a => a.rescued).length;
    addLog(
      'safe',
      'SECTOR 7 CLEAR',
      `${pax} people recovered · ${safePax} safe`,
      `${onTime}/${recovered.length} inside rescue window · ${animals} animals rescued`
    );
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
    const window = data.window || windowFor(data.triage);
    const s = {
      id: 'r' + (++st.reportSeq),
      kind: 'report',
      w: 0,
      h: 0,
      detected: true,
      rescued: false,
      assigned: null,
      detectedAt: st.time,
      window,
      deadline: data.triage === 'green' ? 0 : st.time + window,
      overdue: false,
      rescuedAt: 0,
      onTime: null,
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
    nearestIdleWelfare,
    getEta,
    getSurvivor,
    getCrewFor,
    dispatchTo,
    pickReportSite,
    addContact,
    getAnimal,
    getAnimalRemaining,
    getRescueRemaining,
    rescueAnimal,
    isWater,
    windowFor
  };
})(window.SV);
