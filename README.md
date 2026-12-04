# SAVIOUR

**Autonomous drone response for disaster ops.** A live, map-first mission-control prototype for AI survivor detection and triage.

Three autonomous drones sweep a flooded sector, detect survivors and environmental hazards with thermal/RGB sensors, classify contacts by triage, and dispatch rescue crews to the people who need help first. Civilian reports and uploaded aerial frames feed the same queue.

![SAVIOUR mission control](assets/preview.png)

*Live sweep — critical contacts assigned, rescue teams on scene.*

![SAVIOUR mission complete](assets/preview-complete.png)

*Mission complete — 34 people recovered, 22 people safe.*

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
- **Air fleet** — `SAVIOUR-1 FALCON`, `SAVIOUR-2 KESTREL` and `SAVIOUR-3 OSPREY`, each with live sector, altitude, speed, signal, battery percentage and thermal/RGB sensor state.
- **Sensor feed** — select a drone to view its last body-heat lock in Thermal or RGB, then open the full capture.
- **Capture viewer** — side-by-side thermal body-heat and RGB surroundings frames, plus contact, drone, confidence and rescue-window metadata.
- **Field teams** — two rescue crews with destination, ETA and progress.
- **Tactical map** — flood extent, high ground, river, city blocks, landmark buildings, drone sectors, flight paths, hazards, animal side quests and live units.
- **AI triage queue** — contacts sorted critical → stable → safe, with confidence, assignment status and a live rescue countdown.
- **Rescue windows** — every person contact must be extracted inside a countdown; on-time and overdue recoveries are tracked.
- **Animal rescue side quests** — four optional animal rescues with their own timers. Dispatch the welfare team before the window closes.
- **Activity log** — detections, hazards, dispatch orders, animal rescues and extractions.
- **Detail card** — click any survivor marker or queue row for confidence, people count, ETA, rescue window and a dispatch or capture action.
- **Civilian reports** — a resident report joins the live queue immediately and is placed on the map.
- **Image scan** — drop an RGB/thermal frame, get an on-device CV assessment and add the detected contact.
- **Mission complete** — once every contact is classified and all non-green sites are cleared, with a summary of on-time rescues and animals saved.

---

## Triage protocol

| Tag | Meaning | Response |
|---|---|---|
| 🔴 **Critical** | Immediate danger — flooding, medical need, exposed | AI auto-dispatches the nearest idle crew |
| 🟠 **Stable** | Cut off or exposed, but not immediately life-threatening | Auto-dispatched after the critical phase; can also be sent manually |
| 🟢 **Safe** | Dry ground / high elevation, no extraction needed | Marked safe, removed from rescue workload |

The AI queue always priorities red contacts. Ambers only move once every critical site has been recovered, so the rescue order stays honest.

Each contact also starts a **rescue window** when it is detected — 70 s for critical, 105 s for stable. The queue, detail card, map header and capture viewer all show the live countdown. Recoveries inside the window count as **on time**; a lapsed window marks the contact **overdue** and is reported in the mission summary.

---

## Controls

| Action | How |
|---|---|
| Pause / resume | `Pause` button or `Space` |
| Change speed | `1×` / `2×` / `4×` button |
| Reset mission | reset icon or `R` |
| Inspect a contact | Click a survivor marker or a queue row |
| Inspect a drone | Click a row in **Air fleet** |
| Switch sensor view | **Thermal** / **RGB** chips under the sensor feed |
| Open a capture | **Open capture** in the sensor feed or **Capture** on a contact |
| Dispatch manually | Open an unassigned amber contact and press **Dispatch nearest team** |
| Rescue an animal | Press **Rescue** on a detected side quest |
| Close detail card | `Esc` or click empty map |
| Toggle layers | Flood / Flight paths / Sector grid / Hazards chips |
| Autonomous dispatch | Switch in the left panel |
| Report an emergency | **Report emergency** in the header |
| Scan an aerial frame | **Scan image** in the header |

---

## Suggested 2–3 minute demo

1. **Open on the mission header.** Point out the active mission, simulated clock and the fact that everything is offline.
2. **Explain the sweep.** Three drones launch from FOB-7 and fly lawnmower patterns over sectors A/B/C. Their detection rings reveal contacts as they pass.
3. **Show critical triage.** Sector 4 Apartments and Primary School appear red. Both crews auto-dispatch immediately — open one to show confidence, people count and ETA.
4. **Show safe triage.** The High Ground Camp and Highway Ramp are green. Open one: no extraction, marked safe. This is the prioritisation story.
5. **Keep watching.** New red contacts appear as sectors are swept; crews are reassigned as they return. Ambers wait until the critical phase is clear.
6. **Demonstrate control.** Pause, turn autonomous dispatch off, open a stable contact and dispatch a crew manually. Turn it back on.
7. **Finish fast.** Switch to `4×` and let the mission complete. The overlay reports people recovered, people safe and total mission time.
8. **Show the intake path.** Submit a civilian report or scan a frame; the new contact is triaged and placed on the map like any other.
9. **Reset.** Press reset and offer to run it again.

At `1×` the full sweep resolves in roughly **55–60 seconds**. At `4×` it takes about **14 seconds**.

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
│   │   ├── data.js         # survivors, hazards, report sites, fleet, crews, constants
│   │   ├── terrain.js      # procedural map: roads, city, flood, river, hills
│   │   ├── sim.js          # pure simulation state and AI dispatch logic
│   │   └── app.js          # DOM/SVG rendering, HUD, queue, logs, controls, report + scan
│   ├── fonts/              # locally vendored Inter + JetBrains Mono
│   └── preview.png
└── README.md
```

**Simulation model**

- Each drone follows a generated lawnmower route across its assigned sector.
- A survivor, hazard or animal is detected when a drone comes within its sensor radius.
- Detection logs the contact, stores a thermal/RGB capture on the drone and populates the AI triage queue.
- Every person contact starts a rescue window; the clock counts down until the crew completes the extraction.
- Autonomous dispatch assigns the nearest idle crew to red contacts first; ambers follow after the critical phase.
- Civilian reports and image-scan contacts enter the same queue and compete for the same crews.
- Crews travel to the site, spend a short recovery dwell, then return to base and become available again.
- Animals are a separate side quest: once located, the welfare team can be dispatched before their timer lapses.
- Mission completes when every contact has been classified and every non-green site has been recovered.

**Map**

The map is hand-drawn SVG generated at runtime — no tile server, no network, and full control over the visual language. Coordinates are in a 1600 × 1000 world space, with a fictional floodplain city (`OP. JALPUR · SECTOR 7`).

---

## Notes

- Fictional scenario and coordinates; no real people or locations.
- Designed for laptop/desktop mission-control use (1366×768 and up; best at 1440×900 or larger).
- The centre map uses an aspect-fill crop, so the composition adapts to different screen sizes.
- Background work is simulated; there is no backend, telemetry link or external service.
- Civilian reports and image-scan results are generated locally — uploads never leave the browser.

Built as a hackathon prototype for the question: *how do you get help to the right people fastest when the ground is gone?*
