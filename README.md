# GravityWorks — Physics Sandbox

[![Bounty](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![Rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/arrahman13/physics-sandbox-01/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![Reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/arrahman13/physics-sandbox-01/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)

A complete 2D physics sandbox game for the make.fun bounty
[best-physics-sandbox-game-20261129-0300](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300):
build towers, cars and domino rallies, then smash them, blow them up, or
launch them with rockets. Runs fully offline in a desktop browser from
static files — no network requests, no CDN, no build step.

## Play

Open `index.html` in any modern browser. The world is already alive: a
tower, a swinging wrecking ball, a rocket car and a domino row.

- **Mouse:** click to spawn the selected tool · drag to grab and fling bodies
- **Build tools (1–8):** Block · Beam · Ball · Wheel · Rocket · TNT · Rocket Car · Domino row
- **Tools:** Grab · Erase · Pause (Space) · Clear (C) · Reset scene (R) · Gravity (G / slider)
- **Demo scenes:** Playground · Tower Smash · Rocket Car · Domino Rally · Bridge Test

## Engine

Vanilla JavaScript, written from scratch (`game.js`): verlet
position-based dynamics — point masses + distance constraints, 2 substeps ×
10 solver iterations per frame, spatial-hash collision, ground friction,
motorised wheels, rocket thrust with fuel, TNT explosions with screen shake,
domino topple detection and scoring. See `dossier.md` for the full write-up.

## Screenshots

Rendered from the real game with headless Chromium (1280×720):

| Shot | Scene |
| --- | --- |
| `screenshots/hero-playground.png` | Playground — everything moving at once |
| `screenshots/tower-collapse.png` | Tower Smash — wrecking ball mid-collapse |
| `screenshots/rocket-car.png` | Rocket Car — airborne over the ramp |
| `screenshots/domino-rally.png` | Domino Rally — chain reaction rolling |
| `screenshots/bridge-test.png` | Bridge Test — 10-ton ball hits the bridge |

## Files

- `index.html` — page, toolbar, HUD (entrypoint)
- `game.js` — the physics engine + game (single file, zero dependencies)
- `dossier.md` — engine, controls, scenes, verification notes
- `screenshots/` — 5 proof screenshots from headless Chromium

## License

MIT — see `LICENSE`.
