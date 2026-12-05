# SAVIOUR

**Autonomous drone response for disaster ops.** A live, map-first mission-control prototype for AI survivor detection and triage.

Six autonomous drones sweep an expanded flood sector, detect survivors and environmental hazards with thermal/RGB sensors, classify contacts by triage, and dispatch a six-boat lifesaver fleet along carved, building-free water channels. Civilian reports and uploaded aerial frames feed the same queue.

![SAVIOUR mission control](assets/preview.png)

*Live sweep — critical contacts assigned, lifesaver boats running the canals.*

![SAVIOUR mission complete](assets/preview-complete.png)

*Mission complete — people and animals recovered, every sector verified.*

---

## Run it

No build step, no dependencies, no API keys.

**Option 1 — double-click**
Open `index.html` in a modern browser. It runs offline.

**Option 2 — local server**
```bash
cd Projects/SAVIOUR
python3 -m http.server 8099
# then open http://localhost:8099
```

Works in current Chrome, Edge, Firefox and Safari. Fonts are vendored locally in `assets/fonts/`.

---

## What's on screen

- **Mission header** — live simulated clock, mission identity, pause, speed, reset, plus **Report emergency** and **Scan image** actions.
- **Air fleet** — six drones (`FALCON`, `KESTREL`, `OSPREY`, `HARRIER`, `MERLIN`, `PETREL`) tiling sectors A–F in a 3 × 2 grid, each with live sector, altitude, speed, signal, battery percentage and thermal/RGB sensor state.
- **Sensor feed** — select a drone to view its last body-heat lock in Thermal or RGB, then open the full capture.
- **Capture viewer** — side-by-side thermal body-heat and RGB surroundings frames, plus contact, drone, confidence and rescue-window metadata.
- **Lifesaver boats** — four rescue hulls `LIFESAVER-01`–`04` plus the `GUARDIAN-05` and `GUARDIAN-06` welfare launches, moored at the FOB-7 harbour with destination, ETA and progress.
- **Tactical map** — flood extent, high ground, river, city blocks, landmark buildings, drone sectors, flight paths, hazards, animal side quests and live units. Switch between the flat **2D map** and a live **3D city** at any time.
- **3D tactical view** — a camera-navigable Three.js reconstruction of the same sector: buildings, drones, lifesaver boats, survivors and hazards, with an orbit camera, a top-down view, a first-person **Drone POV** feed and a **Boat cam** chase view. Drones climb over the local skyline so they never clip through towers. Boats bob on the floodwater, throw a foam wake and turn under limited steering. Click a survivor to open its detail card, click a drone to jump into its camera, or click a hull to lock the chase camera. The 2D map adds scroll-wheel zoom, drag-to-pan and dedicated zoom controls.
- **AI triage queue** — contacts sorted critical → stable → safe, with confidence, assignment status and a live rescue countdown.
- **Rescue windows** — every person contact must be extracted inside a countdown; on-time and overdue recoveries are tracked.
- **Animal rescue side quests** — six optional animal rescues with their own timers. Dispatch a welfare launch before the window closes; it sails to the animal, holds for recovery, then returns to the harbour.
- **Activity log** — detections, hazards, dispatch orders, animal rescues and extractions.
- **Detail card** — click any survivor marker or queue row for confidence, people count, ETA, rescue window and a dispatch or capture action.
- **Civilian reports** — a resident report joins the live queue immediately and is placed on the map.
- **Image scan** — drop an RGB/thermal frame, get an on-device CV assessment and add the detected contact.
- **Mission complete** — once every contact is classified and all non-green sites are cleared, with a summary of on-time rescues and animals saved.

---

## Triage protocol

| Tag | Meaning | Response |
|---|---|---|
| 🔴 **Critical** | Immediate danger — flooding, medical need, exposed | AI auto-dispatches the nearest idle boat |
| 🟠 **Stable** | Cut off or exposed, but not immediately life-threatening | Auto-dispatched after the critical phase; can also be sent manually |
| 🟢 **Safe** | Dry ground / high elevation, no extraction needed | Marked safe, removed from rescue workload |

The AI queue always priorities red contacts. Ambers only move once every critical site has been recovered, so the rescue order stays honest.

Each contact also starts a **rescue window** when it is detected — 70 s for critical, 105 s for stable. The queue, detail card, map header and capture viewer all show the live countdown. Recoveries inside the window count as **on time**; a lapsed window marks the contact **overdue** and is reported in the mission summary.

---

## Controls

| Action | How |
|---|---|
| Switch 2D / 3D map | **2D map** / **3D map** in the map toolbar, or `V` |
| Zoom / pan the 2D map | Scroll to zoom at the cursor, drag to pan, `+` / `−` / reset buttons |
| Orbit the 3D city | Drag on the scene |
| Zoom / pan in 3D | Scroll to zoom, right-drag or `Shift`-drag to pan, `WASD` or arrow keys to move |
| Drone point-of-view | **Drone POV** in the 3D camera bar, or click a drone in the scene |
| Boat chase camera | **Boat cam** in the 3D camera bar, or click a crew row / boat hull |
| Top-down 3D view | **Top** in the 3D camera bar |
| Reset 3D camera | **Reset** in the 3D camera bar |
| Pause / resume | `Pause` button or `Space` |
| Change speed | `1×` / `2×` / `4×` button (starts at `2×`) |
| Reset mission | reset icon or `R` |
| Inspect a contact | Click a survivor marker or a queue row |
| Inspect a drone | Click a row in **Air fleet** |
| Switch sensor view | **Thermal** / **RGB** chips under the sensor feed |
| Open a capture | **Open capture** in the sensor feed or **Capture** on a contact |
| Dispatch manually | Open an unassigned amber contact and press **Dispatch nearest boat** |
| Rescue an animal | Press **Rescue** on a detected side quest |
| Close detail card | `Esc` or click empty map |
| Toggle layers | Flood / Flight paths / Sector grid / Hazards chips |
| Autonomous dispatch | Switch in the left panel |
| Report an emergency | **Report emergency** in the header |
| Scan an aerial frame | **Scan image** in the header |

---

## Suggested demo

1. **Open on the mission header.** Point out the active mission, simulated clock and the fact that everything is offline.
2. **Explain the sweep.** Three drones launch from FOB-7 and fly lawnmower patterns over sectors A/B/C. Their detection rings reveal contacts as they pass.
3. **Switch to 3D.** Press `V` or **3D map**, drag to orbit the city, then hit **Drone POV** to ride a live camera over the floodplain. Click a survivor marker to open its detail card.
4. **Show critical triage.** Sector 4 Apartments and Primary School appear red. Both lifesaver boats auto-dispatch immediately — open one to show confidence, people count and ETA.
5. **Show safe triage.** The High Ground Camp and Highway Ramp are green. Open one: no extraction, marked safe. This is the prioritisation story.
6. **Keep watching.** New red contacts appear as sectors are swept; boats are reassigned as they return. Ambers wait until the critical phase is clear.
7. **Demonstrate control.** Pause, turn autonomous dispatch off, open a stable contact and dispatch a boat manually. Turn it back on.
8. **Finish fast.** Switch to `4×` and let the mission complete. The overlay reports people recovered, people safe and total mission time.
9. **Show the intake path.** Submit a civilian report or scan a frame; the new contact is triaged and placed on the map like any other.
10. **Reset.** Press reset and offer to run it again.

The simulation starts at **2×**. The full sweep resolves in roughly **50–60 simulation seconds**, so a normal run plays out in about **25–30 seconds**; at `4×` it takes under **15 seconds**, and `1×` is still available for a slower walkthrough.

---

## How it works

```
Projects/SAVIOUR/
├── index.html              # layout, top bar, panels, map SVG, overlays
├── assets/
│   ├── css/
│   │   ├── base.css        # theme, top bar, side panels, queue, log
│   │   └── mission.css     # map shell, overlays, markers, completion
│   ├── js/
│   │   ├── data.js         # survivors, hazards, report sites, fleet, crews, shared city plan, constants
│   │   ├── nav.js          # fast A* boat routing: building-aware paths + clear approach points
│   │   ├── terrain.js      # procedural map: roads, city, flood, river, hills
│   │   ├── sim.js          # pure simulation state and AI dispatch logic
│   │   ├── scene3d.js      # Three.js city, orbit/top/drone-POV/boat-chase cameras, 3D picking
│   │   └── app.js          # DOM/SVG rendering, HUD, queue, logs, controls, report + scan
│   ├── vendor/
│   │   └── three.min.js    # vendored Three.js r149 (no CDN at runtime)
│   ├── fonts/              # locally vendored Inter + JetBrains Mono
│   └── preview.png
└── README.md
```

**Simulation model**

- Each drone follows a generated lawnmower route across its assigned sector.
- A survivor, hazard or animal is detected when a drone comes within its sensor radius.
- Detection logs the contact, stores a thermal/RGB capture on the drone and populates the AI triage queue.
- Every person contact starts a rescue window; the clock counts down until the boat completes the extraction.
- Autonomous dispatch assigns the nearest idle boat to red contacts first; ambers follow after the critical phase.
- Civilian reports and image-scan contacts enter the same queue and compete for the same boats.
- Boats plan a building-aware A* route to a clear approach point beside the site, follow it under turn-limited steering, spend a short recovery dwell (survivors visibly board the hull in 3D), then return to the harbour and become available again. Routes are cached per trip, so pathfinding never runs every frame.
- Animals are a separate side quest: once located, the welfare boat can be dispatched before their timer lapses.
- Mission completes when every contact has been classified and every non-green site has been recovered.

**Map**

The map is hand-drawn SVG generated at runtime — no tile server, no network, and full control over the visual language. Coordinates are in a 2000 × 1250 world space, with a fictional floodplain city (`OP. JALPUR · SECTOR 7`). Wide canals are carved through the city and kept clear of buildings, so the boats always have a visible water lane to follow.

**3D view**

The 3D scene is a second rendering of the same `SV.world` state, not a separate simulation. `scene3d.js` reads the same survivors, drones, crews, hazards and animals every frame. Its towers, the 2D blocks and the boat navigation grid all come from the single deterministic `SV.CITY` plan in `data.js`, so the three views can never drift apart. Three.js is vendored locally in `assets/vendor/`, so the 3D view also works fully offline.

- **Orbit** — drag to rotate, scroll to zoom, right-drag / `Shift`-drag to pan, `WASD` to glide across the city.
- **Top** — a near-orthographic overhead view for sector orientation.
- **Drone POV** — ride the selected drone's camera with heading, altitude, speed and battery readouts, plus a live lock readout for its last body-heat capture. Use the **Feed** selector or click a drone to change aircraft.
- **Boat cam** — a smoothed chase camera astern of the selected hull, with heading, speed, tasking and recovery state. Drag to orbit, scroll to zoom, or click another hull / crew row to switch boats.
- Click any survivor marker to open the same detail card used by the 2D map.

The city is built lazily the first time you open **3D map**, so the flat mission console starts instantly. Static buildings are baked into a handful of merged meshes and the renderer adapts its resolution (and, on very slow GPUs, drops shadows) to hold a smooth frame rate. The 2D map and side panels keep updating at a reduced cadence while the 3D view is running, so simulation state stays in sync without competing for frame time.

---

## Notes

- Fictional scenario and coordinates; no real people or locations.
- The 3D view vendors [Three.js](https://threejs.org/) r149 under the MIT licence in `assets/vendor/three.min.js`; no CDN or network request is made at runtime.
- Designed for laptop/desktop mission-control use (1366×768 and up; best at 1440×900 or larger).
- The centre map uses an aspect-fill crop, so the composition adapts to different screen sizes.
- Background work is simulated; there is no backend, telemetry link or external service.
- Civilian reports and image-scan results are generated locally — uploads never leave the browser.

Built as a hackathon prototype for the question: *how do you get help to the right people fastest when the ground is gone?*
