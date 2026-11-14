# Namor Flight — handover

Browser flight simulator with crash physics. Plain HTML + classic `<script>` files + Three.js r128 (bundled). No build step, no dependencies, no tests. Open `index.html` directly or serve the folder.

This document is for whoever continues the work (written for a fresh Claude session). Read it fully before changing anything.

## 1. Current state

The feature batch in section 3 was committed in `f063154`. A follow-up round (section 3a) worked through next steps 2–5: auto-flight regression, crosswind tracking, a visual pass on surfaces/gear/cockpit, and bloom/shadow tuning. The game loads without console errors and the tests in section 4 pass. Nothing has been played by hand.

## 2. Files and architecture

Scripts load in this order and share one global scope (no modules). A `const` at top level in one file is visible in later files, and redeclaring it is an error.

| File | Contents |
| --- | --- |
| `js/three.min.js` | Three.js r128. No `examples/` code is available (no EffectComposer, no BufferGeometryUtils). |
| `js/fx.js` | `Particles` (CPU particle system, Points + ShaderMaterial), `COL` colours, `rnd`, global `WIND`. |
| `js/sound.js` | `Sound`: Web Audio synthesis. Jet and turboprop profiles, distance/cabin/Doppler, fire, booms, speech call-outs. |
| `js/world.js` | Noise, `rawHeight`, `ALG` (auto-placed second airfield), `terrainHeight`, `groundHeight` (= max(terrain, water)), `Terrain` (re-centring mesh + instanced trees + water), `buildSky` (`setEnv(winter, tod)` returns night level 0..1), `buildClouds`. |
| `js/airport.js` | `NIGHT`, `setNightLevel`, `GlowBuilder` (additive light points), `Geo` (merged geometry), facade textures with lit windows, ground textures, `buildAirfield(scene, colliders, O, opt)` used for both airports, `makeVehicle`. |
| `js/aircraft.js` | Shared model helpers (`loftWing`, `bodyGeo`, hinged surfaces, `buildWingHalf`, `buildStabHalf`, `buildFin`, `buildCockpit`, `finishModel`), `buildA330`, `buildCargo`, `AIRCRAFT` configs for a330 and cargo. |
| `js/aircraft2.js` | `glowSprite`, `windowMat`, `buildGeneric(spec)`, `SPEC` for b747/b737/atr72/falcon, `AIRCRAFT.b747`, `AI_TYPES`, `buildAircraftModel(id)`. |
| `js/town.js` | `buildTown` (roads, buildings, cars, street lights), `buildCarPark`. |
| `js/crash.js` | `FragPool`, `Wreck` (rigid-body debris, fire, building hits, water, replay recording). |
| `js/traffic.js` | `Traffic`: gate aircraft, ground vehicles, taxiing plane, six airborne AI planes, `collide`, `crashPlane`, `reset`, `markers`. |
| `js/map.js` | `MapView.draw` (pre-rendered terrain image + overlays). |
| `js/main.js` | Everything else, in one IIFE: scene setup, shadows, bloom (`Post`), environment, state `P`, input, auto-flight (`AP`), physics, crash, replay, menu, HUD, map, camera, render loop, test hooks. |

### Conventions

- Units are metres, seconds, radians. Y is up. **Aircraft nose points to −Z**, right wing is +X.
- North is −Z. Heading ψ: forward vector = (sin ψ, 0, −cos ψ). A model yaw of `rotation.y = −ψ`.
- Namor runway 36/18 lies along Z at x = 0, from z = −1500 to +1500. The player spawns at (0, ride, 1380) heading north. The sea is south (z > ~3700). The terminal is on +X.
- `P` is the player state. **`P.V` is ground speed, `P.A` is airspeed** (they differ once wind is on). Aerodynamics, HUD speed and auto-flight speed logic use `P.A`; steering, braking and "stopped" checks use `P.V`.
- `cfg` is the current aircraft config (`AIRCRAFT[id]`); `cfg.ride` is the resting height of the model origin above ground.
- Models are split into parts (`nose`, `mid`, `aft`, `wingRi/Ro/Li/Lo`, engines). `parts[1]` must be the mid fuselage (the wreck camera follows it). On a crash each part group is re-parented to the scene and simulated; `model.reset()` re-attaches them.
- Options persist in `localStorage` under `namorOpts` (`winter`, `tod`, `wind`, `gfx`, `mouse`, `auto`, `voice`). A stale value can make a test start in winter or at night; set `__sim.opts` explicitly in tests.

## 3. What the wind / surfaces / replay batch added (`f063154`)

1. **Wind.** Menu setting Calm / Breeze / Strong. `updateWind()` in `main.js` builds a steady wind (weaker near the ground) plus gusts and vertical turbulence from a random direction per flight (`P.windFrom`). Physics uses air-relative velocity. The windsock turns and lifts. Smoke drifts with `WIND`.
2. **Reverse thrust and speedbrake.** Hold `Z` on the ground for reverse (`P.rev`), `K` toggles the speedbrake (`P.sb`). Ground spoilers still deploy automatically. Auto-flight uses reverse on rollout.
3. **Flap travel.** `P.flapPos` moves toward `P.flaps`; lift and drag interpolate.
4. **Moving surfaces.** Wings are a fixed front box plus hinged flaps, aileron and a spoiler panel; tails have elevators and a rudder (`model.setSurf(flap, ail, elev, rud, spoil)`). Gear legs swing up (`userData.swing`). This applies to all aircraft, including AI traffic.
5. **Cockpit.** `buildCockpit()` gives a simple interior; `model.setCockpit(on)` shows it and hides the nose part.
6. **Shadows.** One 2048 px sun shadow map follows the aircraft or wreck (`shadowize()`), off at night and in Low graphics, where the old blob shadow is used.
7. **Bloom.** `Post` in `main.js` renders to a multisampled target, extracts brights, blurs at quarter resolution and composites. Strength and threshold follow the night level. Low graphics bypasses it.
8. **Debris.** Debris collides with building boxes (`Wreck.colliders`), can set buildings alight (`wreck.fires`), sinks in water (light fragments float), and splashes.
9. **Crash replay.** A flight recorder (`fr`, last 10 s at 30 Hz) plus per-wreck recording (`wreck.rec`, first 14 s; `wreck.events` for explosions). "Watch replay" or `Enter` on the crash screen plays it at 0.4× with an orbit camera (right mouse to look, wheel to zoom, Space/Esc to skip).

## 3a. Follow-up round (regression, crosswind, visual pass, tuning)

1. **Crosswind localiser.** On final, `apUpdate` steers the *ground track* (`trk = atan2(vel.x, -vel.z)`) toward `trkT = clamp(-0.0016 * x, ±0.6)` and converts the track error into a heading target, so the aircraft crabs into the wind with no steady offset. Final-approach bank gain is 2.0 (limit 0.4 rad). No integral term was needed.
2. **De-crab.** Below 9 m AGL the wings-level law also banks slightly into the drift: `clamp(-vel.x * 0.05 - x * 0.003, ±0.08)`.
3. **Runway steering (`apSteer`).** Adds lateral-speed damping (`-vel.x * 0.08`) and a rudder feed-forward that cancels weathervaning: `-beta * 1.6 / cfg.rudder`, scaled by `(A / vRef)²` so it does not over-steer the nosewheel at low speed (where beta is large because the wind is a big share of the airflow).
4. **747 body gear** now folds forward (`swing = 'x'`) instead of inward; the two body legs used to pass through each other. Rule in `buildGeneric`: legs with `|x| < R` fold forward, wing gear folds inward.
5. **Cockpit clipping.** The camera near plane is 0.6 m. The glareshield and lower panel sat closer than that and were cut away, so the runway showed through a strip at the bottom of the view and the screens were out of view. The front cluster in `buildCockpit` was moved beyond 0.6 m; the screens now show along the bottom edge (partly behind the HUD).
6. **Dusk shadows.** At dusk the sun is ~3° up, so real shadows were invisible and the blob shadow was off. Real shadows now need `skyObj.sunDir.y > 0.12`; otherwise the blob shadow is used.
7. `window.__sim` also exposes `Post` and `sunLight` for render timing.

## 3b. Exterior pass (A330 and 747 looks)

1. **Fuselage sections** (`sectPoint` in `aircraft.js`) can have a taller, narrower upper lobe (`ryT`, `k`). `b747Fn` uses it for the hump, which now grows out of the nose and fairs away ahead of the wing. `bodyGeo` takes `ease` (rings packed toward the nose) and sets normals from the section function, so there is no shading seam at the part joints.
2. **Skin details follow the surface:** `surfDecal` (titles), `doorFrame` (door outlines, merged per part with `mergeGeos`), `finDecal` (logo leaning with the fin taper). The old flat title decals floated up to 0.5 m off the skin.
3. **Wings** have a trailing-edge kink (`kink`, `ext` in the wing spec, see `wingChord`). The inner flap ends at the kink so its hinge line stays straight. The kink must fall on a loft station of the inner wing box (0.3375 = 3/4 of the 0.45 split). The 747 has raked tips and flap-track fairings; wings and stabilisers are light grey.
4. **Engines:** `buildTurbofan` (shared) gives a metal intake lip, core cowl, exhaust plug and an extruded pylon up to the wing.
5. **Liveries:** Finnair has a white fin with a blue "F" and four door pairs; the 747-8F has no cabin windows (freighter), upper-deck windows, a side cargo door and a gold tail logo. The 747 cockpit eye moved to (0, 3.45, −31.5) to sit inside the new hump.
6. To look at a model alone, build it with `buildAircraftModel(id)` into a separate `THREE.Scene` and render it to an overlay canvas with a second `WebGLRenderer`; that was much faster than using the game camera.

Verified: all six models build with no errors, calm auto-flight lands the A330 and 747, a 747 crash breaks apart, 747 cockpit view. Not verified: night look of the new titles (they are now lit like the skin instead of self-lit).

## 4. How to test

There is no Node or Python on this machine. Serve the folder with PowerShell (save as a script and run it in the background):

```powershell
param([string]$Root, [int]$Port = 8770)
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
$l.Start()
$mime = @{ '.html'='text/html'; '.js'='application/javascript'; '.css'='text/css' }
while ($l.IsListening) {
  $c = $l.GetContext()
  $p = $c.Request.Url.LocalPath.TrimStart('/'); if ($p -eq '') { $p = 'index.html' }
  $f = Join-Path $Root $p
  if (Test-Path $f -PathType Leaf) { $b = [System.IO.File]::ReadAllBytes($f); $e = [System.IO.Path]::GetExtension($f)
    $c.Response.ContentType = if ($mime.ContainsKey($e)) { $mime[$e] } else { 'application/octet-stream' }
    $c.Response.Headers.Add('Cache-Control','no-store'); $c.Response.OutputStream.Write($b,0,$b.Length) } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}
```

Opening `file://` in the built-in browser pane gives a static snapshot with no scripts, so always use the server there.

**The preview pane throttles the animation loop to about 5 fps.** Do not wait in real time. Use the test hooks on `window.__sim`:

- `__sim._advance(seconds)` steps controls + physics (or the wreck) without rendering. Call it in small chunks (0.05–0.5 s) in a loop.
- `__sim.P`, `.cfg`, `.mode`, `.AP`, `.opts`, `.wreck`, `.traffic`, `.keys`, `.models`, `.colliders`, `.camera`, `.look`.
- `__sim.startFlight()`, `.restart()`, `.selectAircraft(id)`, `.applyEnv()`, `.setCam(n)`, `.apStart()`, `.crash(cause, inAir)`.
- `restart()` does not hide the menu; `startFlight()` does.
- Console messages persist across reloads in the pane, so an old error can look current. Check `!!window.__sim` after a reload; it is only set if `main.js` ran to the end.
- For screenshots of scenery, teleport `P.pos`, pause with a synthetic `KeyP` keydown, use the orbit camera (`setCam(3)`) and temporarily change `cfg.span` to set the orbit radius. Hide `#hud` if it is in the way.

### Regression script (auto-flight must still land)

```js
const S = __sim;
// windFrom (radians, optional) fixes the wind direction: π/2 = from the east (pure crosswind on runway 36)
function run(id, wind, windFrom, winter) {
  S.opts.auto = true; S.opts.winter = !!winter; S.opts.tod = 'day'; S.opts.wind = wind; S.applyEnv();
  S.selectAircraft(id); S.restart();
  if (windFrom !== undefined) S.P.windFrom = windFrom;
  let t = 0, td = null, tko = 0;
  while (S.mode === 'flying' && S.AP.on && t < 3000) {
    S._advance(0.25); t += 0.25;
    if (S.AP.phase === 'roll' || S.AP.phase === 'rotate') tko = Math.max(tko, Math.abs(S.P.pos.x));
    if (S.AP.phase === 'rollout' && !td) td = S.P.pos.toArray().map(Math.round);
  }
  return { id, wind, mode: S.mode, t, takeoffMaxX: +tko.toFixed(1), touchdown: td, pos: S.P.pos.toArray().map(Math.round), cause: document.getElementById('crashCause').textContent };
}
JSON.stringify(['a330', 'b747', 'cargo'].map(id => run(id, 'calm')));
// then e.g. run('b747', 'strong', Math.PI / 2), run('cargo', 'strong', 3 * Math.PI / 2, true)
```

A pass is `mode: 'flying'`, a position on the runway (|x| < 22, |z| < 1500) and about 450–580 s. The runway is 45 m wide.

Results after section 3a (x in metres from the centreline):

| Case | Take-off max \|x\| | Touchdown x | Stop x |
| --- | --- | --- | --- |
| Calm, all three | 0 | −2 … 0 | −1 … 0 |
| Strong, pure crosswind from E and W, all three | 9 – 13 | −6 … 5 | −8 … 9 |
| Strong head/tail/diagonal, summer and winter; Breeze | 2 – 10 | −4 … 5 | −7 … 6 |

Before 3a, a pure strong crosswind gave touchdown 77–98 m off the centreline and the 747 crashed on the grass.

### Verified

- Page loads with no errors.
- Auto-flight for all three aircraft: Calm, Breeze, Strong from 8 directions, summer and winter (17 runs, all pass).
- Control-surface directions on all six models (3 playable + B737, ATR 72, Falcon), measured numerically: flaps down, right aileron up / left down for roll right, elevators up for pull, rudder to +X for right yaw, spoilers up.
- Gear legs: hidden when fully up, so nothing pokes out at rest. Main legs fold inward, nose and 747 body legs fold forward.
- Cockpit view of all three: eye position looks right, no clipping straight ahead.
- Shadows in daylight; blob shadow at dusk; bloom at night and in winter daylight (the washed-out winter look is the lighting and snow, not bloom); Low graphics.
- Crash (747 hard landing) → replay → skip back to the crash screen.

### Not verified

- **Frame rate on a real GPU.** The preview pane throttles the GPU and timings are very noisy: on this machine (Intel UHD, 1024×768) one render measured 3–6 ms without shadows and 5–60 ms with them, for the same scene. Bloom alone adds almost nothing. The shadow pass draws ~84 casters / ~90k triangles near the runway, mostly instanced trees (2,571 cones) and small instanced window boxes. If shadows prove slow on real hardware, the first things to try are not casting from the tiny instanced boxes, and a 1024 px map.
- Reverse thrust, speedbrake and flap travel by feel.
- Hinge gaps and spoiler panels up close.
- Debris sinking and floating in the sea; replay of a mid-air collision (the other aircraft is back-projected in a straight line before impact).
- All sound (never heard by the author).

## 5. Known problems

- The cockpit is basic. Its screens show along the bottom edge and are partly behind the HUD overlay.
- The A330 is 58 m long; the real aircraft is 63.7 m.
- AI traffic is kinematic: it never takes off, lands or avoids the player.
- Auto-flight and the tower camera only work at Namor.
- `main.js` is about 1,200 lines in one closure; `window.__sim` test hooks are still exposed.

## 6. Suggested next steps

Steps 1–5 of the previous list are done (section 3a). What is left:

1. Have the user play a few flights on their own computer: crosswind landings by hand, reverse thrust and speedbrake, and whether High graphics runs smoothly.
2. Remaining ideas the user has seen but not yet asked for: engine failures, bird strike, tyre burst, fuel; altitude call-outs on approach; gamepad support; landing scores and challenges; auto-flight and tower camera for Alg; volume control; finer terrain and ground textures; AI traffic that takes off and lands.

## 7. Working notes

- The user is not a programmer and plays the game; describe changes by what they see and do, not by function names.
- The user's requests have always been feature lists. Each round was: implement, test with scripts in the preview pane, report honestly what was not tested.
- File edits: several files were patched with `sed`, so always `Read` a file before using Edit or Write on it.
- Keep the README in sync with controls and features when they change.
