# Namor Flight

Browser flight simulator with crash physics. Fly a Finnair Airbus A330-300, an Atlas Air Boeing 747-8F or a Namor Air Cargo NC-4 from Namor International. Weather and time of day are selectable. There is live air and ground traffic, a second airport (Alg International) on the far side of the mountains, a moving map and an auto-flight mode.

## Run

Open `index.html` in Chrome, Edge or Firefox. No server or install is needed, since Three.js is bundled in `js/`. Click START FLIGHT first, because browsers only allow sound after a click.

## Menu options

- **Weather:** Summer or Winter (press `T` in flight). In winter the world is snowy, snow falls, braking and steering grip are reduced, and the engines blast snow behind them.
- **Time of day:** Day, Dusk or Night (press `N` in flight). Night has stars and a moon, lit windows (random), street lights and moving car headlights in the town, a lit terminal, tower and hangars, runway, taxiway and approach lights, apron floodlights, lit cabin windows and nav-light glows on aircraft, and a landing-light pool ahead of your aircraft.
- **Wind:** Calm, Breeze or Strong, from a random direction each flight, with gusts and some turbulence. The windsock beside the runway shows it, and the HUD shows direction and speed.
- **Graphics:** High (sun shadows and a glow around lights and fire) or Low (faster, for weak computers).
- **Auto-flight:** automatic takeoff, climb, left-hand circuit, ILS-style approach, landing and stop. In a crosswind it points the nose into the wind to stay on the centreline, straightens up just before touchdown, and uses reverse thrust on the landing roll. Press `X` to switch it on or off in flight, or touch the stick keys to take over. `C` picks the camera during auto-flight (Cinematic auto, Chase, Cockpit, Tower, Orbit).
- **Mouse control:** the pointer's offset from the screen centre works as the stick. Press `O` to toggle it in flight. The pointer is a crosshair during flight.
- **Voice call-outs:** "V one" and "Rotate".

## Controls

| Key | Action |
| --- | --- |
| W / S | Pitch down / up |
| A / D | Roll (also steers the nosewheel at low speed) |
| Q / E or ←/→ | Rudder / nosewheel |
| ↑ / ↓, Shift, mouse wheel, 1–9 | Throttle |
| Space / B | Wheel brake / parking brake |
| G | Landing gear |
| F / V | Flaps down / up (the flaps move slowly) |
| Hold Z | Reverse thrust (on the ground) |
| K | Speedbrake / spoilers out / in |
| X / O | Auto-flight / mouse yoke |
| T / N | Summer-winter / day-dusk-night |
| Hold right mouse button | Look around in the current view (springs back on release) |
| C | Camera: chase / cockpit / control tower / orbit |
| M | Map: mini-map → large map → off |
| Y | Flight assist (fly-by-wire) on/off. Off means manual flying, where stalls are possible |
| , . | Pitch trim (manual mode) |
| P / R / Esc / H | Pause / restart / menu / help |

## Aircraft and traffic

- **Playable:** A330-300 (Finnair), 747-8F (Atlas Air), NC-4 Hauler (Namor Air Cargo). All are built to real-world scale.
- **Gates:** a B737, an A330, an ATR 72, a 747 and a Falcon 900 are parked at Namor's gates and stands, with jet bridges, fuel and catering trucks, belt loaders, ground power and fire trucks.
- **Moving vehicles:** baggage trains and an apron bus move around the apron.
- **Taxiing aircraft:** every start or restart puts an ATR 72, B737 or Falcon on the parallel taxiway.
- **Air traffic:** six aircraft fly routes over the valley, the sea and the mountains between Namor and Alg. All of them are shown on the map.
- **Collisions:** hit any aircraft, flying or parked, and both of you burn and fall apart.

## Instruments

- The airspeed tape works like the one in Microsoft Flight Simulator:
  - red/black barber pole below the stall speed, amber just above it, green normal range;
  - a red limit above the flap and gear speed limits;
  - cyan **1**, **R** and **2** bugs for V1, rotate and V2 while taking off, recalculated for the current flap setting;
  - a trend vector, and the speed box turns green once you pass rotate speed.
- The altitude tape has a terrain band and a vertical-speed arrow.
- The map shows the coastline, terrain and both airports, with you, the air traffic (cyan) and taxiing aircraft (orange). Your trail is drawn on it too.

## Sound

- A330 and 747: layered turbofan with fan whine, roar and buzz-saw, plus a strong bass layer (sub-rumble, chest tone and a low shelf).
- Cargo plane: turboprop sound.
- Loudness follows the distance between camera and aircraft. The cockpit view is muffled with more wind noise, and distant views are filtered, with Doppler on fly-bys. Explosions and the crash fire are scaled by distance too.

## Crash physics

- The aircraft splits into parts (nose, fuselage, tail, wings in inner and outer halves, engines), and each part becomes its own rigid body.
- Hundreds of small fragments are flung out: skin panels, ribs, seats, luggage or cargo crates, tyres and shards. Every hard impact sheds more, and some pieces burn.
- Fuel-carrying parts explode on impact, with scorch marks, smoke and fire.
- Crashes happen when you:
  - land too hard, or sideways;
  - land gear-up too steeply;
  - hit the ground, a mountain, the sea or a building;
  - collide with another aircraft;
  - tear the wings off with too many g;
  - fly far over the maximum speed.
- A gentle gear-up belly landing is survivable.
- Debris bounces off buildings and can set them on fire. Heavy pieces sink in the sea, light ones float.
- **Replay:** press Enter or "Watch replay" on the crash screen to see the last seconds before the crash and the break-up in slow motion. Hold the right mouse button to look around, use the wheel to zoom, and press Space or Esc to skip.
