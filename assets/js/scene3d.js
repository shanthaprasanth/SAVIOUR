/* SAVIOUR — 3D tactical scene.
   A real-time Three.js view of the same simulation world used by the 2D SVG map.
   Nothing here owns simulation state: it reads SV.world and renders it. */
(function (SV) {
  'use strict';

  if (!window.THREE) {
    SV.scene3d = {
      available: false,
      init() {},
      reset() {},
      frame() {},
      setActive() {},
      focusDrone() {},
      focusBoat() {},
      setMode() {},
      onPick: null,
      onDronePick: null
    };
    return;
  }

  const THREE = window.THREE;
  const world = SV.world;
  const HALF_W = SV.WORLD.w / 2;
  const HALF_H = SV.WORLD.h / 2;
  const GREEN = 0x059669;
  const SITE_COLOR = { red: 0xdc2626, amber: 0xd97706, green: 0x059669 };

  /* Shared palette — derived from the same SV.MAP table the 2D map uses so
     the flat map and the 3D city never drift apart. */
  const mapHex = (key, fallback) => {
    const raw = (SV.MAP && SV.MAP[key]) || fallback;
    return new THREE.Color(raw).getHex();
  };
  const C = {
    ground: mapHex('ground', '#edf0e6'),
    groundOuter: mapHex('groundOuter', '#d6dfcd'),
    road: 0xfbfaf5,
    roadCasing: mapHex('roadCasing', '#dcded4'),
    lane: mapHex('roadLane', '#e7cf94'),
    hill: mapHex('hill', '#dcebd2'),
    hillTop: mapHex('tree', '#8fbb83'),
    tree: mapHex('tree', '#8fbb83'),
    treeDeep: mapHex('treeDark', '#6f9d66'),
    treeWarm: mapHex('treeWarm', '#b6b56a'),
    river: 0x5fb6d9,
    flood: mapHex('water3d', '#4eaed2'),
    floodDeep: mapHex('water3dDeep', '#2d86ad'),
    canal: mapHex('canal', '#86cce6'),
    building: mapHex('building', '#e8e2d4'),
    landmark: mapHex('landmark', '#dcd5c5'),
    boat: 0xf6f6f1,
    boatAccent: mapHex('boatAccent', '#c2543f'),
    boatTrim: mapHex('boatTrim', '#0f766e')
  };

  const TINTS = SV.BUILDING_TINTS || [{ facade: '#e8e2d4', roof: '#cfc9ba' }];
  const ACCENTS = (SV.BUILDING_ACCENTS || ['#c2543f']).map(h => new THREE.Color(h).getHex());

  const X = (x) => x - HALF_W;
  const Z = (y) => y - HALF_H;
  const droneAltitude = (d) => (SV.DRONE_BASE_ALT || 54) + (d.alt || 48) * (SV.DRONE_ALT_SCALE || 0.55);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rad = (d) => d * Math.PI / 180;

  /* Highest building footprint overlapping a point, expanded by `radius`.
     Used to keep drones above the skyline instead of letting them clip
     through walls when a tall tower sits under their patrol path. */
  function buildingClearance(x, y, radius) {
    let maxH = 0;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (Math.abs(x - o.x) <= o.hw + radius && Math.abs(y - o.z) <= o.hd + radius && o.h > maxH) {
        maxH = o.h;
      }
    }
    return maxH;
  }

  function droneTargetAltitude(d) {
    return Math.max(droneAltitude(d), buildingClearance(d.x, d.y, 30) + 24);
  }

  const state = {
    available: true,
    initialized: false,
    active: false,
    mode: 'orbit',
    droneId: null,
    boatId: null,
    elapsed: 0,
    hudAcc: 0,
    waterAcc: 0,
    cameraSnap: true,
    smoothYaw: 0,
    dragging: false,
    moved: false,
    panning: false,
    lastX: 0,
    lastY: 0,
    pointers: new Map(),
    pinchDist: 0,
    keys: Object.create(null),
    orbit: null,
    droneLook: { yaw: 0, pitch: -0.42, fov: 58 },
    boatLook: { yaw: 0, pitch: 0.32, fov: 55 },
    smoothBoatYaw: 0,
    /* Adaptive render quality: start at the device resolution (capped) and
       trade pixels for frame rate when the GPU can't keep up. */
    basePixelRatio: 1,
    renderScale: 1,
    perfLast: 0,
    perfFrames: 0,
    shadowAcc: 0,
    lowQuality: false,
    onPick: null,
    onDronePick: null,
    onBoatPick: null
  };

  let scene, camera, renderer, canvas, container;
  let staticGroup, dynamicGroup;
  let sun;
  let pickables = [];
  let obstacles = [];
  let ripples = [];
  let clouds = [];
  let landmarkHeights = new Map();
  let survivors3d = new Map();
  let drones3d = new Map();
  let crews3d = new Map();
  let hazards3d = new Map();
  let animals3d = new Map();
  let rescueFx = [];

  let matEdge, matRoof, roofMats, buildingMats, landmarkMats, landmarkRoof;
  let waterTex;
  let personGeo, personHeadGeo;
  const personMaterials = new Map();
  let camModes, camDrone, camReset, hintEl, hudEl, compassEl, boatHudEl;
  let dhName, dhAlt, dhHdg, dhSpd, dhBat, dhLock;
  let bhName, bhHdg, bhSpd, bhState, bhTarget;

  /* ---------------- small helpers ---------------- */

  function mulberry32(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  const stdCache = new Map();

  function std(color, opts) {
    // Lambert is a much cheaper shader than Standard and, with this matte
    // low-poly palette, looks effectively the same while filling far faster.
    // Sharing identical materials also lets the static bake collapse far more
    // geometry into a single draw call.
    const o = Object.assign({}, opts || {});
    delete o.roughness;
    delete o.metalness;
    const key = color + '|' + JSON.stringify(o);
    let mat = stdCache.get(key);
    if (!mat) {
      o.color = color;
      mat = new THREE.MeshLambertMaterial(o);
      stdCache.set(key, mat);
    }
    return mat;
  }

  function mesh(geo, mat, x, y, z, parent) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    if (parent) parent.add(m);
    return m;
  }

  function box(w, h, d, mat, x, y, z, parent) {
    return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent);
  }

  /* ---------------- static geometry batching ----------------

     The procedural city is made of hundreds of small meshes. Left as-is that
     is ~1000 draw calls every frame, most of them for boxes that share a
     material. After the static scene is built we bake all opaque meshes into
     one merged mesh per material (splitting multi-material boxes by group),
     and all building edge lines into a single LineSegments. Same pixels,
     a fraction of the per-frame work. Animated water ripples stay untouched. */

  function extractGroupGeometry(geo, group) {
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    const index = geo.index;
    const count = group.count;
    const out = new THREE.BufferGeometry();
    const p = new Float32Array(count * 3);
    const n = nor ? new Float32Array(count * 3) : null;
    const u = uv ? new Float32Array(count * 2) : null;
    for (let k = 0; k < count; k++) {
      const vi = index ? index.getX(group.start + k) : group.start + k;
      p[k * 3] = pos.getX(vi);
      p[k * 3 + 1] = pos.getY(vi);
      p[k * 3 + 2] = pos.getZ(vi);
      if (n) {
        n[k * 3] = nor.getX(vi);
        n[k * 3 + 1] = nor.getY(vi);
        n[k * 3 + 2] = nor.getZ(vi);
      }
      if (u) {
        u[k * 2] = uv.getX(vi);
        u[k * 2 + 1] = uv.getY(vi);
      }
    }
    out.setAttribute('position', new THREE.BufferAttribute(p, 3));
    if (n) out.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    if (u) out.setAttribute('uv', new THREE.BufferAttribute(u, 2));
    return out;
  }

  function mergeMeshGeometries(geos) {
    let count = 0;
    for (const g of geos) count += g.getAttribute('position').count;
    const p = new Float32Array(count * 3);
    const n = new Float32Array(count * 3);
    const u = new Float32Array(count * 2);
    let po = 0, uo = 0;
    for (const g of geos) {
      const gp = g.getAttribute('position');
      const gn = g.getAttribute('normal');
      const gu = g.getAttribute('uv');
      p.set(gp.array, po);
      if (gn) n.set(gn.array, po);
      if (gu) u.set(gu.array, uo);
      po += gp.count * 3;
      uo += gp.count * 2;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(p, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(u, 2));
    out.computeBoundingSphere();
    return out;
  }

  function mergeLineGeometries(geos) {
    let count = 0;
    for (const g of geos) count += g.getAttribute('position').count;
    const p = new Float32Array(count * 3);
    let po = 0;
    for (const g of geos) {
      const gp = g.getAttribute('position');
      p.set(gp.array, po);
      po += gp.count * 3;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(p, 3));
    out.computeBoundingSphere();
    return out;
  }

  function bakeStatic() {
    staticGroup.updateMatrixWorld(true);
    const buckets = new Map();
    const lineGeos = [];
    const remove = [];

    const addGeo = (mat, geo, matrix, cast, receive) => {
      if (!mat || !geo) return;
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      g.applyMatrix4(matrix);
      let b = buckets.get(mat);
      if (!b) buckets.set(mat, b = { geos: [], cast: false, receive: false });
      b.geos.push(g);
      b.cast = b.cast || cast;
      b.receive = b.receive || receive;
    };

    staticGroup.traverse(obj => {
      if (obj === staticGroup) return;

      if (obj.isMesh && !obj.isInstancedMesh) {
        const geo = obj.geometry;
        if (!geo || !geo.getAttribute('position')) return;
        const multi = Array.isArray(obj.material);
        // Transparent surfaces (water, mooring rings, ripples) are ordered
        // individually and are cheap enough to leave alone.
        if (!multi && (!obj.material || obj.material.transparent)) return;
        if (multi) {
          const groups = geo.groups && geo.groups.length
            ? geo.groups
            : [{ start: 0, count: geo.index ? geo.index.count : geo.getAttribute('position').count, materialIndex: 0 }];
          for (const gr of groups) {
            const mat = obj.material[gr.materialIndex] || obj.material[0];
            if (!mat || mat.transparent) continue;
            const sub = extractGroupGeometry(geo, gr);
            addGeo(mat, sub, obj.matrixWorld, obj.castShadow, obj.receiveShadow);
            sub.dispose();
          }
        } else {
          addGeo(obj.material, geo, obj.matrixWorld, obj.castShadow, obj.receiveShadow);
        }
        remove.push(obj);
      } else if (obj.isLineSegments && obj.material === matEdge) {
        const geo = obj.geometry;
        if (!geo || !geo.getAttribute('position')) return;
        const g = geo.index ? geo.toNonIndexed() : geo.clone();
        g.applyMatrix4(obj.matrixWorld);
        lineGeos.push(g);
        remove.push(obj);
      }
    });

    for (const obj of remove) {
      if (obj.parent) obj.parent.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
    }

    for (const [mat, b] of buckets) {
      const merged = mergeMeshGeometries(b.geos);
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = b.cast;
      m.receiveShadow = b.receive;
      staticGroup.add(m);
    }
    if (lineGeos.length) {
      staticGroup.add(new THREE.LineSegments(mergeLineGeometries(lineGeos), matEdge));
    }
  }

  function addCircle(radius, color, x, y, z, parent, opacity) {
    const m = mesh(
      new THREE.CircleGeometry(radius, 40),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: opacity == null ? 0.6 : opacity,
        side: THREE.DoubleSide, depthWrite: false
      }),
      x, y, z, parent
    );
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  function addRing(rIn, rOut, color, x, y, z, parent, opacity) {
    const m = mesh(
      new THREE.RingGeometry(rIn, rOut, 48),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: opacity == null ? 0.8 : opacity,
        side: THREE.DoubleSide, depthWrite: false
      }),
      x, y, z, parent
    );
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  function cssHex(n) {
    return '#' + ('000000' + n.toString(16)).slice(-6);
  }

  /* ---------------- labels (sprites) ---------------- */

  function labelTexture(text, color) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const ctx = c.getContext('2d');
    const bg = 'rgba(255,255,255,.94)';
    const ink = '#4a4f54';
    const accent = cssHex(color);

    ctx.clearRect(0, 0, c.width, c.height);
    roundRect(ctx, 8, 8, 496, 80, 18);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = accent;
    ctx.stroke();

    ctx.fillStyle = accent;
    roundRect(ctx, 24, 30, 10, 36, 5);
    ctx.fill();

    ctx.fillStyle = ink;
    ctx.font = '700 34px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let t = String(text || '');
    while (ctx.measureText(t).width > 430 && t.length > 4) t = t.slice(0, -2);
    ctx.fillText(t, 48, 49);

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function makeLabel(text, color) {
    const tex = labelTexture(text, color);
    const mat = new THREE.SpriteMaterial({
      map: tex, transparent: true, depthTest: false, depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(100, 18.75, 1);
    sprite.renderOrder = 30;
    return sprite;
  }

  function retagLabel(sprite, text, color) {
    if (!sprite) return;
    if (sprite.material.map) sprite.material.map.dispose();
    sprite.material.map = labelTexture(text, color);
    sprite.material.needsUpdate = true;
  }

  /* ---------------- facade textures ---------------- */

  function facadeTexture(base, seed) {
    const rng = mulberry32(seed);
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 320;
    const ctx = c.getContext('2d');

    // masonry base with subtle patchy tinting
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 22; i++) {
      const g = rng() < .5;
      ctx.fillStyle = g ? `rgba(255,255,255,${.02 + rng() * .035})` : `rgba(70,64,54,${.015 + rng() * .03})`;
      ctx.fillRect(rng() * c.width, rng() * c.height, 20 + rng() * 70, 12 + rng() * 50);
    }

    // vertical pilasters keep broad faces from reading as flat cardboard
    for (let x = 0; x < c.width; x += 40) {
      ctx.fillStyle = 'rgba(255,255,255,.05)';
      ctx.fillRect(x, 0, 2, c.height);
      ctx.fillStyle = 'rgba(20,24,26,.035)';
      ctx.fillRect(x + 2, 0, 1, c.height);
    }

    // upper floors: framed windows with glass, mullion and sill
    for (let y = 10; y < 268; y += 34) {
      ctx.fillStyle = 'rgba(30,34,36,.055)';
      ctx.fillRect(0, y + 24, c.width, 2);
      for (let x = 10; x < 148; x += 36) {
        const ww = 23, wh = 20;
        ctx.fillStyle = 'rgba(38,46,52,.32)';
        ctx.fillRect(x - 1.5, y + 7, ww + 3, wh + 3);

        const lit = rng() < 0.16;
        if (lit) {
          const hue = 38 + rng() * 12;
          ctx.fillStyle = `hsl(${hue}, 88%, ${66 + rng() * 14}%)`;
        } else {
          const hue = 196 + rng() * 24;
          ctx.fillStyle = `hsl(${hue}, ${20 + rng() * 20}%, ${48 + rng() * 20}%)`;
        }
        ctx.fillRect(x, y + 8.5, ww, wh);

        // interior reflection + mullion
        ctx.fillStyle = 'rgba(255,255,255,.16)';
        ctx.fillRect(x, y + 8.5, ww, 3);
        ctx.fillStyle = 'rgba(255,255,255,.22)';
        ctx.fillRect(x + ww / 2, y + 8.5, 1, wh);

        // sill
        ctx.fillStyle = 'rgba(255,255,255,.4)';
        ctx.fillRect(x - 1.5, y + 8.5 + wh, ww + 3, 2);
      }
    }

    // ground-floor storefronts: darker glazing, warm signage strip
    ctx.fillStyle = 'rgba(34,42,47,.55)';
    ctx.fillRect(5, 278, 150, 38);
    for (let x = 11; x < 150; x += 30) {
      ctx.fillStyle = `hsl(${192 + rng() * 18}, ${22 + rng() * 16}%, ${58 + rng() * 14}%)`;
      ctx.fillRect(x, 284, 24, 27);
      ctx.strokeStyle = 'rgba(255,255,255,.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, 284, 24, 27);
    }
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    ctx.fillRect(5, 274, 150, 3);

    // soft side shading + a hint of grime at the base
    const grad = ctx.createLinearGradient(0, 0, c.width, 0);
    grad.addColorStop(0, 'rgba(20,26,30,.1)');
    grad.addColorStop(0.42, 'rgba(255,255,255,.02)');
    grad.addColorStop(1, 'rgba(20,26,30,.13)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);
    const baseGrad = ctx.createLinearGradient(0, c.height - 34, 0, c.height);
    baseGrad.addColorStop(0, 'rgba(30,34,30,0)');
    baseGrad.addColorStop(1, 'rgba(30,34,30,.14)');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, c.height - 34, c.width, 34);

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function groundTexture(baseHex) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const base = cssHex(baseHex);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    const rng = mulberry32(0x91EE7);
    // soft grass / earth patches
    for (let i = 0; i < 34; i++) {
      const green = rng() < .62;
      ctx.fillStyle = green
        ? `rgba(150,176,132,${.03 + rng() * .05})`
        : `rgba(170,151,112,${.02 + rng() * .04})`;
      ctx.beginPath();
      ctx.ellipse(rng() * 256, rng() * 256, 12 + rng() * 44, 8 + rng() * 30, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 1100; i++) {
      const x = rng() * 256, y = rng() * 256;
      const a = 0.02 + rng() * 0.05;
      ctx.fillStyle = rng() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(80,86,64,${a})`;
      ctx.fillRect(x, y, 1 + rng() * 2, 1 + rng() * 2);
    }
    for (let i = 0; i < 30; i++) {
      ctx.strokeStyle = `rgba(118,132,104,${0.015 + rng() * 0.035})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(rng() * 256, rng() * 256, 10 + rng() * 40, 0, Math.PI * 2);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 6);
    tex.anisotropy = 4;
    return tex;
  }

  function makeBuildingMaterials() {
    matRoof = std(0xc9c4b7, { roughness: 0.94 });
    matEdge = new THREE.LineBasicMaterial({ color: 0x4d5754, transparent: true, opacity: 0.28 });
    roofMats = TINTS.map((t, i) => std(new THREE.Color(t.roof || '#c9c4b7').getHex(), { roughness: 0.94 }));
    buildingMats = TINTS.map((t, i) => {
      const tex = facadeTexture(t.facade || C.building, 0x11a1 + i * 0x1f37);
      const side = new THREE.MeshLambertMaterial({ map: tex });
      const roof = roofMats[i % roofMats.length];
      return [side, side, roof, roof, side, side];
    });
  }

  function makeLandmarkMaterials() {
    const tex = facadeTexture('#ded7c6', 0x55e5);
    const side = new THREE.MeshLambertMaterial({ map: tex });
    landmarkRoof = std(0xbfb8a7, { roughness: 0.94 });
    landmarkMats = [side, side, landmarkRoof, landmarkRoof, side, side];
  }

  /* Water surface texture — mostly white so the material colour tints it,
     with faint caustic streaks and flecks that break up the flat ellipse. */
  function waterTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const rng = mulberry32(0x3A7E1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 34; i++) {
      const x = rng() * 256, y = rng() * 256, w = 18 + rng() * 54;
      ctx.strokeStyle = `rgba(70,120,145,${.05 + rng() * .08})`;
      ctx.lineWidth = .8 + rng() * 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + w * .25, y - 4, x + w * .5, y);
      ctx.quadraticCurveTo(x + w * .75, y + 4, x + w, y);
      ctx.stroke();
    }
    for (let i = 0; i < 500; i++) {
      ctx.fillStyle = rng() < .5 ? 'rgba(255,255,255,.25)' : 'rgba(80,130,150,.12)';
      ctx.fillRect(rng() * 256, rng() * 256, 1 + rng() * 2, 1 + rng() * 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    tex.anisotropy = 4;
    return tex;
  }

  /* ---------------- path parsing (re-uses 2D terrain geometry) ---------------- */

  function samplePath(path) {
    const tokens = path.match(/[MLCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
    const pts = [];
    let i = 0;
    let cx = 0, cy = 0;
    let start = null;

    while (i < tokens.length) {
      const cmd = tokens[i++];
      if (cmd === 'M') {
        cx = parseFloat(tokens[i++]); cy = parseFloat(tokens[i++]);
        start = [cx, cy];
        pts.push([cx, cy]);
      } else if (cmd === 'L') {
        cx = parseFloat(tokens[i++]); cy = parseFloat(tokens[i++]);
        pts.push([cx, cy]);
      } else if (cmd === 'C') {
        const x1 = parseFloat(tokens[i++]), y1 = parseFloat(tokens[i++]);
        const x2 = parseFloat(tokens[i++]), y2 = parseFloat(tokens[i++]);
        const x = parseFloat(tokens[i++]), y = parseFloat(tokens[i++]);
        for (let k = 1; k <= 14; k++) {
          const t = k / 14, u = 1 - t;
          pts.push([
            u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
            u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y
          ]);
        }
        cx = x; cy = y;
      } else if (cmd === 'Z') {
        if (start) pts.push(start);
      }
    }
    return pts;
  }

  function shapeFromPath(path) {
    const pts = samplePath(path);
    const shape = new THREE.Shape();
    pts.forEach(([x, y], idx) => {
      const px = X(x);
      const py = HALF_H - y;
      if (idx === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    });
    return shape;
  }

  const RIVER_PATH =
    'M 2000 0 L 2000 1250 L 1690 1250 C 1740 1140, 1770 1020, 1740 900 ' +
    'C 1710 790, 1680 700, 1710 590 C 1740 480, 1790 380, 1760 260 ' +
    'C 1730 150, 1810 60, 1900 0 Z';

  function addPathSurface(path, color, opacity, y, opts) {
    const geo = new THREE.ShapeGeometry(shapeFromPath(path));
    const mat = new THREE.MeshPhongMaterial(Object.assign({
      color,
      transparent: opacity < 1,
      opacity,
      shininess: 52,
      specular: 0x35525f,
      depthWrite: opacity >= 0.95
    }, opts || {}));
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    staticGroup.add(m);
    return m;
  }

  /* ---------------- lights + static scene ---------------- */

  function buildLights() {
    scene.add(new THREE.HemisphereLight(0xe8f3ff, 0x73805f, 0.55));
    scene.add(new THREE.AmbientLight(0xfff6e8, 0.1));

    sun = new THREE.DirectionalLight(0xfff1d4, 1.55);
    sun.position.set(760, 1250, 540);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.camera.left = -1450;
    sun.shadow.camera.right = 1450;
    sun.shadow.camera.top = 1150;
    sun.shadow.camera.bottom = -1150;
    sun.shadow.camera.near = 200;
    sun.shadow.camera.far = 3200;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    scene.add(sun);
    scene.add(sun.target);

    const fill = new THREE.DirectionalLight(0xd6e6ff, 0.26);
    fill.position.set(-900, 620, -700);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffcf96, 0.22);
    rim.position.set(-500, 340, 900);
    scene.add(rim);
  }

  function buildRoads() {
    const road = std(C.road, { roughness: 0.95 });
    const casing = std(C.roadCasing, { roughness: 0.96 });
    const lane = std(C.lane, { roughness: 0.9 });

    const strip = (w, d, x, z, y, mat) => {
      const m = mesh(new THREE.PlaneGeometry(w, d), mat, x, y, z, staticGroup);
      m.rotation.x = -Math.PI / 2;
      m.receiveShadow = true;
      return m;
    };

    for (let x = 380; x <= 1620; x += 100) {
      strip(9.4, 1160, X(x), Z(640), 0.38, casing);
      strip(7, 1160, X(x), Z(640), 0.42, road);
    }
    for (let y = 120; y <= 1120; y += 100) {
      strip(1280, 9.4, X(1000), Z(y), 0.38, casing);
      strip(1280, 7, X(1000), Z(y), 0.42, road);
    }
    // primary avenue + east-west arterial
    strip(15, 1200, X(860), Z(625), 0.40, casing);
    strip(12, 1200, X(860), Z(625), 0.44, road);
    strip(1400, 14, X(1000), Z(580), 0.40, casing);
    strip(1400, 11, X(1000), Z(580), 0.44, road);
    // warm centre markings
    strip(1.2, 1180, X(860), Z(625), 0.46, lane);
    strip(1380, 1.2, X(1000), Z(580), 0.46, lane);
  }

  /* Low-poly street traffic. A handful of tinted cars along the grid make the
     boulevards read as a living city instead of empty grey strips. They are
     opaque boxes, so bakeStatic() merges them into the existing material
     buckets — almost free at render time. */
  function buildTraffic() {
    const rng = mulberry32(0x7C0FFEE);
    const palette = [0xc2543f, 0x2f6f67, 0x4a7fa5, 0xd59a3a, 0x8a8f96, 0xe8e2d4, 0x3f5a6a, 0x9c5d6a];
    const carMats = palette.map(c => std(c, { roughness: 0.62 }));
    const glass = std(0x34434c, { roughness: 0.4 });
    const lanesV = [];
    for (let x = 380; x <= 1620; x += 100) lanesV.push(x);
    const lanesH = [];
    for (let y = 120; y <= 1120; y += 100) lanesH.push(y);

    const place = (cx, cy, vertical) => {
      // canals and the harbour basin stay clear; flooded streets are fine —
      // stranded cars read as abandoned vehicles in the inundation.
      const hb = SV.HARBOUR;
      const inHarbour = hb && ((cx - hb.x) / hb.rx) ** 2 + ((cy - hb.y) / hb.ry) ** 2 <= 1;
      if (inHarbour || (SV.onCanal && SV.onCanal(cx, cy))) return;
      const bw = vertical ? 3.0 : 6.2;
      const bd = vertical ? 6.2 : 3.0;
      // don't park a car inside a block that overlaps the carriageway
      const inBlock = (SV.CITY || []).some(b =>
        Math.abs(cx - b.x) < b.w / 2 + bw / 2 && Math.abs(cy - b.y) < b.h / 2 + bd / 2);
      if (inBlock) return;
      const mat = carMats[(rng() * carMats.length) | 0];
      box(bw, 1.3, bd, mat, X(cx), 1.35, Z(cy), staticGroup).castShadow = true;
      box(vertical ? 2.4 : 3.2, 0.95, vertical ? 3.2 : 2.4, glass, X(cx), 2.35, Z(cy), staticGroup).castShadow = true;
    };

    // parked / moving cars offset to one side of the lane
    for (let i = 0; i < 34; i++) {
      const vertical = rng() < 0.5;
      const off = (rng() < 0.5 ? -1.7 : 1.7);
      if (vertical) {
        const lane = lanesV[(rng() * lanesV.length) | 0];
        place(lane + off, 120 + rng() * 1000, true);
      } else {
        const lane = lanesH[(rng() * lanesH.length) | 0];
        place(320 + rng() * 1340, lane + off, false);
      }
    }
    // a few on the primary avenue / arterial, where they read best
    for (let i = 0; i < 10; i++) {
      place(860 + (rng() < .5 ? -2.2 : 2.2), 80 + rng() * 1080, true);
    }
    for (let i = 0; i < 8; i++) {
      place(340 + rng() * 1320, 580 + (rng() < .5 ? -2.2 : 2.2), false);
    }
  }

  function buildHills() {
    const hillMat = std(C.hill, { roughness: 1 });
    const hillTop = std(C.hillTop, { roughness: 1 });

    const mound = (cx, cy, rx, ry, h) => {
      const base = mesh(new THREE.CylinderGeometry(1, 1.1, 1, 48), hillMat, X(cx), h / 2 - 0.2, Z(cy), staticGroup);
      base.scale.set(rx, h, ry);
      base.receiveShadow = true;
      const top = mesh(new THREE.CylinderGeometry(0.93, 0.97, 0.35, 48), hillTop, X(cx), h + 0.05, Z(cy), staticGroup);
      top.scale.set(rx, h * 0.35, ry);
      top.receiveShadow = true;
    };

    mound(330, 250, 238, 178, 13);
    mound(1770, 190, 138, 102, 9);
  }

  function flatWater(material, cx, cy, rx, ry, ryScale, y) {
    const m = mesh(new THREE.CircleGeometry(1, 48), material, X(cx), y, Z(cy), staticGroup);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(rx, ryScale == null ? ry : ryScale, 1);
    return m;
  }

  function buildWater() {
    waterTex = waterTexture();
    // ShapeGeometry UVs are in world units, so the river needs a much smaller
    // repeat than the circle/plane water surfaces that use 0..1 UVs.
    const riverTex = waterTexture();
    riverTex.repeat.set(0.02, 0.02);
    addPathSurface(RIVER_PATH, C.river, 0.97, 0.9, {
      map: riverTex, shininess: 64, specular: 0x3f6170
    });

    // Floodplain — matches SV.WATER, the same ellipse the boats and 2D map use.
    const floodMat = new THREE.MeshPhongMaterial({
      color: C.flood, map: waterTex, transparent: true, opacity: 0.7,
      shininess: 58, specular: 0x3a5a68, depthWrite: false
    });
    flatWater(floodMat, SV.WATER.x, SV.WATER.y, SV.WATER.rx, SV.WATER.ry, null, 2.15);

    // Explicit canal network — wide, building-free water lanes.
    const canalMat = new THREE.MeshPhongMaterial({
      color: C.canal || C.floodDeep, map: waterTex, transparent: true, opacity: 0.9,
      shininess: 60, specular: 0x3d5f70, depthWrite: false
    });
    const canalMid = new THREE.MeshPhongMaterial({
      color: C.floodDeep, map: waterTex, transparent: true, opacity: 0.4,
      shininess: 46, depthWrite: false
    });
    (SV.CANALS || []).forEach(c => {
      const len = Math.hypot(c.x2 - c.x1, c.y2 - c.y1);
      const angle = Math.atan2(c.y2 - c.y1, c.x2 - c.x1);
      const strip = mesh(new THREE.PlaneGeometry(len, c.w), canalMat,
        X((c.x1 + c.x2) / 2), 1.95, Z((c.y1 + c.y2) / 2), staticGroup);
      strip.rotation.x = -Math.PI / 2;
      strip.rotation.z = -angle;
      const core = mesh(new THREE.PlaneGeometry(len, c.w * 0.46), canalMid,
        X((c.x1 + c.x2) / 2), 1.96, Z((c.y1 + c.y2) / 2), staticGroup);
      core.rotation.x = -Math.PI / 2;
      core.rotation.z = -angle;
    });
    (SV.CANAL_JUNCTIONS || []).forEach(j => {
      flatWater(canalMat, j.x, j.y, j.r, j.r, null, 1.96);
      flatWater(canalMid, j.x, j.y, j.r * 0.5, j.r * 0.5, null, 1.97);
    });

    // deeper pools
    const deep = std(C.floodDeep, { transparent: true, opacity: 0.34, roughness: 0.22, metalness: 0.16, depthWrite: false });
    [[880, 700, 260, 120], [1300, 820, 220, 96]].forEach(([cx, cy, rx, ry]) => {
      flatWater(deep, cx, cy, rx, ry, null, 2.22);
    });

    // FOB-7 harbour basin where the lifesaver boats are moored
    const harbourMat = new THREE.MeshPhongMaterial({
      color: C.river, map: waterTex, transparent: true, opacity: 0.96,
      shininess: 66, specular: 0x3d5f70, depthWrite: false
    });
    flatWater(harbourMat, SV.HARBOUR.x, SV.HARBOUR.y, SV.HARBOUR.rx, SV.HARBOUR.ry, null, 2.18);

    // wooden docks, set just south of the moorings so the hulls float clear
    const plank = std(0x9c8763, { roughness: 0.95 });
    const plankEdge = std(0x76644a, { roughness: 0.95 });
    SV.CREWS.forEach(c => {
      const dockZ = c.pad.y + 12;
      box(30, 1.2, 9, plank, X(c.pad.x), 3.1, Z(dockZ), staticGroup).castShadow = true;
      box(30, 0.5, 1.2, plankEdge, X(c.pad.x), 3.75, Z(dockZ - 4), staticGroup);
      box(30, 0.5, 1.2, plankEdge, X(c.pad.x), 3.75, Z(dockZ + 4), staticGroup);
      [-12, 12].forEach(dx => {
        mesh(new THREE.CylinderGeometry(0.8, 0.8, 5, 6), plankEdge, X(c.pad.x + dx), 1.6, Z(dockZ + 4), staticGroup);
        mesh(new THREE.CylinderGeometry(0.8, 0.8, 5, 6), plankEdge, X(c.pad.x + dx), 1.6, Z(dockZ - 4), staticGroup);
      });
    });

    // animated surface ripples across the flood extent
    ripples = [];
    const rrng = mulberry32(0x21AA1);
    for (let i = 0; i < 26; i++) {
      const a = rrng() * Math.PI * 2;
      const r = Math.sqrt(rrng()) * 0.9;
      const x = SV.WATER.x + Math.cos(a) * SV.WATER.rx * 0.94 * r;
      const y = SV.WATER.y + Math.sin(a) * SV.WATER.ry * 0.94 * r;
      const ring = addRing(2.4, 3.1, 0xffffff, X(x), 2.3, Z(y), staticGroup, 0);
      ring.material.color.setHex(0xdff2fb);
      ripples.push({ mesh: ring, phase: rrng() * 10, period: 4 + rrng() * 5, x: X(x), z: Z(y) });
    }
  }

  function updateWater(t) {
    for (const r of ripples) {
      const p = ((t + r.phase) % r.period) / r.period;
      const s = 1 + p * 7.5;
      r.mesh.scale.set(s, s, 1);
      r.mesh.material.opacity = (1 - p) * 0.32;
      r.mesh.position.y = 2.3 + Math.sin(t * 0.8 + r.phase) * 0.03;
    }
  }

  function inEllipse(x, y, cx, cy, rx, ry) {
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  }

  function buildCity() {
    const detailMat = std(0xa8a498, { roughness: 0.9 });
    const tankMat = std(0xd3cebf, { roughness: 0.7 });
    const glassMat = std(0x4f6a7a, { metalness: 0.45, roughness: 0.25 });
    const solarMat = std(0x2f4858, { metalness: 0.4, roughness: 0.3 });
    const plinthMat = std(0xbdb7a9, { roughness: 0.9 });
    const accentMats = ACCENTS.map(h => std(h, { roughness: 0.72 }));

    const addBuilding = (cx, cy, w, d, height, i) => {
      const geo = new THREE.BoxGeometry(w, height, d);
      const matIndex = i % buildingMats.length;
      const b = new THREE.Mesh(geo, buildingMats[matIndex]);
      b.position.set(X(cx), height / 2, Z(cy));
      b.castShadow = true;
      b.receiveShadow = true;
      staticGroup.add(b);
      obstacles.push({ x: cx, z: cy, hw: w / 2, hd: d / 2, h: height });

      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), matEdge);
      edges.position.copy(b.position);
      staticGroup.add(edges);

      const roofMat = roofMats[matIndex % roofMats.length];

      // low plinth / storefront band — a flash of accent colour at street level
      if (height > 16) {
        const pm = (i % 4 === 0) ? accentMats[i % accentMats.length] : plinthMat;
        box(w + 1.1, 5, d + 1.1, pm, X(cx), 2.5, Z(cy), staticGroup).castShadow = true;
      }

      // rooftop parapet + clutter, scaled with the tower
      if (height > 20) {
        const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 1.4, 1.2, d + 1.4), roofMat);
        parapet.position.set(X(cx), height + 0.6, Z(cy));
        parapet.castShadow = true;
        staticGroup.add(parapet);
      }
      if (height > 30) {
        // stair hut + AC plant + rooftop water tank
        box(w * 0.26, 4.5, d * 0.26, detailMat, X(cx + w * 0.18), height + 2.8, Z(cy - d * 0.16), staticGroup).castShadow = true;
        box(w * 0.16, 2.2, d * 0.16, detailMat, X(cx - w * 0.24), height + 1.6, Z(cy + d * 0.2), staticGroup).castShadow = true;
      }
      if (height > 46) {
        const tank = mesh(new THREE.CylinderGeometry(2.6, 2.6, 5, 10), tankMat, X(cx - w * 0.2), height + 3.5, Z(cy + d * 0.18), staticGroup);
        tank.castShadow = true;
      }
      if (i % 5 === 2 && height > 24) {
        const panel = box(w * 0.34, 0.45, d * 0.22, solarMat, X(cx + w * 0.2), height + 1.0, Z(cy + d * 0.22), staticGroup);
        panel.rotation.x = -0.14;
        panel.castShadow = true;
      }
      if (height > 78) {
        mesh(new THREE.CylinderGeometry(0.35, 0.5, 12, 5), detailMat, X(cx), height + 9, Z(cy), staticGroup);
        box(w + 0.8, 7, d + 0.8, glassMat, X(cx), height - 4, Z(cy), staticGroup).castShadow = true;
      }
    };

    // Shared plan (SV.CITY) keeps the towers, the 2D blocks and boat routing
    // in lockstep. Height/detail were baked when the plan was generated.
    (SV.CITY || []).forEach((b, i) => addBuilding(b.x, b.y, b.w, b.h, b.height, i));
  }

  /* Scatter instanced trees over the high ground and river banks — cheap
     detail that makes the 3D city read as a place, not a model. */
  function buildTrees() {
    const rng = mulberry32(0x7A11CE);
    const spots = [];
    const push = (x, y, s) => spots.push({ x, y, s });
    for (let i = 0; i < 130; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 0.94;
      const x = 330 + Math.cos(a) * 228 * r;
      const y = 250 + Math.sin(a) * 168 * r;
      if (!inEllipse(x, y, 330, 250, 230, 170)) continue;
      push(x, y, 0.8 + rng() * 0.9);
    }
    for (let i = 0; i < 110; i++) {
      const x = 380 + rng() * 1240;
      const y = 1040 + rng() * 180;
      if (SV.onCanal && SV.onCanal(x, y)) continue;
      if (SV.SURVIVORS.some(s => Math.hypot(x - s.x, y - s.y) < 70)) continue;
      push(x, y, 0.7 + rng() * 0.8);
    }
    for (let i = 0; i < 80; i++) {
      const x = 1700 + rng() * 240;
      const y = 60 + rng() * 1080;
      if (inEllipse(x, y, 1770, 190, 150, 118)) continue;
      if (SV.onCanal && SV.onCanal(x, y)) continue;
      if (SV.SURVIVORS.some(s => Math.hypot(x - s.x, y - s.y) < 70)) continue;
      push(x, y, 0.7 + rng() * 0.9);
    }

    const trunkGeo = new THREE.CylinderGeometry(0.45, 0.7, 4, 5);
    const leafGeo = new THREE.IcosahedronGeometry(3.4, 0);
    const trunkMat = std(0x876a4a, { roughness: 1 });
    const leafMat = std(C.tree, { roughness: 1 });
    const leafMat2 = std(C.treeDeep, { roughness: 1 });
    const leafMat3 = std(C.treeWarm, { roughness: 1 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, spots.length);
    const leaves2 = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.4, 0), leafMat2, spots.length);
    const leaves3 = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.0, 0), leafMat3, spots.length);
    const dummy = new THREE.Object3D();
    const dummy2 = new THREE.Object3D();
    const dummy3 = new THREE.Object3D();
    spots.forEach((p, i) => {
      const gy = inEllipse(p.x, p.y, 330, 250, 240, 180) ? 13 : 1.4;
      dummy.position.set(X(p.x), gy + p.s * 2, Z(p.y));
      dummy.rotation.y = rng() * Math.PI;
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.y = gy + p.s * 6.2;
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);
      dummy2.position.set(X(p.x) + 1.4 * p.s, gy + p.s * 7.2, Z(p.y) + 0.8 * p.s);
      dummy2.rotation.y = rng() * Math.PI;
      dummy2.scale.setScalar(p.s);
      dummy2.updateMatrix();
      leaves2.setMatrixAt(i, dummy2.matrix);

      // a warm/autumn clump on roughly a third of trees
      const warm = rng() < 0.34;
      dummy3.position.set(X(p.x) - 1.1 * p.s, gy + p.s * 5.4, Z(p.y) - 0.9 * p.s);
      dummy3.rotation.y = rng() * Math.PI;
      dummy3.scale.setScalar(warm ? p.s * 0.9 : 0);
      dummy3.updateMatrix();
      leaves3.setMatrixAt(i, dummy3.matrix);
    });
    [trunks, leaves, leaves2, leaves3].forEach(m => {
      m.instanceMatrix.needsUpdate = true;
      m.castShadow = true;
      m.receiveShadow = true;
      staticGroup.add(m);
    });
  }

  function buildLandmarks() {
    const siteHeight = { s1: 50, s2: 35, s3: 19, s4: 50, s5: 1, s6: 37, s7: 11, s8: 33, s9: 22, s10: 16, s11: 15, s12: 50, s13: 29, s14: 15 };

    SV.SURVIVORS.forEach(s => {
      const g = new THREE.Group();
      g.position.set(X(s.x), 0, Z(s.y));
      staticGroup.add(g);
      let h = siteHeight[s.id] || 26;

      if (s.kind === 'rect') {
        const body = new THREE.Mesh(new THREE.BoxGeometry(s.w, h, s.h), landmarkMats);
        body.position.y = h / 2;
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);
        box(s.w + 4, 2.2, s.h + 4, landmarkRoof, 0, h + 1.1, 0, g).castShadow = true;
        box(s.w * 0.28, 6, s.h * 0.28, landmarkRoof, s.w * 0.17, h + 4, -s.h * 0.16, g).castShadow = true;
        box(4, 9, 4, landmarkRoof, -s.w * 0.28, h + 5.5, s.h * 0.2, g);
      } else if (s.kind === 'temple') {
        h = 30;
        box(s.w, h, s.h, landmarkMats[0], 0, h / 2, 0, g).castShadow = true;
        const roof = mesh(new THREE.CylinderGeometry(0, s.w * 0.68, 15, 4), std(0xd8cfb8, { roughness: 0.86 }), 0, h + 7.5, 0, g);
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        box(10, 13, 10, landmarkRoof, 0, h + 20, 0, g).castShadow = true;
      } else if (s.kind === 'tank') {
        h = 70;
        mesh(new THREE.CylinderGeometry(3, 4, 54, 10), std(0xb8b4a8), 0, 27, 0, g).castShadow = true;
        const tank = mesh(new THREE.CylinderGeometry(17, 17, 16, 22), std(0xd9d5c9, { roughness: 0.7 }), 0, 60, 0, g);
        tank.castShadow = true;
        mesh(new THREE.ConeGeometry(17.5, 5, 22), landmarkRoof, 0, 70.5, 0, g);
        [-12, 12].forEach(dx => box(2.4, 50, 2.4, std(0xb0aca1), dx, 25, 0, g));
      } else if (s.kind === 'ramp') {
        h = 21;
        const deck = box(204, 6, 34, landmarkRoof, 0, 18, 0, g);
        deck.castShadow = true;
        box(204, 0.7, 2.5, std(0xe9e7df), 0, 21.4, 0, g);
        [-80, -27, 27, 80].forEach(dx => box(7, 18, 24, std(0xc7c4ba), dx, 9, 0, g));
      } else if (s.kind === 'canopy') {
        h = 22;
        const roof = box(80, 3, 48, landmarkRoof, 0, 20, 0, g);
        roof.castShadow = true;
        [[-32, -16], [32, -16], [-32, 16], [32, 16]].forEach(([dx, dz]) => {
          mesh(new THREE.CylinderGeometry(2.2, 2.2, 20, 10), std(0xbdb9ae), dx, 10, dz, g).castShadow = true;
        });
      } else if (s.kind === 'bridge') {
        h = 11;
        const deck = box(160, 4, 20, landmarkRoof, 0, 9, 0, g);
        deck.castShadow = true;
        [-54, 54].forEach(dx => box(9, 20, 13, std(0xc2beb3), dx, 1, 0, g));
      } else if (s.kind === 'shed') {
        h = 20;
        box(s.w, 18, s.h, landmarkMats[0], 0, 9, 0, g).castShadow = true;
        const roof = mesh(new THREE.CylinderGeometry(0, s.w * 0.72, 10, 4), landmarkRoof, 0, 23, 0, g);
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
      } else if (s.kind === 'tents') {
        h = 1;
        const tentMat = std(0xd9e8d5, { roughness: 0.95 });
        [[-34, 5], [1, -14], [35, 7]].forEach(([dx, dz]) => {
          const tent = mesh(new THREE.ConeGeometry(17, 22, 4), tentMat, dx, 11, dz, g);
          tent.rotation.y = Math.PI / 4;
          tent.castShadow = true;
        });
      } else {
        h = 0;
      }

      landmarkHeights.set(s.id, h);
    });
  }

  function buildEvacuation() {
    const e = SV.EVACUATION;
    if (!e) return;
    const green = 0x2f9e6a;
    addCircle(58, green, X(e.x), 1.3, Z(e.y), staticGroup, 0.10);
    addRing(54, 58, green, X(e.x), 1.35, Z(e.y), staticGroup, 0.5);
    addRing(28, 31, green, X(e.x), 1.35, Z(e.y), staticGroup, 0.6);
    // shelter building
    const wall = std(0xf3f5ef, { roughness: 0.9 });
    const roof = std(0x2f9e6a, { roughness: 0.7 });
    box(46, 14, 30, wall, X(e.x), 7, Z(e.y), staticGroup).castShadow = true;
    const r = mesh(new THREE.ConeGeometry(34, 14, 4), roof, X(e.x), 21, Z(e.y), staticGroup);
    r.rotation.y = Math.PI/4; r.castShadow = true;
    box(8, 10, 1.5, std(0x3a7a5c), X(e.x), 5, Z(e.y + 15.5), staticGroup);
    // flag
    mesh(new THREE.CylinderGeometry(.5,.5,28,8), std(0xcfd6d1), X(e.x - 28), 14, Z(e.y - 10), staticGroup);
    const flag = box(10, 6, .4, std(0x35c486), X(e.x - 22.5), 24, Z(e.y - 10), staticGroup);
    flag.userData.flag = true;
    const label = makeLabel('EVACUATION SHELTER · SAFE ZONE', green);
    label.scale.set(150, 24, 1);
    label.position.set(X(e.x), 44, Z(e.y));
    staticGroup.add(label);
  }

  function buildBase() {
    const teal = C.boatTrim;
    addCircle(64, teal, X(SV.BASE.x), 1.35, Z(SV.BASE.y), staticGroup, 0.08);
    addRing(36, 39, teal, X(SV.BASE.x), 1.38, Z(SV.BASE.y), staticGroup, 0.45);
    addRing(57, 60, teal, X(SV.BASE.x), 1.38, Z(SV.BASE.y), staticGroup, 0.24);

    SV.FLEET.forEach(d => {
      addRing(8, 10.5, d.color, X(d.pad.x), 1.42, Z(d.pad.y), staticGroup, 0.7);
      box(2.2, 0.8, 11, std(d.color), X(d.pad.x), 1.6, Z(d.pad.y), staticGroup);
      box(11, 0.8, 2.2, std(d.color), X(d.pad.x), 1.6, Z(d.pad.y), staticGroup);
    });
    SV.CREWS.forEach(c => {
      addCircle(8, teal, X(c.pad.x), 1.43, Z(c.pad.y), staticGroup, 0.18);
      addRing(6, 7.4, teal, X(c.pad.x), 1.45, Z(c.pad.y), staticGroup, 0.4);
    });

    const label = makeLabel('FOB-7 · FORWARD BASE', teal);
    label.scale.set(118, 22, 1);
    label.position.set(X(SV.BASE.x), 34, Z(SV.BASE.y));
    staticGroup.add(label);

    buildEvacuation();
  }

  function buildSectors() {
    SV.FLEET.forEach(d => {
      const s = d.sector;
      // faint tinted floor so each drone's sector reads at a glance in 3D
      const tint = mesh(
        new THREE.PlaneGeometry(s.w, s.h),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(d.color), transparent: true, opacity: 0.05,
          depthWrite: false, side: THREE.DoubleSide
        }),
        X(s.x + s.w / 2), 0.9, Z(s.y + s.h / 2), staticGroup
      );
      tint.rotation.x = -Math.PI / 2;

      const pts = [
        new THREE.Vector3(X(s.x), 1.6, Z(s.y)),
        new THREE.Vector3(X(s.x + s.w), 1.6, Z(s.y)),
        new THREE.Vector3(X(s.x + s.w), 1.6, Z(s.y + s.h)),
        new THREE.Vector3(X(s.x), 1.6, Z(s.y + s.h)),
        new THREE.Vector3(X(s.x), 1.6, Z(s.y))
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineDashedMaterial({
        color: new THREE.Color(d.color), transparent: true, opacity: 0.5,
        dashSize: 11, gapSize: 9
      });
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      staticGroup.add(line);

      const label = makeLabel('SECTOR ' + s.id, d.color);
      label.scale.set(60, 11.25, 1);
      label.position.set(X(s.x + s.w / 2), 40, Z(s.y + s.h / 2));
      label.material.opacity = 0.78;
      staticGroup.add(label);
    });
  }

  function buildStatic() {
    staticGroup = new THREE.Group();
    scene.add(staticGroup);

    const outer = mesh(new THREE.PlaneGeometry(4400, 3400), std(C.groundOuter, { roughness: 1 }), 0, -0.7, 0, staticGroup);
    outer.rotation.x = -Math.PI / 2;
    outer.receiveShadow = true;

    const groundMat = new THREE.MeshLambertMaterial({
      map: groundTexture(C.ground)
    });
    const ground = mesh(new THREE.PlaneGeometry(SV.WORLD.w, SV.WORLD.h), groundMat, 0, 0, 0, staticGroup);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;

    buildRoads();
    buildTraffic();
    buildHills();
    buildWater();
    makeBuildingMaterials();
    makeLandmarkMaterials();
    buildCity();
    buildTrees();
    buildLandmarks();
    buildBase();
    buildSectors();
    bakeStatic();
  }

  /* ---------------- people ---------------- */

  function personMaterial(color) {
    const key = color >>> 0;
    if (!personMaterials.has(key)) {
      personMaterials.set(key, std(color, {
        emissive: color, emissiveIntensity: 0.06, roughness: 0.72
      }));
    }
    return personMaterials.get(key);
  }

  function clothingMat(hex) {
    const key = ('c'+hex) >>> 0;
    if (!personMaterials.has(key)) personMaterials.set(key, std(hex, { roughness: 0.85 }));
    return personMaterials.get(key);
  }
  function skinMat(hex) {
    const key = ('s'+hex) >>> 0;
    if (!personMaterials.has(key)) personMaterials.set(key, std(hex, { roughness: 0.75 }));
    return personMaterials.get(key);
  }

  function makePerson(color, seed) {
    const g = new THREE.Group();
    const rng = mulberry32((seed || 1) >>> 0);
    const skinTones = [0xf1c9a5, 0xe0ac7a, 0xc98b5e, 0xa86b45, 0x8d5524];
    const cloth = [color, 0x3a6ea5, 0x2f7d6b, 0xc4553d, 0xd6a23a, 0x6e6a86, 0x7a8b4a];
    const skin = skinMat(skinTones[(rng()*skinTones.length)|0]);
    const shirt = clothingMat(cloth[(rng()*cloth.length)|0]);
    const pants = clothingMat(0x3d4652);
    const shoe = clothingMat(0x2a2f35);

    // torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.6, 1.8), shirt);
    torso.position.y = 5.0; torso.castShadow = true; g.add(torso);
    // hips/legs
    const hips = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.2, 1.7), pants);
    hips.position.y = 2.8; hips.castShadow = true; g.add(hips);
    [-0.7, 0.7].forEach((x) => {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 2.2, 3, 6), pants);
      leg.position.set(x, 1.5, 0); leg.castShadow = true; g.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 1.6), shoe);
      foot.position.set(x, 0.25, 0.25); g.add(foot);
    });
    // arms
    [-1.8, 1.8].forEach((x) => {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 2.1, 3, 6), shirt);
      arm.position.set(x, 4.8, 0); arm.rotation.z = x > 0 ? -0.18 : 0.18; arm.castShadow = true; g.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 8), skin);
      hand.position.set(x * 1.05, 3.4, 0.1); g.add(hand);
    });
    // neck + head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.45,0.55,0.7,8), skin);
    neck.position.y = 7.1; g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.45, 14, 12), skin);
    head.position.y = 8.3; head.castShadow = true; g.add(head);
    // hair cap
    const hairColors = [0x2b1d14,0x4b3621,0x1f1f1f,0x6b4c2a,0x3a2a1a];
    const hair = new THREE.Mesh(new THREE.SphereGeometry(1.48, 14, 10, 0, Math.PI*2, 0, Math.PI/2), clothingMat(hairColors[(rng()*hairColors.length)|0]));
    hair.position.y = 8.45; g.add(hair);

    // subtle life pose
    g.rotation.y = rng() * Math.PI * 2;
    g.userData.bobPhase = rng() * Math.PI * 2;
    return g;
  }

  /* ---------------- dynamic entities ---------------- */

  function ensureSurvivor(s) {
    if (survivors3d.has(s.id)) return survivors3d.get(s.id);
    const g = new THREE.Group();
    g.position.set(X(s.x), 0, Z(s.y));
    dynamicGroup.add(g);

    const baseH = landmarkHeights.get(s.id) || 0;
    const color = SITE_COLOR[s.triage] || SITE_COLOR.amber;

    const ring = addRing(15, 19, color, 0, baseH + 1.3, 0, g, 0.86);

    const beam = mesh(
      new THREE.CylinderGeometry(1.4, 1.4, 74, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.17, side: THREE.DoubleSide,
        depthWrite: false
      }),
      0, baseH + 37, 0, g
    );

    const people = new THREE.Group();
    people.position.y = baseH + 1;
    g.add(people);
    const rng = mulberry32(hashStr(s.id + ':' + s.name));
    const n = clamp(s.pax || 1, 1, 6);
    // Individual simple characters (more readable/realistic than 2-shape blobs)
    const peopleList = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng() * 0.6;
      const r = i === 0 ? 0 : 5.5 + rng() * 5.5;
      const p = makePerson(color, ((hashStr(s.id) + i * 101) >>> 0));
      p.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      p.rotation.y = -a + (rng() - 0.5) * 0.8;
      p.scale.setScalar(0.92);
      p.userData.baseY = 0;
      p.userData.phase = rng() * Math.PI * 2;
      people.add(p);
      peopleList.push(p);
    }
    const crowd = people; // group containing individual people

    const label = makeLabel(`${s.short} · ${s.pax} PAX`, color);
    label.position.set(0, baseH + 76, 0);
    g.add(label);

    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(24, 8, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hit.position.y = baseH + 8;
    hit.userData.survivorId = s.id;
    g.add(hit);
    pickables.push(hit);

    g.visible = false;
    const entry = {
      group: g, ring, beam, people, crowd, peopleList, label, baseH,
      phase: rng() * 6.28, lastSig: '', wasRescued: false
    };
    survivors3d.set(s.id, entry);
    return entry;
  }

  function tintPerson(person, hex) {
    if (!person || !person.traverse) return;
    person.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      // tint clothing-like meshes (boxes/capsules) but keep skin/hair/shoes by rough heuristic: skip small dark shoes and skin spheres
      if (o.geometry && o.geometry.type === 'BoxGeometry' && o.scale) {
        // leave shoes/hips alone? easiest: tint torso/arms only by material color brightness
      }
    });
  }

  function syncSurvivor(entry, s) {
    const sig = `${s.detected ? 1 : 0}|${s.rescued ? 1 : 0}|${s.overdue ? 1 : 0}`;
    if (sig !== entry.lastSig) {
      entry.lastSig = sig;
      entry.group.visible = !!s.detected;
      const color = s.rescued ? GREEN : (SITE_COLOR[s.triage] || SITE_COLOR.amber);
      entry.ring.material.color.setHex(color);
      entry.beam.material.color.setHex(color);
      entry.ringBase = s.rescued ? 0.28 : s.overdue ? 0.95 : 0.82;
      entry.beamBase = s.rescued ? 0.06 : 0.15;
      entry.ring.material.opacity = entry.ringBase;
      entry.beam.material.opacity = entry.beamBase;
      // recolor torso/arm meshes to reflect triage while keeping realistic skin/hair
      (entry.peopleList || []).forEach((p) => {
        let i = 0;
        p.traverse((o) => {
          if (!o.isMesh) return;
          // torso is first box, arms are capsules after hips/legs; recolor shirt pieces
          if (o.geometry.type === 'BoxGeometry' && o.position.y > 4.2 && o.position.y < 5.8) o.material = clothingMat(color);
          if (o.geometry.type === 'CapsuleGeometry' && o.position.y > 4.0 && Math.abs(o.position.x) > 1.2) o.material = clothingMat(color);
        });
      });
      const text = s.rescued
        ? `${s.short} · SAFE`
        : `${s.short} · ${s.pax} PAX${s.overdue ? ' · OVERDUE' : ''}`;
      retagLabel(entry.label, text, s.overdue && !s.rescued ? 0xdc2626 : color);
      entry.label.visible = !!s.detected;

      // A green recovery burst the moment a site is cleared.
      if (s.rescued && !entry.wasRescued) spawnRescueFx(s, entry.baseH);
      entry.wasRescued = !!s.rescued;
      entry.crowd.visible = !s.rescued;
      if (!s.rescued) {
        (entry.peopleList || []).forEach((p) => { p.visible = true; p.scale.setScalar(0.92); p.position.y = p.userData.baseY || 0; });
        entry.people.position.x = 0;
        entry.people.position.z = 0;
      }
    }

    if (!s.detected) return;
    const t = state.elapsed;
    const pulse = Math.sin(t * 2.1 + entry.phase);
    const selected = world.st.selected === s.id;
    entry.ring.scale.setScalar((1 + pulse * 0.045) * (selected ? 1.2 : 1));
    entry.ring.material.opacity = Math.min(1, (entry.ringBase || 0.82) + (selected ? 0.24 : 0));
    entry.beam.material.opacity = Math.min(0.5, (entry.beamBase || 0.15) + (selected ? 0.12 : 0));
    entry.label.position.y = entry.baseH + 76 + Math.sin(t * 1.7 + entry.phase) * 1.3;
    entry.people.position.y = entry.baseH + 1;

    // subtle idle "physics": bobbing/breathing and small waving
    (entry.peopleList || []).forEach((p, idx) => {
      const ph = p.userData.phase || 0;
      const bob = Math.sin(t * 1.8 + ph) * 0.18;
      p.position.y = (p.userData.baseY || 0) + bob;
      p.rotation.z = Math.sin(t * 1.2 + ph) * 0.03;
      // arm wave for urgency
      const arm = p.children.find((c) => c.isMesh && c.geometry.type === 'CapsuleGeometry' && c.position.x > 1.2 && c.position.y > 4.0);
      if (arm) arm.rotation.z = -0.18 + Math.sin(t * (s.triage === 'red' ? 4.2 : 2.2) + ph) * (s.triage === 'red' ? 0.55 : 0.18);
    });

    // While a hull is on scene, walk the group to the waterline and shrink it
    // as if boarding. The crowd pops back for a fresh mission on reset.
    if (!s.rescued) {
      const boat = world.crews.find(c => c.target === s.id && c.job !== 'animal' && c.state === 'recovering');
      if (boat) {
        const p = clamp(1 - Math.max(0, boat.timer) / SV.RECOVER_TIME, 0, 1);
        const dx = boat.x - s.x, dz = boat.y - s.y;
        const len = Math.hypot(dx, dz) || 1;
        const reach = Math.min(len * 0.55, 42) * p;
        entry.people.position.x = (dx / len) * reach;
        entry.people.position.z = (dz / len) * reach;
        (entry.peopleList || []).forEach((person, i) => {
          person.scale.setScalar(0.92 * (1 - p * 0.65));
          person.position.y = (person.userData.baseY || 0) - p * 0.8;
          person.rotation.x = p * 0.15 * ((i % 2) ? -1 : 1);
        });
      } else {
        entry.people.position.x *= 0.86;
        entry.people.position.z *= 0.86;
        (entry.peopleList || []).forEach((person) => {
          person.scale.setScalar(0.92);
          person.rotation.x *= 0.8;
        });
      }
    }
  }

  /* Expanding ring + rising column + "+N SAFE" tag when a contact is recovered. */
  function spawnRescueFx(s, baseH) {
    const g = new THREE.Group();
    g.position.set(X(s.x), baseH + 1.2, Z(s.y));
    dynamicGroup.add(g);
    const ring = addRing(14, 17.5, GREEN, 0, 0, 0, g, 0.9);
    const beam = mesh(
      new THREE.CylinderGeometry(5, 12, 30, 14, 1, true),
      new THREE.MeshBasicMaterial({
        color: GREEN, transparent: true, opacity: 0.34,
        side: THREE.DoubleSide, depthWrite: false
      }),
      0, 15, 0, g
    );
    const label = makeLabel(`+${s.pax || 1} SAFE`, GREEN);
    label.scale.set(78, 14.6, 1);
    label.position.y = 34;
    g.add(label);
    rescueFx.push({ group: g, ring, beam, label, t: 0 });
  }

  function updateRescueFx(dt) {
    for (let i = rescueFx.length - 1; i >= 0; i--) {
      const f = rescueFx[i];
      f.t += dt;
      const k = Math.min(1, f.t / 1.8);
      f.ring.scale.setScalar(1 + k * 6);
      f.ring.material.opacity = Math.max(0, 0.9 * (1 - k));
      f.beam.material.opacity = Math.max(0, 0.34 * (1 - k));
      f.beam.scale.setScalar(1 + k * 0.7);
      f.label.position.y = 34 + k * 28;
      f.label.material.opacity = Math.max(0, 1 - k);
      if (k >= 1) {
        dynamicGroup.remove(f.group);
        f.group.traverse(o => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            if (o.material.map) o.material.map.dispose();
            o.material.dispose();
          }
        });
        rescueFx.splice(i, 1);
      }
    }
  }

  function createDrone(d) {
    const g = new THREE.Group();
    dynamicGroup.add(g);
    const color = new THREE.Color(d.color);
    const dark = std(0x2b323b, { metalness: 0.55, roughness: 0.4 });
    const bodyMat = std(0x39424d, { metalness: 0.5, roughness: 0.42 });
    const accent = new THREE.MeshLambertMaterial({
      color, emissive: color, emissiveIntensity: 0.55
    });

    box(11, 3, 11, bodyMat, 0, 0, 0, g).castShadow = true;
    box(7, 1.5, 7, accent, 0, 2.1, 0, g);
    mesh(new THREE.SphereGeometry(2.2, 12, 10), std(0x11151a), 0, -2.4, 0, g);

    const rotors = [];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      const arm = box(19, 1, 1.7, dark, Math.cos(a) * 7, 0, Math.sin(a) * 7, g);
      arm.rotation.y = -a;
      const rx = Math.cos(a) * 15;
      const rz = Math.sin(a) * 15;

      const rotor = new THREE.Group();
      rotor.position.set(rx, 1.5, rz);
      g.add(rotor);
      const ring = mesh(new THREE.TorusGeometry(5.3, 0.5, 6, 18), dark, 0, 0, 0, rotor);
      ring.rotation.x = Math.PI / 2;
      const blur = mesh(new THREE.CircleGeometry(5.3, 20), new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.09,
        side: THREE.DoubleSide, depthWrite: false
      }), 0, 0.15, 0, rotor);
      blur.rotation.x = -Math.PI / 2;
      rotors.push(rotor);

      mesh(new THREE.SphereGeometry(1.1, 8, 6), accent, rx, 0.4, rz, g);
    }

    const beam = mesh(
      new THREE.ConeGeometry(44, 54, 32, 1, true),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.055,
        side: THREE.DoubleSide, depthWrite: false
      }),
      0, -30, 0, g
    );

    const ring = addRing(SV.DETECT_R - 3, SV.DETECT_R, color, 0, 0, 0, g, 0.18);

    const label = makeLabel(`${d.short} · ${d.callsign}`, d.color);
    label.scale.set(64, 12, 1);
    label.position.y = 16;
    g.add(label);

    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(20, 8, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hit.userData.droneId = d.id;
    g.add(hit);
    pickables.push(hit);

    const altY = droneTargetAltitude(d);
    const entry = { group: g, rotors, beam, ring, label, altY, phase: Math.random() * 6.28 };
    drones3d.set(d.id, entry);
    return entry;
  }

  /* A planing rescue hull, extruded from a 2D profile. Local +X is the bow
     so it can be aimed with a simple Y rotation from the sim heading. */
  function boatHullGeometry() {
    const s = new THREE.Shape();
    s.moveTo(-10.2, -3.8);
    s.lineTo(4.2, -3.8);
    s.quadraticCurveTo(11.2, -3.3, 13.8, 0);
    s.quadraticCurveTo(11.2, 3.3, 4.2, 3.8);
    s.lineTo(-10.2, 3.8);
    s.lineTo(-12.2, 2.3);
    s.lineTo(-12.2, -2.3);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 3.2, bevelEnabled: true, bevelSize: 0.35,
      bevelThickness: 0.32, bevelSegments: 2, curveSegments: 10
    });
    geo.rotateX(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  function createCrew(c) {
    const g = new THREE.Group();
    dynamicGroup.add(g);
    const accentHex = new THREE.Color(c.color || '#6f8a84').getHex();
    const hullMat = std(C.boat, { roughness: 0.52, metalness: 0.04 });
    const deckMat = std(0xe8ece6, { roughness: 0.72 });
    const trimMat = std(C.boatTrim, { roughness: 0.5, metalness: 0.1 });
    const accentMat = new THREE.MeshLambertMaterial({
      color: accentHex, emissive: accentHex, emissiveIntensity: 0.25
    });
    const redMat = new THREE.MeshLambertMaterial({
      color: C.boatAccent, emissive: C.boatAccent, emissiveIntensity: 0.2
    });
    const glassMat = std(0x2d3d48, { metalness: 0.55, roughness: 0.2 });

    const hull = mesh(boatHullGeometry(), hullMat, 0, 0, 0, g);
    hull.castShadow = true;
    hull.receiveShadow = true;

    // deck, cabin, trim and rescue livery (scaled down for cleaner 3D view)
    box(16.5, 0.6, 7.0, deckMat, -1.1, 3.4, 0, g).receiveShadow = true;
    [-3.8, 3.8].forEach(z => box(15.5, 0.8, 0.26, redMat, -2.2, 1.9, z, g));
    box(16, 0.55, 8.2, trimMat, -1.9, 3.1, 0, g);
    const cabin = box(6.8, 3.2, 5.0, hullMat, -3.4, 5.2, 0, g);
    cabin.castShadow = true;
    box(7.0, 1.3, 5.2, glassMat, -3.4, 5.3, 0, g);
    box(7.4, 0.45, 5.6, trimMat, -3.4, 6.95, 0, g);

    const roofBar = box(2.6, 0.7, 1.0, accentMat, -3.4, 7.5, 0, g);
    roofBar.castShadow = true;

    // bow cleat + rescue ring
    box(1.8, 0.6, 1.0, trimMat, 9.6, 3.7, 0, g);
    const ringLife = mesh(new THREE.TorusGeometry(1.1, 0.35, 6, 16), redMat, -1.2, 4.6, 3.8, g);
    ringLife.rotation.x = Math.PI / 2;

    const crewA = makePerson(0xf59e0b);
    crewA.position.set(4.0, 3.7, 2.2);
    crewA.scale.setScalar(0.52);
    const crewB = makePerson(0xf59e0b);
    crewB.position.set(5.6, 3.7, -1.9);
    crewB.scale.setScalar(0.52);
    g.add(crewA, crewB);

    const ring = addRing(10, 12.5, accentHex, 0, 0.12, 0, g, 0.34);
    const label = makeLabel(c.name, accentHex);
    label.scale.set(54, 10.5, 1);
    label.position.y = 15;
    g.add(label);

    const linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const link = new THREE.Line(linkGeo, new THREE.LineBasicMaterial({
      color: 0x2563eb, transparent: true, opacity: 0.4, depthWrite: false
    }));
    link.visible = false;
    dynamicGroup.add(link);

    // invisible pick volume so clicking a hull locks the chase camera on it
    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(26, 10, 14),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hit.position.y = 4;
    hit.userData.boatId = c.id;
    g.add(hit);
    pickables.push(hit);

    // foam wake sampled from the simulation's wake trail
    const wakeGeo = new THREE.BufferGeometry();
    wakeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(34 * 3), 3));
    wakeGeo.setDrawRange(0, 0);
    const wakeLine = new THREE.Line(wakeGeo, new THREE.LineBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, depthWrite: false
    }));
    dynamicGroup.add(wakeLine);

    const entry = {
      group: g, hull, cabin, ring, label, link, wakeLine,
      accentMat, redMat, accentHex, lastProgress: 0,
      phase: (c.pad.x + c.pad.y) % 6.28, onWater: true
    };
    crews3d.set(c.id, entry);
    return entry;
  }

  function createHazard(h) {
    const g = new THREE.Group();
    g.position.set(X(h.x), 0, Z(h.y));
    dynamicGroup.add(g);
    const color = h.type === 'fire' ? 0xdc2626 : h.type === 'water' ? 0x2563eb : 0xd97706;
    let animate = null;

    if (h.type === 'fire') {
      const flames = [];
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7;
        const flame = mesh(
          new THREE.ConeGeometry(5.5 - i * 0.5, 16 + i * 4, 7),
          new THREE.MeshBasicMaterial({ color: i === 0 ? 0xffb703 : 0xf97316, transparent: true, opacity: 0.72, depthWrite: false }),
          Math.cos(a) * 7, 9 + i * 3, Math.sin(a) * 7, g
        );
        flames.push(flame);
      }
      const light = new THREE.PointLight(0xff7a18, 2.4, 220, 2);
      light.position.y = 20;
      g.add(light);
      animate = (t) => {
        flames.forEach((f, i) => {
          f.scale.y = 1 + Math.sin(t * 7 + i * 2) * 0.2;
          f.material.opacity = 0.55 + Math.sin(t * 9 + i) * 0.16;
        });
        light.intensity = 2.1 + Math.sin(t * 11) * 0.5;
      };
    } else if (h.type === 'water') {
      const rings = [];
      for (let i = 0; i < 3; i++) {
        const ring = addRing(10 + i * 13, 12 + i * 13, color, 0, 4 + i * 0.2, 0, g, 0.26 - i * 0.05);
        rings.push(ring);
      }
      animate = (t) => {
        rings.forEach((r, i) => {
          const s = 1 + Math.sin(t * 1.8 + i * 0.8) * 0.06;
          r.scale.set(s, s, 1);
        });
      };
    } else {
      const rubble = std(0x8d8b82, { roughness: 1 });
      for (let i = 0; i < 7; i++) {
        const r = 3 + (i % 3) * 1.7;
        const b = box(r * 2, r * 1.5, r * 1.8, rubble, (i - 3) * 6, r * 0.75, (i % 2 ? 4 : -4), g);
        b.rotation.y = i * 0.7;
        b.castShadow = true;
      }
      animate = (t) => {
        g.rotation.y = Math.sin(t * 0.18) * 0.01;
      };
    }

    const label = makeLabel(h.label.toUpperCase(), color);
    label.scale.set(74, 13.9, 1);
    label.position.y = 32;
    g.add(label);
    g.visible = false;
    hazards3d.set(h.id, { group: g, animate });
  }

  function createAnimal(a) {
    const g = new THREE.Group();
    g.position.set(X(a.x), 0, Z(a.y));
    dynamicGroup.add(g);
    const color = 0xd97706;
    const fur = {
      dog: 0xc58a52,
      cat: 0xd6d0c6,
      livestock: 0xf0eadf,
      bird: 0x7aa7c7
    }[a.species] || 0xc58a52;
    const mat = std(fur, { roughness: 0.85 });
    const dark = std(0x5a4637, { roughness: 0.9 });
    const accent = std(0xf2c14e, { roughness: 0.7, emissive: 0xf2c14e, emissiveIntensity: 0.08 });

    if (a.species === 'dog') {
      const body = mesh(new THREE.CapsuleGeometry(3.2, 5.5, 4, 8), mat, 0, 5.2, 0, g);
      body.rotation.z = Math.PI / 2; body.castShadow = true;
      mesh(new THREE.SphereGeometry(3.0, 12, 10), mat, 5.2, 7.0, 0, g).castShadow = true;
      mesh(new THREE.SphereGeometry(1.3, 10, 8), dark, 7.8, 6.2, 0, g);
      [[-2.8,-1.8],[-2.8,1.8],[2.2,-1.8],[2.2,1.8]].forEach(([dx,dz]) => mesh(new THREE.CylinderGeometry(.7,.7,4.2,6), dark, dx,2.1,dz,g));
      mesh(new THREE.ConeGeometry(1.1,2.4,6), mat, 4.2, 10.2, -1.4, g).rotation.x = .2;
      mesh(new THREE.ConeGeometry(1.1,2.4,6), mat, 4.2, 10.2, 1.4, g).rotation.x = -.2;
      mesh(new THREE.CylinderGeometry(.35,.5,4.2,6), mat, -5.8, 6.2, 0, g).rotation.z = .9;
    } else if (a.species === 'cat') {
      const body = mesh(new THREE.CapsuleGeometry(2.4, 4.2, 4, 8), mat, 0, 4.4, 0, g);
      body.rotation.z = Math.PI / 2; body.castShadow = true;
      mesh(new THREE.SphereGeometry(2.4, 12, 10), mat, 4.2, 6.0, 0, g).castShadow = true;
      [[-2.2,-1.3],[-2.2,1.3],[1.8,-1.3],[1.8,1.3]].forEach(([dx,dz]) => mesh(new THREE.CylinderGeometry(.55,.55,3.4,6), dark, dx,1.7,dz,g));
      mesh(new THREE.ConeGeometry(.9,2.2,5), mat, 3.4, 8.8, -1.2, g);
      mesh(new THREE.ConeGeometry(.9,2.2,5), mat, 3.4, 8.8, 1.2, g);
      mesh(new THREE.CylinderGeometry(.28,.35,5.2,6), mat, -4.8, 5.2, 0, g).rotation.z = 1.1;
    } else if (a.species === 'livestock') {
      const body = mesh(new THREE.SphereGeometry(5.2, 14, 10), mat, 0, 5.4, 0, g);
      body.scale.set(1.35, .95, .9); body.castShadow = true;
      mesh(new THREE.SphereGeometry(2.8, 12, 10), mat, 6.2, 6.8, 0, g).castShadow = true;
      mesh(new THREE.CapsuleGeometry(1.2,1.2,4,8), dark, 8.4, 5.8, 0, g).rotation.z = Math.PI/2;
      [[-4.2,-2.4],[-4.2,2.4],[3.8,-2.4],[3.8,2.4]].forEach(([dx,dz]) => mesh(new THREE.CylinderGeometry(.9,.9,4.2,6), dark, dx,2.1,dz,g));
      [[5.8,-2.2],[5.8,2.2]].forEach(([dx,dz]) => mesh(new THREE.ConeGeometry(.45,1.8,5), accent, dx,9.2,dz,g));
    } else { // bird
      const body = mesh(new THREE.SphereGeometry(2.8, 12, 10), mat, 0, 5.2, 0, g);
      body.scale.set(1.3,.9,.9); body.castShadow = true;
      mesh(new THREE.SphereGeometry(1.7, 10, 8), mat, 3.2, 6.8, 0, g);
      mesh(new THREE.ConeGeometry(.45,1.8,6), accent, 4.8, 6.4, 0, g).rotation.z = -Math.PI/2;
      box(5.2,.3,2.4, dark, -1.2, 5.4, 2.6, g).rotation.z = .2;
      box(5.2,.3,2.4, dark, -1.2, 5.4, -2.6, g).rotation.z = .2;
      [[-.2,-.6],[-.2,.6]].forEach(([dx,dz]) => mesh(new THREE.CylinderGeometry(.22,.22,2.2,6), accent, dx,1.2,dz,g));
    }

    const ring = addRing(12, 15.5, color, 0, 1.2, 0, g, 0.7);
    const label = makeLabel(a.name.toUpperCase(), color);
    label.scale.set(84, 15.5, 1);
    label.position.y = 24;
    g.add(label);
    g.visible = false;
    animals3d.set(a.id, { group: g, ring, label, color, phase: Math.random() * 6.28 });
  }

  function addFlightPath(d) {
    const pts = [{ x: d.pad.x, y: d.pad.y }, ...d.route].map(p =>
      new THREE.Vector3(X(p.x), 30, Z(p.y))
    );
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
      color: new THREE.Color(d.color), transparent: true, opacity: 0.18, depthWrite: false
    }));
    dynamicGroup.add(line);
  }

  function clearDynamic() {
    if (dynamicGroup) {
      // Materials handed out by std() are cached and reused by the next reset;
      // disposing them here would leave later meshes pointing at a dead
      // material. Only per-object materials are safe to free.
      const shared = new Set(personMaterials.values());
      for (const m of stdCache.values()) shared.add(m);
      dynamicGroup.traverse(o => {
        if (o.geometry && !o.isSprite) o.geometry.dispose();
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        mats.forEach(m => {
          if (!m || shared.has(m)) return;
          if (m.map) m.map.dispose();
          m.dispose();
        });
      });
      scene.remove(dynamicGroup);
    }
    dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);
    pickables = [];
    survivors3d = new Map();
    drones3d = new Map();
    crews3d = new Map();
    hazards3d = new Map();
    animals3d = new Map();
    rescueFx = [];
  }

  /* ---------------- per-frame sync ---------------- */

  function updateDrone(d, dt, i) {
    const e = drones3d.get(d.id);
    if (!e) return;
    const pov = state.mode === 'drone' && (state.droneId === d.id || (!state.droneId && world.drones[0] === d));
    e.group.visible = !pov;

    // Climb over the local skyline, never straight through it. Ascent is
    // quick and deliberate; descent is slower so the drone settles gently.
    const targetAlt = droneTargetAltitude(d);
    const under = buildingClearance(d.x, d.y, 0);
    if (under && e.altY < under + 14) e.altY = under + 14;
    const rate = targetAlt > e.altY ? 7 : 2.4;
    e.altY += (targetAlt - e.altY) * Math.min(1, dt * rate);

    const hover = Math.sin(state.elapsed * 1.4 + e.phase) * 1.7;
    const y = e.altY + hover;
    e.group.position.set(X(d.x), y, Z(d.y));
    e.group.rotation.y = Math.PI / 2 - rad(d.heading || 0);
    e.rotors.forEach((r, k) => { r.rotation.y += dt * (k % 2 ? -38 : 38); });
    e.ring.position.y = -y + 1.45;
    e.ring.material.opacity = 0.13 + Math.sin(state.elapsed * 1.9 + e.phase) * 0.05;
    e.ring.scale.setScalar(1 + Math.sin(state.elapsed * 1.6 + e.phase) * 0.025);
    e.beam.scale.y = (y - 6) / 54;
    e.beam.position.y = -y / 2 - 1;
    e.label.position.y = 17 + Math.sin(state.elapsed * 1.3 + e.phase) * 1.2;
  }

  function updateCrew(c, i) {
    const e = crews3d.get(c.id);
    if (!e) return;
    const onWater = c.onWater !== false;
    const t = state.elapsed;
    const phase = e.phase;

    // float, bob and lean into the swell; local +X is the bow
    const bob = Math.sin(t * 2.1 + phase) * (onWater ? 0.5 : 0.2);
    const baseY = onWater ? 2.3 : 3.0;
    e.group.position.set(X(c.x), baseY + bob, Z(c.y));
    e.group.rotation.y = -rad(c.heading || 0);
    e.group.rotation.z = Math.sin(t * 1.8 + phase) * (onWater ? 0.04 : 0.012);
    e.group.rotation.x = Math.sin(t * 1.3 + phase * 1.7) * (onWater ? 0.022 : 0.008);

    const active = c.state === 'enroute' || c.state === 'recovering';
    const recovering = c.state === 'recovering';
    if (e.accentMat) e.accentMat.emissiveIntensity = active ? 0.5 + Math.abs(Math.sin(t * 5 + i)) * 0.9 : 0.12;
    if (e.redMat) e.redMat.emissiveIntensity = c.state === 'idle' ? 0.08 : 0.2 + Math.abs(Math.sin(t * 3 + i)) * 0.35;

    // Recovery turns the marker green and pulses it; the label reports the
    // extraction progress so the 3D view shows people actually being taken
    // aboard, not just a boat parked at a pin.
    e.ring.material.color.setHex(recovering ? GREEN : e.accentHex);
    e.ring.material.opacity = recovering
      ? 0.55 + Math.abs(Math.sin(t * 6)) * 0.35
      : c.state === 'idle' ? 0.16 : 0.42;
    e.ring.scale.setScalar(recovering
      ? 1 + Math.abs(Math.sin(t * 5)) * 0.18
      : 1 + Math.sin(t * 1.6 + phase) * 0.03);

    if (recovering) {
      const pct = Math.min(100, Math.round((1 - Math.max(0, c.timer) / SV.RECOVER_TIME) * 5) * 20);
      if (pct !== e.lastProgress) {
        e.lastProgress = pct;
        retagLabel(e.label, `${c.name} · ${pct}%`, e.accentHex);
      }
    } else if (e.lastProgress !== 0) {
      e.lastProgress = 0;
      retagLabel(e.label, c.name, e.accentHex);
    }

    // foam trail behind the hull
    const pts = c.wake || [];
    const wakePos = e.wakeLine.geometry.getAttribute('position');
    const n = Math.min(pts.length, 34);
    for (let k = 0; k < n; k++) {
      wakePos.setXYZ(k, X(pts[k].x), 2.42, Z(pts[k].y));
    }
    wakePos.needsUpdate = true;
    e.wakeLine.geometry.setDrawRange(0, n);
    e.wakeLine.material.opacity = (c.speed > 20 && onWater) ? 0.42 : 0;

    const animal = c.job === 'animal' && c.animalTarget ? SV.sim.getAnimal(c.animalTarget) : null;
    const s = c.job !== 'animal' && c.target ? SV.sim.getSurvivor(c.target) : null;
    const linked = (s || animal) && active;
    e.link.visible = !!linked;
    if (linked) {
      const goal = animal || s;
      const pos = e.link.geometry.getAttribute('position');
      pos.setXYZ(0, X(c.x), 6.5, Z(c.y));
      pos.setXYZ(1, X(goal.x), 5.5, Z(goal.y));
      pos.needsUpdate = true;
      e.link.material.color.setHex(recovering ? GREEN : animal ? 0x7c3aed : 0x2563eb);
      e.link.material.opacity = recovering ? 0.55 + Math.abs(Math.sin(t * 6)) * 0.3 : 0.4;
    }
  }

  function syncDynamic(dt, force) {
    for (const s of world.survivors) {
      const e = ensureSurvivor(s);
      syncSurvivor(e, s);
    }
    world.drones.forEach((d, i) => {
      if (!drones3d.has(d.id)) createDrone(d);
      updateDrone(d, dt, i);
    });
    world.crews.forEach((c, i) => {
      if (!crews3d.has(c.id)) createCrew(c);
      updateCrew(c, i);
    });
    world.hazards.forEach(h => {
      const e = hazards3d.get(h.id);
      if (!e) return;
      e.group.visible = !!h.detected;
      if (h.detected && e.animate) e.animate(state.elapsed);
    });
    world.animals.forEach((a, i) => {
      const e = animals3d.get(a.id);
      if (!e) return;
      e.group.visible = !!a.detected;
      if (!a.detected) return;
      const color = a.rescued ? GREEN : a.missed ? 0xdc2626 : 0xd97706;
      e.ring.material.color.setHex(color);
      e.ring.material.opacity = a.rescued ? 0.24 : 0.55;
      const p = 1 + Math.sin(state.elapsed * 2.2 + e.phase) * 0.04;
      e.ring.scale.set(p, p, 1);
      e.group.position.y = Math.sin(state.elapsed * 2 + i) * 0.5;
    });
    updateRescueFx(dt);
  }

  /* ---------------- camera ---------------- */

  function resetCamera() {
    if (!state.orbit) return;
    state.orbit.target.set(0, 4, 0);
    state.orbit.radius = 1480;
    state.orbit.theta = 0.66;
    state.orbit.phi = 0.76;
    state.droneLook.yaw = 0;
    state.droneLook.pitch = -0.42;
    state.droneLook.fov = 58;
    state.boatLook = { yaw: 0, pitch: 0.32, fov: 55 };
    state.cameraSnap = true;
  }

  function setTop() {
    state.orbit.target.set(0, 0, 0);
    state.orbit.radius = 1380;
    state.orbit.theta = 0;
    state.orbit.phi = 0.045;
  }

  function orbitForward() {
    const t = state.orbit.theta;
    return new THREE.Vector3(-Math.sin(t), 0, -Math.cos(t));
  }

  function orbitRight() {
    const t = state.orbit.theta;
    return new THREE.Vector3(Math.cos(t), 0, -Math.sin(t));
  }

  function updateOrbit(dt) {
    const o = state.orbit;
    const k = state.keys;
    const move = o.radius * 0.55 * dt;
    const fwd = orbitForward();
    const right = orbitRight();
    if (k.w || k.arrowup) o.target.addScaledVector(fwd, move);
    if (k.s || k.arrowdown) o.target.addScaledVector(fwd, -move);
    if (k.a || k.arrowleft) o.target.addScaledVector(right, -move);
    if (k.d || k.arrowright) o.target.addScaledVector(right, move);
    o.target.x = clamp(o.target.x, -1500, 1500);
    o.target.z = clamp(o.target.z, -1150, 1150);

    const sp = Math.sin(o.phi);
    camera.position.set(
      o.target.x + o.radius * sp * Math.sin(o.theta),
      o.target.y + o.radius * Math.cos(o.phi),
      o.target.z + o.radius * sp * Math.cos(o.theta)
    );
    camera.fov = 50;
    camera.updateProjectionMatrix();
    camera.lookAt(o.target);
  }

  function currentDrone() {
    if (!world.drones.length) return null;
    return world.drones.find(d => d.id === state.droneId) || world.drones[0];
  }

  function currentBoat() {
    if (!world.crews.length) return null;
    return world.crews.find(c => c.id === state.boatId) || world.crews[0];
  }

  function lerpAngle(a, b, t) {
    let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  function updateDroneCamera(dt) {
    const d = currentDrone();
    if (!d) return;
    const e = drones3d.get(d.id);
    const altY = (e ? e.altY : droneAltitude(d)) + Math.sin(state.elapsed * 1.4 + (e ? e.phase : 0)) * 1.2;
    const pos = new THREE.Vector3(X(d.x), altY - 2.4, Z(d.y));
    const targetYaw = rad(d.heading || 0) + state.droneLook.yaw;
    if (state.cameraSnap) {
      state.smoothYaw = targetYaw;
      state.cameraSnap = false;
      camera.position.copy(pos);
    } else {
      state.smoothYaw = lerpAngle(state.smoothYaw, targetYaw, 1 - Math.exp(-6 * dt));
      camera.position.lerp(pos, 1 - Math.exp(-12 * dt));
    }

    const pitch = state.droneLook.pitch;
    const cosP = Math.cos(pitch);
    const dir = new THREE.Vector3(
      Math.cos(state.smoothYaw) * cosP,
      Math.sin(pitch),
      Math.sin(state.smoothYaw) * cosP
    );
    const look = camera.position.clone().addScaledVector(dir, 220);
    camera.fov = state.droneLook.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(look);
  }

  /* Chase camera: sits astern and above the hull, smoothing both the boat's
     heading and the eye position so tight turns and bobbing swell do not
     snap the view. Drag orbits around the boat, scroll changes FOV. */
  function updateBoatCamera(dt) {
    const c = currentBoat();
    if (!c) return;
    const heading = c.heading || 0;
    const e = crews3d.get(c.id);
    const bob = e ? Math.sin(state.elapsed * 2.1 + e.phase) * 0.3 : 0;
    const snap = state.cameraSnap;
    state.cameraSnap = false;

    if (snap) {
      state.smoothBoatYaw = heading;
    } else {
      state.smoothBoatYaw = lerpAngle(rad(state.smoothBoatYaw), rad(heading), 1 - Math.exp(-3.5 * dt)) * 180 / Math.PI;
    }

    const look = state.boatLook;
    const ang = rad(state.smoothBoatYaw) + look.yaw;
    const dist = 38;
    const horiz = dist * Math.cos(look.pitch);
    const bx = X(c.x);
    const bz = Z(c.y);
    const by = (c.onWater !== false ? 2.3 : 3.0) + bob;

    const pos = new THREE.Vector3(
      bx - Math.cos(ang) * horiz,
      by + 7.5 + dist * Math.sin(look.pitch),
      bz - Math.sin(ang) * horiz
    );
    if (!snap) camera.position.lerp(pos, 1 - Math.exp(-8 * dt));
    else camera.position.copy(pos);
    const ahead = new THREE.Vector3(
      bx + Math.cos(rad(state.smoothBoatYaw)) * 20,
      by + 4.2,
      bz + Math.sin(rad(state.smoothBoatYaw)) * 20
    );
    camera.fov = look.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(ahead);
  }

  function updateCamera(dt) {
    if (state.mode === 'drone') updateDroneCamera(dt);
    else if (state.mode === 'boat') updateBoatCamera(dt);
    else updateOrbit(dt);
  }

  /* ---------------- HUD / UI ---------------- */

  function boatStateLabel(c) {
    if (c.state === 'idle') return 'Moored';
    if (c.state === 'enroute') return c.job === 'animal' ? 'Welfare run' : 'Responding';
    if (c.state === 'recovering') return c.job === 'animal' ? 'Animal recovery' : 'Recovering';
    if (c.state === 'returning') return 'Returning';
    return c.state;
  }

  function boatTargetLabel(c) {
    if (c.state === 'idle') return 'Moored at FOB-7 harbour';
    if (c.state === 'returning') return 'Returning to FOB-7';
    if (c.job === 'animal') {
      const a = c.animalTarget ? SV.sim.getAnimal(c.animalTarget) : null;
      return a ? `${a.name} · ${a.area}` : 'Welfare tasking';
    }
    const s = c.target ? SV.sim.getSurvivor(c.target) : null;
    return s ? `${s.name} · ${s.pax} pax` : 'Awaiting tasking';
  }

  function updateHud() {
    const d = currentDrone();
    const b = currentBoat();

    if (compassEl && camera) {
      let bearing;
      if (state.mode === 'drone' && d) {
        bearing = (((d.heading || 0) + 90) % 360 + 360) % 360;
      } else if (state.mode === 'boat' && b) {
        bearing = (((b.heading || 0) + 90) % 360 + 360) % 360;
      } else {
        const dir = new THREE.Vector3();
        camera.getWorldDirection(dir);
        bearing = ((Math.atan2(dir.x, -dir.z) * 180 / Math.PI) + 360) % 360;
      }
      compassEl.style.transform = `rotate(${-bearing}deg)`;
    }

    if (state.mode === 'boat' && b) {
      const hdg = (((b.heading || 0) + 90) % 360 + 360) % 360;
      const knots = Math.max(0, (b.speed || 0) * 0.115);
      bhName.textContent = b.name;
      bhHdg.textContent = String(Math.round(hdg) % 360).padStart(3, '0') + '°';
      bhSpd.textContent = `${knots.toFixed(1)} kn`;
      bhState.textContent = boatStateLabel(b);
      bhTarget.textContent = boatTargetLabel(b);
      return;
    }

    if (state.mode !== 'drone' || !d) return;
    const hdg = (((d.heading || 0) + 90) % 360 + 360) % 360;
    dhName.textContent = `${d.name} ${d.callsign || ''}`.trim();
    dhAlt.textContent = `${d.alt} m`;
    dhHdg.textContent = String(Math.round(hdg)).padStart(3, '0') + '°';
    dhSpd.textContent = d.speedLabel || `${d.speed} km/h`;
    dhBat.textContent = `${Math.round(d.battery)}%`;
    const cap = d.lastCapture ? SV.sim.getSurvivor(d.lastCapture.survivorId) : null;
    dhLock.textContent = cap ? `LOCK · ${cap.short} · ${cap.pax} PAX` : 'No body-heat lock';
    dhLock.classList.toggle('has', !!cap);
  }

  function syncCamUI() {
    container.dataset.cam = state.mode;
    hudEl.setAttribute('aria-hidden', state.mode === 'drone' ? 'false' : 'true');
    if (boatHudEl) boatHudEl.setAttribute('aria-hidden', state.mode === 'boat' ? 'false' : 'true');
    camModes.querySelectorAll('[data-cam]').forEach(b => {
      const on = b.dataset.cam === state.mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (state.mode === 'drone') {
      hintEl.innerHTML = 'Drag to look <span class="sep">·</span> Scroll to zoom <span class="sep">·</span> Click a drone to switch feed';
    } else if (state.mode === 'boat') {
      hintEl.innerHTML = 'Drag to orbit the hull <span class="sep">·</span> Scroll to zoom <span class="sep">·</span> Pick a boat or crew row to chase';
    } else {
      hintEl.innerHTML = 'Drag to orbit <span class="sep">·</span> Scroll to zoom <span class="sep">·</span> Right-drag to pan <span class="sep">·</span> WASD to move';
    }
  }

  function buildDroneOptions() {
    if (!camDrone) return;
    camDrone.innerHTML = world.drones.map(d =>
      `<option value="${d.id}">${d.short} · ${d.callsign || d.name}</option>`
    ).join('');
    if (state.droneId) camDrone.value = state.droneId;
  }

  function setMode(mode) {
    if (mode !== 'orbit' && mode !== 'drone' && mode !== 'boat' && mode !== 'top') return;
    state.mode = mode;
    state.keys = Object.create(null);
    if (mode === 'top') setTop();
    if (mode === 'drone') {
      state.droneLook = { yaw: 0, pitch: -0.42, fov: 58 };
      state.cameraSnap = true;
      if (!currentDrone()) state.droneId = world.drones[0] ? world.drones[0].id : null;
      if (camDrone && state.droneId) camDrone.value = state.droneId;
    }
    if (mode === 'boat') {
      state.boatLook = { yaw: 0, pitch: 0.32, fov: 55 };
      state.cameraSnap = true;
      if (!currentBoat()) state.boatId = world.crews[0] ? world.crews[0].id : null;
    }
    syncCamUI();
    updateHud();
  }

  function focusDrone(id) {
    state.droneId = id;
    if (camDrone) camDrone.value = id;
    if (state.mode === 'drone') state.cameraSnap = true;
  }

  function focusBoat(id) {
    if (!id) return;
    state.boatId = id;
    setMode('boat');
    state.cameraSnap = true;
  }

  /* ---------------- picking ---------------- */

  function pick(clientX, clientY) {
    if (!camera) return;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const live = pickables.filter(o => o.parent && o.parent.visible);
    const hits = ray.intersectObjects(live, false);
    if (!hits.length) {
      if (state.onPick) state.onPick(null);
      return;
    }
    const data = hits[0].object.userData;
    if (data.survivorId && state.onPick) {
      state.onPick(data.survivorId);
    } else if (data.boatId) {
      focusBoat(data.boatId);
      if (state.onBoatPick) state.onBoatPick(data.boatId);
    } else if (data.droneId) {
      state.droneId = data.droneId;
      if (camDrone) camDrone.value = data.droneId;
      if (state.onDronePick) state.onDronePick(data.droneId);
      setMode('drone');
    }
  }

  /* ---------------- resize / loop ---------------- */

  function resize() {
    if (!renderer || !container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function setActive(active) {
    state.active = !!active && state.available && state.initialized;
    state.perfLast = 0;
    state.perfFrames = 0;
    if (state.active) {
      resize();
      syncDynamic(0, true);
      updateCamera(0);
      state.cameraSnap = true;
      if (renderer) renderer.render(scene, camera);
    }
  }

  /* Keep the frame rate up by nudging the backing-store resolution down when
     frames take too long, and back up again when there is headroom. Called at
     most once per second so it never thrashes. */
  function adaptResolution() {
    const now = performance.now();
    if (!state.perfLast) state.perfLast = now;
    state.perfFrames++;
    const span = now - state.perfLast;
    if (span < 1000) return;
    const avgMs = span / state.perfFrames;
    state.perfLast = now;
    state.perfFrames = 0;

    let scale = state.renderScale;
    if (avgMs > 25 && scale > 0.5) scale = Math.max(0.5, scale - 0.1);
    else if (avgMs < 14 && scale < 1) scale = Math.min(1, scale + 0.05);

    // Still too slow at the resolution floor? Drop the shadow pass entirely.
    // Shadows are the most expensive optional effect here, and a smooth scene
    // beats a pretty slideshow on low-end hardware.
    if (avgMs > 30 && scale <= 0.51 && !state.lowQuality) {
      state.lowQuality = true;
      if (sun) sun.castShadow = false;
      renderer.shadowMap.enabled = false;
    }

    if (Math.abs(scale - state.renderScale) < 0.01) return;
    state.renderScale = scale;
    renderer.setPixelRatio(Math.max(0.5, state.basePixelRatio * scale));
    resize();
  }

  function frame(dt) {
    if (!state.active || !renderer) return;
    const d = Math.min(dt || 0, 0.06);
    state.elapsed += d;
    if (container.clientWidth && container.clientHeight &&
        (renderer.domElement.width !== Math.floor(container.clientWidth * renderer.getPixelRatio()) ||
         renderer.domElement.height !== Math.floor(container.clientHeight * renderer.getPixelRatio()))) {
      resize();
    }

    // The skyline is static; only moving hulls and aircraft need fresh shadows.
    // Re-rendering the shadow map a few times per second is visually identical
    // and removes a full scene pass from most frames.
    state.shadowAcc += d;
    if (state.shadowAcc >= 0.4) {
      state.shadowAcc = 0;
      renderer.shadowMap.needsUpdate = true;
    }

    updateCamera(d);
    syncDynamic(d, false);
    state.waterAcc += d;
    if (state.waterAcc >= 1 / 30) {
      updateWater(state.elapsed);
      state.waterAcc = 0;
    }
    state.hudAcc += d;
    if (state.hudAcc > 0.12) {
      state.hudAcc = 0;
      updateHud();
    }
    renderer.render(scene, camera);
    adaptResolution();
  }

  /* ---------------- events ---------------- */

  function isTyping() {
    const el = document.activeElement;
    const tag = (el && el.tagName) || '';
    return /INPUT|TEXTAREA|SELECT/.test(tag) || (el && el.isContentEditable);
  }

  function bindUI() {
    camModes.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-cam]');
      if (!btn) return;
      setMode(btn.dataset.cam);
    });

    camDrone.addEventListener('change', () => {
      state.droneId = camDrone.value;
      if (state.mode === 'drone') state.cameraSnap = true;
    });

    camReset.addEventListener('click', () => {
      resetCamera();
      if (state.mode === 'top') setTop();
      if (state.mode === 'drone') {
        state.droneLook = { yaw: 0, pitch: -0.42, fov: 58 };
        state.cameraSnap = true;
      }
      if (state.mode === 'boat') {
        state.boatLook = { yaw: 0, pitch: 0.32, fov: 55 };
        state.cameraSnap = true;
      }
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (!state.active || isTyping()) return;
      state.keys[e.key.toLowerCase()] = true;
    });
    window.addEventListener('keyup', (e) => {
      state.keys[e.key.toLowerCase()] = false;
    });
    window.addEventListener('blur', () => { state.keys = Object.create(null); });
  }

  function onPointerDown(e) {
    if (!state.active) return;
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (state.pointers.size === 2) {
      const pts = [...state.pointers.values()];
      state.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      state.dragging = false;
      return;
    }

    state.dragging = true;
    state.moved = false;
    state.panning = e.button === 2 || e.button === 1 || e.shiftKey;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
  }

  function onPointerMove(e) {
    if (!state.active) return;
    const p = state.pointers.get(e.pointerId);
    if (p) { p.x = e.clientX; p.y = e.clientY; }

    if (state.pointers.size === 2) {
      const pts = [...state.pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (state.pinchDist) {
        const f = state.pinchDist / Math.max(1, dist);
        if (state.mode === 'drone') state.droneLook.fov = clamp(state.droneLook.fov * f, 32, 82);
        else if (state.mode === 'boat') state.boatLook.fov = clamp(state.boatLook.fov * f, 32, 82);
        else state.orbit.radius = clamp(state.orbit.radius * f, 120, 3400);
      }
      state.pinchDist = dist;
      return;
    }

    if (!state.dragging) return;
    const dx = e.clientX - state.lastX;
    const dy = e.clientY - state.lastY;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) > 1.5) state.moved = true;

    if (state.mode === 'drone') {
      state.droneLook.yaw -= dx * 0.0035;
      state.droneLook.pitch = clamp(state.droneLook.pitch - dy * 0.0028, -1.12, -0.08);
    } else if (state.mode === 'boat') {
      state.boatLook.yaw -= dx * 0.004;
      state.boatLook.pitch = clamp(state.boatLook.pitch + dy * 0.003, 0.06, 1.15);
    } else if (state.panning) {
      const o = state.orbit;
      const scale = o.radius * 0.0016;
      o.target.addScaledVector(orbitRight(), -dx * scale);
      o.target.addScaledVector(orbitForward(), dy * scale);
      o.target.x = clamp(o.target.x, -1200, 1200);
      o.target.z = clamp(o.target.z, -900, 900);
    } else {
      state.orbit.theta -= dx * 0.005;
      state.orbit.phi = clamp(state.orbit.phi - dy * 0.004, 0.12, 1.45);
    }
  }

  function onPointerUp(e) {
    if (!state.active) return;
    const wasSingle = state.pointers.size === 1;
    state.pointers.delete(e.pointerId);
    if (state.pointers.size < 2) state.pinchDist = 0;
    if (wasSingle && state.dragging && !state.moved && !state.panning) {
      pick(e.clientX, e.clientY);
    }
    if (!wasSingle && state.pointers.size === 1) {
      const p = [...state.pointers.values()][0];
      state.lastX = p.x;
      state.lastY = p.y;
      state.dragging = true;
      state.moved = true;
    } else {
      state.dragging = false;
    }
    state.panning = false;
  }

  function onWheel(e) {
    if (!state.active) return;
    e.preventDefault();
    if (state.mode === 'drone') {
      state.droneLook.fov = clamp(state.droneLook.fov + e.deltaY * 0.025, 32, 82);
    } else if (state.mode === 'boat') {
      state.boatLook.fov = clamp(state.boatLook.fov + e.deltaY * 0.025, 32, 82);
    } else {
      state.orbit.radius = clamp(state.orbit.radius * Math.exp(e.deltaY * 0.0012), 120, 3400);
    }
  }

  /* ---------------- public API ---------------- */

  function init() {
    canvas = document.getElementById('scene3d');
    container = document.getElementById('map3d');
    camModes = document.getElementById('cam-modes');
    camDrone = document.getElementById('cam-drone');
    camReset = document.getElementById('cam-reset');
    hintEl = document.getElementById('scene3d-hint');
    hudEl = document.getElementById('drone-hud');
    compassEl = document.querySelector('.scene3d-compass');
    dhName = document.getElementById('dh-name');
    dhAlt = document.getElementById('dh-alt');
    dhHdg = document.getElementById('dh-hdg');
    dhSpd = document.getElementById('dh-spd');
    dhBat = document.getElementById('dh-bat');
    dhLock = document.getElementById('dh-lock');
    bhName = document.getElementById('bh-name');
    bhHdg = document.getElementById('bh-hdg');
    bhSpd = document.getElementById('bh-spd');
    bhState = document.getElementById('bh-state');
    bhTarget = document.getElementById('bh-target');
    boatHudEl = document.getElementById('boat-hud');

    if (!canvas || !container || !camModes) {
      state.available = false;
      return;
    }

    camera = new THREE.PerspectiveCamera(50, 1, 1, 7000);
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xd3e1e0, 2200, 4800);

    try {
      // MSAA is expensive at high DPI and barely needed when the backing store
      // is already supersampled; keep it only on standard-density displays.
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: (window.devicePixelRatio || 1) < 1.4,
        alpha: true,
        powerPreference: 'high-performance'
      });
    } catch (err) {
      state.available = false;
      return;
    }
    renderer.setClearColor(0x000000, 0);
    state.basePixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    state.renderScale = 1;
    renderer.setPixelRatio(state.basePixelRatio);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Shadows are refreshed on a timer in frame() rather than every frame.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;

    state.orbit = {
      target: new THREE.Vector3(0, 8, 0),
      radius: 1540,
      theta: 0.72,
      phi: 0.8
    };
    personGeo = new THREE.CapsuleGeometry(1.6, 3.8, 3, 8);
    personHeadGeo = new THREE.SphereGeometry(1.8, 10, 8);

    buildLights();
    buildStatic();
    dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);
    bindUI();
    resetCamera();
    syncCamUI();
    resize();
    state.initialized = true;
  }

  function reset() {
    if (!state.initialized || !state.available) return;
    clearDynamic();
    landmarkHeights = new Map(landmarkHeights);
    world.survivors.forEach(s => ensureSurvivor(s));
    world.drones.forEach(d => {
      createDrone(d);
      addFlightPath(d);
    });
    world.crews.forEach(c => createCrew(c));
    world.hazards.forEach(h => createHazard(h));
    world.animals.forEach(a => createAnimal(a));

    if (!world.drones.find(d => d.id === state.droneId)) {
      state.droneId = world.drones[0] ? world.drones[0].id : null;
    }
    buildDroneOptions();
    if (!world.crews.find(c => c.id === state.boatId)) {
      state.boatId = world.crews[0] ? world.crews[0].id : null;
    }
    if (state.mode === 'top') setTop();
    else if (state.mode !== 'drone' && state.mode !== 'boat') resetCamera();
    if (state.mode === 'drone' || state.mode === 'boat') state.cameraSnap = true;
    syncCamUI();
    if (state.active) {
      syncDynamic(0, true);
      updateCamera(0);
      updateHud();
      resize();
    }
  }

  SV.scene3d = {
    init,
    reset,
    frame,
    setActive,
    focusDrone,
    focusBoat,
    setMode,
    get available() { return state.available; },
    get active() { return state.active; },
    get mode() { return state.mode; },
    get stats() {
      if (!renderer) return null;
      const r = renderer.info.render;
      return { calls: r.calls, triangles: r.triangles, scale: state.renderScale, pixelRatio: renderer.getPixelRatio() };
    },
    get onPick() { return state.onPick; },
    set onPick(fn) { state.onPick = fn; },
    get onDronePick() { return state.onDronePick; },
    set onDronePick(fn) { state.onDronePick = fn; },
    get onBoatPick() { return state.onBoatPick; },
    set onBoatPick(fn) { state.onBoatPick = fn; }
  };
})(window.SV);
