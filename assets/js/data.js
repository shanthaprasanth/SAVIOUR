/* SAVIOUR — mission data. Coordinates are map units (1600 × 1000). */
window.SV = window.SV || {};

(function (SV) {
  'use strict';

  SV.WORLD = { w: 1600, h: 1000 };
  SV.BASE = { x: 1190, y: 884 };
  SV.DETECT_R = 140;
  SV.DRONE_SPEED = 90;
  SV.CREW_SPEED = 122;
  SV.RECOVER_TIME = 1.8;

  /* Seconds a contact stays viable after detection. Red contacts are the
     tightest; green contacts need no extraction so have no window. */
  SV.RESCUE_WINDOW = { red: 70, amber: 105, green: 0 };
  SV.ANIMAL_WINDOW = 75;

  SV.COLORS = { red: '#dc2626', amber: '#d97706', green: '#059669' };
  SV.TRIAGE_LABEL = { red: 'Critical', amber: 'Stable', green: 'Safe' };
  SV.PRIORITY = { red: 0, amber: 1, green: 2 };

  /* Flat cartographic palette — kept in one place so the map stays consistent. */
  SV.MAP = {
    road: '#ffffff',
    roadLane: '#d8d6cf',
    building: '#e3e2dc',
    buildingEdge: '#d1cfc7',
    hill: '#e4eee1',
    hillEdge: '#cbdac8',
    river: '#d9eaf3',
    riverEdge: '#b3d5e4',
    flood: '#d6e8f5',
    floodDeep: '#c2ddec',
    floodEdge: '#7fb3cc',
    landmark: '#dcdad3',
    landmarkEdge: '#c2c0b7',
    base: '#0f766e',
    grid: '#9aa6b2',
    label: '#8b9098',
    labelStrong: '#6b7280'
  };

  /* preset: confirmed by the pre-mission satellite pass */
  SV.SURVIVORS = [
    { id:'s1',  x:648,  y:402, kind:'rect',    w:88, h:60, triage:'red',   pax:3,  name:'Sector 4 Apartments', short:'APT C-12',    area:'Block C-12 · rooftop',        conf:98, sensor:'Thermal + RGB',      preset:true,  by:'SAVIOUR-1',
      note:'Two adults and a child on the roof. Water is at second-floor level and rising about 0.3 m per hour.' },
    { id:'s2',  x:792,  y:506, kind:'rect',    w:96, h:62, triage:'red',   pax:8,  name:'Primary School',      short:'SCHOOL D-4',  area:'Block D-4 · roof',            conf:99, sensor:'Thermal + acoustic', preset:true,  by:'SAVIOUR-2',
      note:'Six children and two teachers trapped on the roof. The stairwell is fully submerged.' },
    { id:'s3',  x:548,  y:624, kind:'rect',    w:78, h:52, triage:'amber', pax:4,  name:'Riverside Market',    short:'MARKET B-8',  area:'Block B-8 · awning',          conf:94, sensor:'RGB + acoustic',      preset:false, by:null,
      note:'Family of four sheltering under the market awning. One diabetic, supplies running low.' },
    { id:'s4',  x:906,  y:318, kind:'tank',    w:0,  h:0,  triage:'green', pax:3,  name:'Water Tower',         short:'WATER TOWER', area:'Block E-2 · platform',        conf:96, sensor:'RGB optics',          preset:false, by:null,
      note:'Three workers on the water-tower platform. Dry and safe; requesting drinking water.' },
    { id:'s5',  x:380,  y:255, kind:'tents',   w:0,  h:0,  triage:'green', pax:12, name:'High Ground Camp',    short:'HIGH GROUND', area:'North ridge · elev 22 m',     conf:99, sensor:'Satellite + report',  preset:true,  by:'SATELLITE',
      note:'Twelve civilians on the north ridge. Dry ground, two days of supplies, no medical needs.' },
    { id:'s6',  x:1056, y:640, kind:'rect',    w:92, h:56, triage:'red',   pax:2,  name:'Bus Depot',           short:'BUS DEPOT',   area:'Block G-9 · roof',            conf:97, sensor:'Thermal',             preset:false, by:null,
      note:'Elderly couple on the depot roof. Insulin is required within four hours.' },
    { id:'s7',  x:952,  y:798, kind:'bridge',  w:0,  h:0,  triage:'amber', pax:1,  name:'Bridge Underpass',    short:'UNDERPASS',   area:'South span · in water',       conf:92, sensor:'Thermal + acoustic',  preset:false, by:null,
      note:'Adult clinging to a bridge pillar. Hypothermia risk; the current is increasing.' },
    { id:'s8',  x:692,  y:742, kind:'rect',    w:86, h:58, triage:'red',   pax:2,  name:'City Clinic',         short:'CLINIC F-5',  area:'Block F-5 · 2nd floor',       conf:98, sensor:'Thermal + acoustic',  preset:false, by:null,
      note:'Patient on oxygen on the second floor. Backup power is failing.' },
    { id:'s9',  x:462,  y:494, kind:'temple',  w:76, h:56, triage:'amber', pax:4,  name:'Temple Steps',        short:'TEMPLE A-6',  area:'Block A-6 · steps',           conf:95, sensor:'RGB optics',          preset:false, by:null,
      note:'Family of four on dry temple steps. No medical need, but cut off by floodwater.' },
    { id:'s10', x:868,  y:690, kind:'canopy',  w:76, h:48, triage:'red',   pax:2,  name:'Petrol Pump',         short:'PETROL PUMP', area:'Block F-7 · canopy',          conf:96, sensor:'Thermal + RGB',       preset:false, by:null,
      note:'Two adults on the fuel-station canopy. Strong current and floating debris below.' },
    { id:'s11', x:1122, y:438, kind:'ramp',    w:0,  h:0,  triage:'green', pax:7,  name:'Highway Ramp',        short:'HIGHWAY RAMP',area:'NH-9 · elevated 8 m',          conf:97, sensor:'RGB + satellite',     preset:true,  by:'SAVIOUR-3',
      note:'Group of seven on the elevated highway ramp. Dry and safe; low on drinking water.' },
    { id:'s12', x:598,  y:306, kind:'tank',    w:0,  h:0,  triage:'amber', pax:1,  name:'Rooftop Tank',        short:'ROOF TANK',   area:'Block B-3 · water tank',      conf:93, sensor:'Thermal',             preset:false, by:null,
      note:'One adult exposed on a rooftop tank. Mild dehydration, stable condition.' },
    { id:'s13', x:984,  y:540, kind:'rect',    w:92, h:58, triage:'red',   pax:5,  name:'Daycare Centre',      short:'DAYCARE E-6', area:'Block E-6 · 1st floor',       conf:99, sensor:'Thermal + acoustic',  preset:false, by:null,
      note:'Three infants and two staff on the first floor. Water is at knee level and still rising.' },
    { id:'s14', x:748,  y:858, kind:'shed',    w:66, h:46, triage:'amber', pax:2,  name:'Farm Shed',           short:'FARM SHED',   area:'South fields · shed roof',    conf:91, sensor:'RGB optics',          preset:false, by:null,
      note:'Two adults on the shed roof. Dry and stable; no immediate risk.' }
  ];

  SV.HAZARDS = [
    { id:'hz1', x:1010, y:730, type:'fire',       name:'Fuel fire',          label:'Fire',        area:'Block G-9 · fuel depot',   conf:96 },
    { id:'hz2', x:960,  y:350, type:'structural', name:'Structural collapse', label:'Collapse',    area:'Block E-2 · tower block',  conf:93 },
    { id:'hz3', x:900,  y:870, type:'water',      name:'Fast current',        label:'Deep water',  area:'South span · underpass',   conf:98 },
    { id:'hz4', x:380,  y:320, type:'structural', name:'Landslide risk',      label:'Landslide',   area:'North ridge · slope',      conf:91 }
  ];

  SV.REPORT_SITES = [
    { x:520,  y:430, area:'Block B-6 · riverside' },
    { x:640,  y:560, area:'Block C-8 · lane 4' },
    { x:830,  y:420, area:'Block D-3 · school road' },
    { x:1005, y:470, area:'Block E-5 · market' },
    { x:1080, y:760, area:'Block G-10 · depot road' },
    { x:770,  y:820, area:'Block F-11 · south fields' },
    { x:610,  y:700, area:'Block C-10 · canal' },
    { x:900,  y:600, area:'Block F-6 · clinic lane' },
    { x:450,  y:620, area:'Block B-9 · temple road' },
    { x:1160, y:560, area:'NH-9 · east ramp' }
  ];

  SV.FLEET = [
    { id:'g1', name:'SAVIOUR-1', callsign:'FALCON', short:'S1', color:'#2563eb', alt:48, speed:62, speedLabel:'62 km/h', signal:98, sensors:'Thermal + RGB',
      sector:{ id:'A', x:392, y:300, w:340, h:334 }, pad:{ x:1158, y:862 }, battery:86 },
    { id:'g2', name:'SAVIOUR-2', callsign:'KESTREL', short:'S2', color:'#7c3aed', alt:60, speed:58, speedLabel:'58 km/h', signal:96, sensors:'Thermal + RGB',
      sector:{ id:'B', x:756, y:246, w:370, h:312 }, pad:{ x:1190, y:884 }, battery:92 },
    { id:'g3', name:'SAVIOUR-3', callsign:'OSPREY', short:'S3', color:'#0f766e', alt:55, speed:60, speedLabel:'60 km/h', signal:94, sensors:'Thermal + RGB',
      sector:{ id:'C', x:736, y:604, w:344, h:290 }, pad:{ x:1222, y:862 }, battery:79 }
  ];

  /* Animal welfare side quests — optional rescues with their own countdown. */
  SV.ANIMALS = [
    { id:'an1', x:560, y:438, species:'dog',      name:'Trapped dog',        area:'Block C-12 · apartment roof', window:75 },
    { id:'an2', x:902, y:372, species:'cat',      name:'Cat in flooded lane', area:'Block E-3 · school lane',    window:80 },
    { id:'an3', x:824, y:792, species:'livestock', name:'Stranded livestock', area:'South fields · barn',        window:90 },
    { id:'an4', x:1004, y:668, species:'bird',    name:'Grounded bird',      area:'Block G-8 · fuel depot',     window:70 }
  ];

  SV.CREWS = [
    { id:'t1', name:'VAJRA-01', short:'T1', pad:{ x:1160, y:918 } },
    { id:'t2', name:'VAJRA-02', short:'T2', pad:{ x:1222, y:918 } }
  ];
})(window.SV);
