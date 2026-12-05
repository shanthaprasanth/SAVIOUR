/* SAVIOUR — mission data. Coordinates are map units (2000 × 1250). */
window.SV = window.SV || {};

(function (SV) {
  'use strict';

  SV.WORLD = { w: 2400, h: 1500 };
  SV.BASE = { x: 1760, y: 1320 };
  SV.DETECT_R = 155;
  SV.DRONE_SPEED = 112;
  SV.DRONE_BASE_ALT = 54;     // metres above the city floor before terrain clearance
  SV.DRONE_ALT_SCALE = 0.55;  // converts the fleet's `alt` readout into world height
  SV.CREW_SPEED = 180;
  SV.BOAT_ACCEL = 210;        // units / s² — boats ease up to speed instead of snapping
  SV.BOAT_TURN_RATE = 265;    // degrees / s — limited steering, no instant pivots
  SV.RECOVER_TIME = 3.4;
  SV.ANIMAL_RECOVER_TIME = 4.0;

  /* Seconds a contact stays viable after detection. With the larger sector the
     windows are roomier so the extra distance does not punish good dispatch. */
  SV.RESCUE_WINDOW = { red: 150, amber: 200, green: 0 };
  SV.ANIMAL_WINDOW = 120;

  SV.COLORS = { red: '#d95a4a', amber: '#d89a3a', green: '#4a9a72' };
  SV.TRIAGE_LABEL = { red: 'Critical', amber: 'Stable', green: 'Safe' };
  SV.PRIORITY = { red: 0, amber: 1, green: 2 };

  /* Cartographic palette — kept in one place so the 2D map and the 3D
     city share exactly the same colours. Slightly richer and warmer than a
     pure blueprint: green high ground, blue water and tinted city blocks. */
  SV.MAP = {
    ground: '#edf0e6',
    groundOuter: '#d6dfcd',
    road: '#fbfaf5',
    roadCasing: '#dcded4',
    roadLane: '#e7cf94',
    building: '#e8e2d4',
    buildingEdge: '#bfb9aa',
    hill: '#dcebd2',
    hillEdge: '#b7d0ac',
    tree: '#8fbb83',
    treeDark: '#6f9d66',
    treeWarm: '#b6b56a',
    river: '#6bb7d8',
    riverEdge: '#3f93b8',
    riverDeep: '#4ea6ca',
    flood: '#7fc8e3',
    floodDeep: '#4ea8cc',
    floodEdge: '#3f96bc',
    canal: '#86cce6',
    canalDeep: '#58b2d2',
    canalEdge: '#4298be',
    water3d: '#4eaed2',
    water3dDeep: '#2d86ad',
    landmark: '#dcd5c5',
    landmarkEdge: '#bcb5a4',
    boat: '#f6f6f1',
    boatAccent: '#c2543f',
    boatTrim: '#0f766e',
    base: '#2f7d72',
    grid: '#93a3ad',
    label: '#8f9499',
    labelStrong: '#6f757b'
  };

  /* Building tints shared by the 2D blocks and the 3D facades. Six muted
     city materials keeps the skyline colourful without turning it cartoonish. */
  SV.BUILDING_TINTS = [
    { facade: '#e9e3d4', edge: '#c3bcac', roof: '#cfc9ba' }, // warm limestone
    { facade: '#dfe5dc', edge: '#b7c1b4', roof: '#c1cbc0' }, // sage render
    { facade: '#ecdfd4', edge: '#cbb8a9', roof: '#d5c2b2' }, // pale terracotta
    { facade: '#dce3e8', edge: '#b6c3cb', roof: '#c0cbd2' }, // cool slate
    { facade: '#ece2ca', edge: '#cbbd9c', roof: '#d8cbaa' }, // sand stone
    { facade: '#e5ded7', edge: '#c1b8af', roof: '#cbc2b9' }  // warm grey
  ];

  /* Accent strips used for awnings, signage and rooftop plant so the 3D city
     picks up the same triage red / teal / amber language as the console. */
  SV.BUILDING_ACCENTS = ['#c2543f', '#0f766e', '#d59a3a', '#4a6fa5', '#7a6a9a'];

  /* preset: confirmed by the pre-mission satellite pass */
  SV.SURVIVORS = [
    { id:'s1',  x:700,  y:470, kind:'rect',    w:88, h:60, triage:'red',   pax:3,  name:'Sector 4 Apartments', short:'APT C-12',    area:'Block C-12 · rooftop',        conf:98, sensor:'Thermal + RGB',      preset:true,  by:'SAVIOUR-1',
      note:'Two adults and a child on the roof. Water is at second-floor level and rising about 0.3 m per hour.' },
    { id:'s2',  x:1060, y:640, kind:'rect',    w:96, h:62, triage:'red',   pax:8,  name:'Primary School',      short:'SCHOOL D-4',  area:'Block D-4 · roof',            conf:99, sensor:'Thermal + acoustic', preset:true,  by:'SAVIOUR-2',
      note:'Six children and two teachers trapped on the roof. The stairwell is fully submerged.' },
    { id:'s3',  x:600,  y:860, kind:'rect',    w:78, h:52, triage:'amber', pax:4,  name:'Riverside Market',    short:'MARKET B-8',  area:'Block B-8 · awning',          conf:94, sensor:'RGB + acoustic',      preset:false, by:null,
      note:'Family of four sheltering under the market awning. One diabetic, supplies running low.' },
    { id:'s4',  x:1180, y:330, kind:'tank',    w:0,  h:0,  triage:'green', pax:3,  name:'Water Tower',         short:'WATER TOWER', area:'Block E-2 · platform',        conf:96, sensor:'RGB optics',          preset:false, by:null,
      note:'Three workers on the water-tower platform. Dry and safe; requesting drinking water.' },
    { id:'s5',  x:330,  y:250, kind:'tents',   w:0,  h:0,  triage:'green', pax:12, name:'High Ground Camp',    short:'HIGH GROUND', area:'North ridge · elev 22 m',     conf:99, sensor:'Satellite + report',  preset:true,  by:'SATELLITE',
      note:'Twelve civilians on the north ridge. Dry ground, two days of supplies, no medical needs.' },
    { id:'s6',  x:1310, y:830, kind:'rect',    w:92, h:56, triage:'red',   pax:2,  name:'Bus Depot',           short:'BUS DEPOT',   area:'Block G-9 · roof',            conf:97, sensor:'Thermal',             preset:false, by:null,
      note:'Elderly couple on the depot roof. Insulin is required within four hours.' },
    { id:'s7',  x:1120, y:950, kind:'bridge',  w:0,  h:0,  triage:'amber', pax:1,  name:'Bridge Underpass',    short:'UNDERPASS',   area:'South span · in water',       conf:92, sensor:'Thermal + acoustic',  preset:false, by:null,
      note:'Adult clinging to a bridge pillar. Hypothermia risk; the current is increasing.' },
    { id:'s8',  x:840,  y:930, kind:'rect',    w:86, h:58, triage:'red',   pax:2,  name:'City Clinic',         short:'CLINIC F-5',  area:'Block F-5 · 2nd floor',       conf:98, sensor:'Thermal + acoustic',  preset:false, by:null,
      note:'Patient on oxygen on the second floor. Backup power is failing.' },
    { id:'s9',  x:430,  y:620, kind:'temple',  w:76, h:56, triage:'amber', pax:4,  name:'Temple Steps',        short:'TEMPLE A-6',  area:'Block A-6 · steps',           conf:95, sensor:'RGB optics',          preset:false, by:null,
      note:'Family of four on dry temple steps. No medical need, but cut off by floodwater.' },
    { id:'s10', x:1080, y:860, kind:'canopy',  w:76, h:48, triage:'red',   pax:2,  name:'Petrol Pump',         short:'PETROL PUMP', area:'Block F-7 · canopy',          conf:96, sensor:'Thermal + RGB',       preset:false, by:null,
      note:'Two adults on the fuel-station canopy. Strong current and floating debris below.' },
    { id:'s11', x:1540, y:520, kind:'ramp',    w:0,  h:0,  triage:'green', pax:7,  name:'Highway Ramp',        short:'HIGHWAY RAMP',area:'NH-9 · elevated 8 m',          conf:97, sensor:'RGB + satellite',     preset:true,  by:'SAVIOUR-3',
      note:'Group of seven on the elevated highway ramp. Dry and safe; low on drinking water.' },
    { id:'s12', x:720,  y:300, kind:'tank',    w:0,  h:0,  triage:'amber', pax:1,  name:'Rooftop Tank',        short:'ROOF TANK',   area:'Block B-3 · water tank',      conf:93, sensor:'Thermal',             preset:false, by:null,
      note:'One adult exposed on a rooftop tank. Mild dehydration, stable condition.' },
    { id:'s13', x:1260, y:620, kind:'rect',    w:92, h:58, triage:'red',   pax:5,  name:'Daycare Centre',      short:'DAYCARE E-6', area:'Block E-6 · 1st floor',       conf:99, sensor:'Thermal + acoustic',  preset:false, by:null,
      note:'Three infants and two staff on the first floor. Water is at knee level and still rising.' },
    { id:'s14', x:820,  y:1120, kind:'shed',    w:66, h:46, triage:'amber', pax:2,  name:'Farm Shed',           short:'FARM SHED',   area:'South fields · shed roof',    conf:91, sensor:'RGB optics',          preset:false, by:null,
      note:'Two adults on the shed roof. Dry and stable; no immediate risk.' },
    { id:'s15', x:420,  y:920, kind:'rect',    w:84, h:56, triage:'red',   pax:6,  name:'Community Hall',      short:'HALL A-10',   area:'Block A-10 · first floor',    conf:97, sensor:'Thermal + acoustic',  preset:false, by:null,
      note:'Six residents sheltering on the hall mezzanine. One wheelchair user needs a low-draft approach.' },
    { id:'s16', x:1520, y:900, kind:'rect',    w:70, h:50, triage:'amber', pax:3,  name:'Substation',          short:'SUBSTATION',  area:'Block H-9 · control deck',    conf:93, sensor:'Thermal + RGB',       preset:false, by:null,
      note:'Three technicians on the raised control deck. Equipment is live; approach from the water side.' },
    { id:'s17', x:640,  y:240, kind:'rect',    w:76, h:48, triage:'red',   pax:4,  name:'School Bus',          short:'SCHOOL BUS',  area:'North ring · stranded bus',   conf:96, sensor:'Thermal',             preset:false, by:null,
      note:'Driver and three children stranded on the roof of a school bus. Water still rising.' },
    { id:'s18', x:1180, y:200, kind:'rect',    w:90, h:58, triage:'amber', pax:6,  name:'Elder Care Home',     short:'CARE E-2',    area:'Block E-2 · terrace',         conf:95, sensor:'Thermal + acoustic',  preset:false, by:null,
      note:'Six residents on the terrace with two carers. Stable but running low on medication.' },
    { id:'s19', x:350,  y:930, kind:'rect',    w:82, h:54, triage:'amber', pax:3,  name:'Granary Depot',       short:'GRANARY A-10',area:'Block A-10 · loading deck',   conf:93, sensor:'RGB + thermal',      preset:false, by:null,
      note:'Three workers on the loading deck of the granary. Dry but cut off by the canal overflow.' },
    { id:'s20', x:1630, y:300, kind:'rect',    w:84, h:56, triage:'red',   pax:4,  name:'North Gate Flats',    short:'FLATS C-2',   area:'Block C-2 · north gate',      conf:97, sensor:'Thermal + acoustic', preset:false, by:null,
      note:'Family of four on a north-gate balcony. The stairwell is flooded and the wind is rising.' }
  ];

  SV.HAZARDS = [
    { id:'hz1', x:1180, y:820, type:'fire',       name:'Fuel fire',          label:'Fire',        area:'Block G-9 · fuel depot',   conf:96 },
    { id:'hz2', x:1120, y:420, type:'structural', name:'Structural collapse', label:'Collapse',    area:'Block E-2 · tower block',  conf:93 },
    { id:'hz3', x:1040, y:1060, type:'water',      name:'Fast current',        label:'Deep water',  area:'South span · underpass',   conf:98 },
    { id:'hz4', x:360,  y:340, type:'structural', name:'Landslide risk',      label:'Landslide',   area:'North ridge · slope',      conf:91 },
    { id:'hz5', x:1350, y:500, type:'fire',       name:'Substation fire',     label:'Fire',        area:'NH-9 · east ramp',         conf:94 },
    { id:'hz6', x:700,  y:1080, type:'water',      name:'Overflow channel',    label:'Deep water',  area:'South fields · canal',     conf:97 }
  ];

  SV.REPORT_SITES = [
    { x:620,  y:540, area:'Block B-6 · riverside' },
    { x:760,  y:700, area:'Block C-8 · lane 4' },
    { x:980,  y:520, area:'Block D-3 · school road' },
    { x:1220, y:560, area:'Block E-5 · market' },
    { x:1340, y:980, area:'Block G-10 · depot road' },
    { x:920,  y:1020, area:'Block F-11 · south fields' },
    { x:700,  y:880, area:'Block C-10 · canal' },
    { x:1100, y:740, area:'Block F-6 · clinic lane' },
    { x:520,  y:780, area:'Block B-9 · temple road' },
    { x:1450, y:660, area:'NH-9 · east ramp' },
    { x:420,  y:440, area:'Block A-5 · north bank' },
    { x:1560, y:1040, area:'FOB-7 · harbour road' }
  ];

  /* Air fleet — six drones tile the enlarged sector in a 3 × 2 grid. */
  SV.FLEET = [
    { id:'g1', name:'SAVIOUR-1', callsign:'FALCON',  short:'S1', color:'#5b7c86', alt:48, speed:64, speedLabel:'64 km/h', signal:98, sensors:'Thermal + RGB',
      sector:{ id:'A', x:300, y:150, w:460, h:400 }, pad:{ x:1480, y:1150 }, battery:88 },
    { id:'g2', name:'SAVIOUR-2', callsign:'KESTREL', short:'S2', color:'#7f7a8a', alt:60, speed:60, speedLabel:'60 km/h', signal:96, sensors:'Thermal + RGB',
      sector:{ id:'B', x:780, y:150, w:460, h:400 }, pad:{ x:1520, y:1160 }, battery:93 },
    { id:'g3', name:'SAVIOUR-3', callsign:'OSPREY',  short:'S3', color:'#6a8a7a', alt:55, speed:62, speedLabel:'62 km/h', signal:94, sensors:'Thermal + RGB',
      sector:{ id:'C', x:1260, y:150, w:420, h:400 }, pad:{ x:1560, y:1165 }, battery:81 },
    { id:'g4', name:'SAVIOUR-4', callsign:'HARRIER', short:'S4', color:'#a68a63', alt:52, speed:61, speedLabel:'61 km/h', signal:92, sensors:'Thermal + RGB',
      sector:{ id:'D', x:300, y:560, w:460, h:560 }, pad:{ x:1600, y:1160 }, battery:86 },
    { id:'g5', name:'SAVIOUR-5', callsign:'MERLIN',  short:'S5', color:'#8a7a83', alt:58, speed:59, speedLabel:'59 km/h', signal:95, sensors:'Thermal + RGB',
      sector:{ id:'E', x:780, y:560, w:460, h:560 }, pad:{ x:1640, y:1150 }, battery:90 },
    { id:'g6', name:'SAVIOUR-6', callsign:'PETREL',  short:'S6', color:'#6f8694', alt:56, speed:63, speedLabel:'63 km/h', signal:97, sensors:'Thermal + RGB',
      sector:{ id:'F', x:1260, y:560, w:420, h:560 }, pad:{ x:1680, y:1140 }, battery:84 }
  ];

  /* Evacuation point — all recovered people/animals are routed here. */
  SV.EVACUATION = {
    id:'evac', x: 350, y: 260, name:'Evacuation Shelter', short:'EVAC SHELTER',
    area:'North Ridge Safe Zone · elev 22 m', capacity: 120
  };

  /* Animal welfare side quests — optional rescues with their own countdown. */
  SV.ANIMALS = [
    { id:'an1', x:600,  y:520, species:'dog',       name:'Trapped dog',        area:'Block C-12 · apartment roof', window:100 },
    { id:'an2', x:1120, y:460, species:'cat',       name:'Cat in flooded lane', area:'Block E-3 · school lane',    window:105 },
    { id:'an3', x:980,  y:1090, species:'livestock', name:'Stranded cow',       area:'South fields · barn',        window:115 },
    { id:'an4', x:1300, y:700, species:'bird',      name:'Injured bird',       area:'Block G-8 · fuel depot',     window:95 },
    { id:'an5', x:460,  y:700, species:'dog',       name:'Dog on temple road', area:'Block B-9 · temple steps',   window:100 },
    { id:'an6', x:1540, y:980, species:'cat',       name:'Cat on dock roof',   area:'FOB-7 · harbour sheds',      window:110 },
    { id:'an7', x:760,  y:1020, species:'dog',      name:'Stranded puppy',     area:'Block C-11 · flooded yard',  window:110 },
    { id:'an8', x:1480, y:420,  species:'livestock', name:'Trapped goat',       area:'NH-9 · service road',        window:120 },
    { id:'an9', x:260,  y:520,  species:'bird',      name:'Grounded heron',     area:'Riverside marsh · north bank',window:100 }
  ];

  /* Lifesaver boats — the surface fleet. Four heavy rescue hulls work the
     flooded city for people; two faster welfare launches handle the animal
     side quests. They launch from the FOB-7 harbour. */
  SV.BOATS = [
    { id:'t1', name:'LIFESAVER-01', callsign:'RESCUE',  short:'LB1', role:'rescue',  color:'#5f7f79', pad:{ x:1430, y:1150 }, capacity:12, crew:3, draft:1.1 },
    { id:'t2', name:'LIFESAVER-02', callsign:'RESCUE',  short:'LB2', role:'rescue',  color:'#8a7668', pad:{ x:1490, y:1170 }, capacity:12, crew:3, draft:1.1 },
    { id:'t3', name:'LIFESAVER-03', callsign:'RESCUE',  short:'LB3', role:'rescue',  color:'#6f7f8a', pad:{ x:1550, y:1180 }, capacity:12, crew:3, draft:1.1 },
    { id:'t4', name:'LIFESAVER-04', callsign:'RESCUE',  short:'LB4', role:'rescue',  color:'#8a7a63', pad:{ x:1610, y:1175 }, capacity:12, crew:3, draft:1.1 },
    { id:'t5', name:'GUARDIAN-05',  callsign:'WELFARE', short:'WF5', role:'welfare', color:'#7a7588', pad:{ x:1670, y:1160 }, capacity:5,  crew:2, draft:0.85 },
    { id:'t6', name:'GUARDIAN-06',  callsign:'WELFARE', short:'WF6', role:'welfare', color:'#74857d', pad:{ x:1720, y:1138 }, capacity:5,  crew:2, draft:0.85 }
  ];
  SV.CREWS = SV.BOATS;

  /* Water bodies used by boats and the 3D renderer. Canals are explicit
     corridors carved through the city so there is always a wide, clear lane. */
  SV.WATER = { x: 1000, y: 760, rx: 700, ry: 430 };
  SV.HARBOUR = { x: 1560, y: 1120, rx: 240, ry: 150 };

  SV.CANALS = [
    { x1: 520,  y1: 180,  x2: 520,  y2: 1120, w: 68 },
    { x1: 960,  y1: 150,  x2: 960,  y2: 1140, w: 76 },
    { x1: 1400, y1: 180,  x2: 1400, y2: 1080, w: 64 },
    { x1: 280,  y1: 400,  x2: 1760, y2: 400,  w: 60 },
    { x1: 260,  y1: 760,  x2: 1780, y2: 760,  w: 68 },
    { x1: 300,  y1: 1020, x2: 1700, y2: 1020, w: 60 },
    { x1: 1400, y1: 1020, x2: 1560, y2: 1120, w: 90 },
    { x1: 1760, y1: 400,  x2: 1850, y2: 360,  w: 70 },
    { x1: 1780, y1: 760,  x2: 1850, y2: 720,  w: 80 }
  ];

  const segDistance = (x, y, c) => {
    const dx = c.x2 - c.x1, dy = c.y2 - c.y1;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((x - c.x1) * dx + (y - c.y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - (c.x1 + dx * t), y - (c.y1 + dy * t));
  };

  /* Wider basins where two canals cross. They fill the reflex corners so a
     turning hull stays on water, and they read as natural canal junctions. */
  SV.CANAL_JUNCTIONS = (function () {
    const out = [];
    const segs = SV.CANALS;
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const a = segs[i], b = segs[j];
        const ax = a.x2 - a.x1, ay = a.y2 - a.y1;
        const bx = b.x2 - b.x1, by = b.y2 - b.y1;
        const den = ax * by - ay * bx;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((b.x1 - a.x1) * by - (b.y1 - a.y1) * bx) / den;
        const u = ((b.x1 - a.x1) * ay - (b.y1 - a.y1) * ax) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const x = a.x1 + ax * t;
        const y = a.y1 + ay * t;
        let r = Math.max(a.w, b.w) / 2 + 18;
        let dup = false;
        for (let k = 0; k < out.length; k++) {
          if (Math.hypot(out[k].x - x, out[k].y - y) < 16) { dup = true; break; }
        }
        if (dup) continue;
        out.push({ x, y, r });
      }
    }
    return out;
  })();

  /* Signed distance to the nearest canal edge: negative inside water. */
  SV.canalClearance = function (x, y) {
    let best = Infinity;
    for (let i = 0; i < SV.CANALS.length; i++) {
      const c = SV.CANALS[i];
      const d = segDistance(x, y, c) - c.w / 2;
      if (d < best) best = d;
    }
    for (let i = 0; i < SV.CANAL_JUNCTIONS.length; i++) {
      const j = SV.CANAL_JUNCTIONS[i];
      const d = Math.hypot(x - j.x, y - j.y) - j.r;
      if (d < best) best = d;
    }
    return best;
  };

  SV.onCanal = function (x, y) { return SV.canalClearance(x, y) <= 0; };

  SV.isWaterAt = function (x, y) {
    const w = SV.WATER, h = SV.HARBOUR;
    const inFlood = ((x - w.x) / w.rx) ** 2 + ((y - w.y) / w.ry) ** 2 <= 1.04;
    const inHarbour = h && ((x - h.x) / h.rx) ** 2 + ((y - h.y) / h.ry) ** 2 <= 1.25;
    return !!(inFlood || inHarbour || SV.onCanal(x, y));
  };

  /* Footprint of a rescue site. The boat stops at a clear approach point
     beside the structure instead of driving through it to the marker. */
  SV.siteFootprint = function (s) {
    if (!s) return { w: 0, d: 0 };
    switch (s.kind) {
      case 'rect':
      case 'temple':
      case 'shed':
      case 'canopy':
        return { w: s.w || 0, d: s.h || 0 };
      case 'tank': return { w: 54, d: 54 };
      case 'ramp': return { w: 204, d: 34 };
      case 'bridge': return { w: 160, d: 20 };
      case 'tents': return { w: 92, d: 54 };
      default: return { w: 34, d: 34 };
    }
  };

  /* Static landmarks are obstacles too. The list is shared by the 2D/3D
     builders and the boat navigation grid so everything agrees. */
  SV.SITE_OBSTACLES = SV.SURVIVORS.map(s => {
    const fp = SV.siteFootprint(s);
    return { id: s.id, x: s.x, y: s.y, w: fp.w, h: fp.d };
  });

  /* Deterministic city plan. terrain.js and scene3d.js both use this plan, so
     the towers, the 2D blocks and the boat navigation grid can never drift
     apart. Buildings that would sit in a canal are omitted, which is what
     opens the clear water lanes the boats use. */
  function cityPlan() {
    const mulberry32 = (seed) => () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const rng = mulberry32(0x5A71C0DE);
    const heightRng = mulberry32(0xBEEF77);
    const inEllipse = (x, y, cx, cy, rx, ry) =>
      ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

    const nearLandmark = (x, y) => {
      for (let i = 0; i < SV.SURVIVORS.length; i++) {
        const s = SV.SURVIVORS[i];
        const fp = SV.siteFootprint(s);
        if (Math.abs(x - s.x) < fp.w / 2 + 28 && Math.abs(y - s.y) < fp.d / 2 + 28) return true;
        if (Math.hypot(x - s.x, y - s.y) < 58) return true;
      }
      return false;
    };

    const nearCanal = (x, y, w, d) => {
      for (let i = 0; i < SV.CANALS.length; i++) {
        const c = SV.CANALS[i];
        const len = Math.hypot(c.x2 - c.x1, c.y2 - c.y1);
        const steps = Math.max(2, Math.ceil(len / 16));
        const pad = c.w / 2 + 14;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const px = c.x1 + (c.x2 - c.x1) * t;
          const py = c.y1 + (c.y2 - c.y1) * t;
          if (Math.abs(px - x) < w / 2 + pad && Math.abs(py - y) < d / 2 + pad) return true;
        }
      }
      for (let i = 0; i < SV.CANAL_JUNCTIONS.length; i++) {
        const j = SV.CANAL_JUNCTIONS[i];
        if (Math.hypot(x - j.x, y - j.y) < j.r + Math.max(w, d) / 2 + 14) return true;
      }
      return false;
    };

    const blocked = (x, y, w, d) =>
      x > 1668 ||
      inEllipse(x, y, 330, 250, 250, 190) ||
      inEllipse(x, y, 1560, 1120, 275, 185) ||
      nearLandmark(x, y) ||
      nearCanal(x, y, w, d);

    const out = [];
    for (let gx = 300; gx < 1700; gx += 100) {
      for (let gy = 140; gy < 1140; gy += 100) {
        const cx = gx + 50;
        const cy = gy + 50;
        const w = 46 + rng() * 24;
        const d = 40 + rng() * 22;
        if (blocked(cx, cy, w, d) || rng() < 0.14) continue;
        const detail = rng() < 0.5;
        const dc = Math.hypot(cx - 1000, cy - 640);
        const height = 18 + Math.max(0, 108 - dc * 0.085) + heightRng() * 34;
        out.push({ x: cx, y: cy, w, h: d, height, detail });
      }
    }
    // A few low blocks along the south fields and harbour approach.
    for (let i = 0; i < 18; i++) {
      const x = 380 + rng() * 1180;
      const y = 1020 + rng() * 170;
      const w = 46 + rng() * 18;
      const d = 34 + rng() * 14;
      if (blocked(x, y, w, d) || nearLandmark(x, y)) continue;
      out.push({ x, y, w, h: d, height: 14 + heightRng() * 18, detail: false });
    }
    return out;
  }

  SV.CITY = cityPlan();
})(window.SV);
