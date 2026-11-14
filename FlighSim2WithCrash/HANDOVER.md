# Namor Flight — handover

Browser flight simulator with crash physics. Plain HTML + classic `<script>` files + Three.js r128 (bundled). No build step, no dependencies, no tests. Open `index.html` directly or serve the folder.

This document is for whoever continues the work (written for a fresh Claude session). Read it fully before changing anything.

## 1. Current state

The last committed version is `8224eb4`. On top of it there are **uncommitted changes** in `index.html`, `js/aircraft.js`, `js/aircraft2.js`, `js/crash.js`, `js/fx.js`, `js/main.js`, `js/traffic.js`. They implement one batch of four features (section 3). The game loads without console errors and the smoke tests in section 4 pass. Nothing in this batch has been played by hand.

**First action:** review the diff, then commit it (ask the user first).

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

## 3. What the uncommitted batch adds

1. **Wind.** Menu setting Calm / Breeze / Strong. `updateWind()` in `main.js` builds a steady wind (weaker near the ground) plus gusts and vertical turbulence from a random direction per flight (`P.windFrom`). Physics uses air-relative velocity. The windsock turns and lifts. Smoke drifts with `WIND`.
2. **Reverse thrust and speedbrake.** Hold `Z` on the ground for reverse (`P.rev`), `K` toggles the speedbrake (`P.sb`). Ground spoilers still deploy automatically. Auto-flight uses reverse on rollout.
3. **Flap travel.** `P.flapPos` moves toward `P.flaps`; lift and drag interpolate.
4. **Moving surfaces.** Wings are a fixed front box plus hinged flaps, aileron and a spoiler panel; tails have elevators and a rudder (`model.setSurf(flap, ail, elev, rud, spoil)`). Gear legs swing up (`userData.swing`). This applies to all aircraft, including AI traffic.
5. **Cockpit.** `buildCockpit()` gives a simple interior; `model.setCockpit(on)` shows it and hides the nose part.
6. **Shadows.** One 2048 px sun shadow map follows the aircraft or wreck (`shadowize()`), off at night and in Low graphics, where the old blob shadow is used.
7. **Bloom.** `Post` in `main.js` renders to a multisampled target, extracts brights, blurs at quarter resolution and composites. Strength and threshold follow the night level. Low graphics bypasses it.
8. **Debris.** Debris collides with building boxes (`Wreck.colliders`), can set buildings alight (`wreck.fires`), sinks in water (light fragments float), and splashes.
9. **Crash replay.** A flight recorder (`fr`, last 10 s at 30 Hz) plus per-wreck recording (`wreck.rec`, first 14 s; `wreck.events` for explosions). "Watch replay" or `Enter` on the crash screen plays it at 0.4× with an orbit camera (right mouse to look, wheel to zoom, Space/Esc to skip).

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
function run(id, wind) {
  S.opts.auto = true; S.opts.winter = false; S.opts.tod = 'day'; S.opts.wind = wind; S.applyEnv();
  S.selectAircraft(id); S.restart();
  let t = 0; while (S.mode === 'flying' && S.AP.on && t < 3000) { S._advance(0.5); t += 0.5; }
  return { id, wind, mode: S.mode, t, pos: S.P.pos.toArray().map(Math.round), cause: document.getElementById('crashCause').textContent };
}
JSON.stringify(['a330', 'b747', 'cargo'].map(id => run(id, 'calm')));
```

A pass is `mode: 'flying'`, a position on the runway (|x| < 22, |z| < 1500) and about 450–550 s.

### Verified in this batch

- Page loads with no errors.
- A330 auto-flight completes in Calm and in Strong wind.
- Crash into the apron: debris recorded, building fires started, replay starts, shows the pre-crash flight, and returns to the crash screen on skip.
- Cockpit view shows, with the nose hidden.

### Not verified

- **Auto-flight for the 747 and the cargo plane after this batch** (flap travel and airspeed changes affect them). Run the regression script first.
- Auto-flight in wind for anything but the A330, and in winter with wind.
- Whether surfaces deflect the right way on every aircraft (aileron, elevator, rudder signs), and whether hinge gaps or the spoiler panels look right up close.
- Gear swing direction and whether retracted legs poke out of the fuselage, especially the 747 body gear and the generic nose gear.
- Reverse thrust, speedbrake and flap travel by feel.
- Bloom strength at night and in winter daylight; shadow quality at dusk; frame rate on a real GPU with both on.
- Debris sinking and floating in the sea; replay of a mid-air collision (the other aircraft is back-projected in a straight line before impact).
- Cockpit placement in the 747 and cargo plane.
- Low graphics mode.
- All sound (never heard by the author).

## 5. Known problems

- **Crosswind landing accuracy.** In Strong wind the A330 auto-flight touched down about 45 m right of the centreline (on the grass) and stopped at x = 16. The localiser law in `apUpdate` (`hdgT = clamp(-0.0012 * x - 0.02 * P.vel.x, …)`) has no wind correction or integral term. Fix this before calling wind finished.
- The cockpit is basic and its panel sits behind the HUD overlay.
- The A330 is 58 m long; the real aircraft is 63.7 m.
- AI traffic is kinematic: it never takes off, lands or avoids the player.
- Auto-flight and the tower camera only work at Namor.
- `main.js` is about 1,200 lines in one closure; `window.__sim` test hooks are still exposed.

## 6. Suggested next steps

In order:

1. Commit the current batch after a review.
2. Run the regression script for all three aircraft in Calm, then Strong wind; fix what fails.
3. Fix the crosswind centreline tracking.
4. Visual pass on surfaces, gear and cockpit for each aircraft (screenshots with the orbit camera), then fix signs and clipping.
5. Tune bloom and shadows, and measure frame time (`renderer.info`, `gl.finish()` timing) with them on and off.
6. Remaining ideas the user has seen but not yet asked for: engine failures, bird strike, tyre burst, fuel; altitude call-outs on approach; gamepad support; landing scores and challenges; auto-flight and tower camera for Alg; volume control; finer terrain and ground textures; AI traffic that takes off and lands.

## 7. Working notes

- The user is not a programmer and plays the game; describe changes by what they see and do, not by function names.
- The user's requests have always been feature lists. Each round was: implement, test with scripts in the preview pane, report honestly what was not tested.
- File edits: several files were patched with `sed`, so always `Read` a file before using Edit or Write on it.
- Keep the README in sync with controls and features when they change.
