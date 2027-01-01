# Eraser Shove

**Six Inks. One desk. Last eraser standing.**

A fast, browser-based school-desk party game built around the six **Ink** mascot characters. Pick one Ink, face five rivals on a giant school desk, and try to be the last eraser left on top as the desk shrinks.

Play **solo vs five Ink bots** or **Play with Friends** in an online room for up to six humans (one unique Ink each). Empty Ink seats become bots when the host starts.

The main menu also shows live **match counters** (total matches played, split into solo and play-with-friends), and scrolling down once flips to a full-screen **Creators & Feedback** page (lime feedback links + dark RRGZO / Anurag credits).

The browser game is zero-build and dependency-free at runtime: plain HTML, CSS, Canvas 2D, and Web Audio. Online play and match counters need the project’s small Node.js service (`ws` is the only production dependency).

---

## Play

### 1. Online desks (Node service, recommended for the full game)

Requirements: **Node.js 18+**.

```powershell
cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"
npm install
npm start
```

Then open:

```text
http://127.0.0.1:8000/
```

- `npm start` serves the static game, the WebSocket endpoint `/ws` and the match-counter API on the same origin (default port **8000**, bind `0.0.0.0`).
- Set `PORT` to change the port, e.g. PowerShell: `$env:PORT=8080; npm start`.
- Health check for hosting: `GET /health` → `200 {"ok":true}`.
- Match counters: `GET /api/stats` → `{ ok, total, solo, friends, updatedAt }`. Production servers persist to `data/stats.json` (override with `ERASER_STATS_FILE`); test-mode servers keep counters in memory.
- From the main menu use **Play with Friends → Create Room**, share the 4-character room code (or the `?desk=ABCD` link), and up to 5 friends can join with **Join Room**. Solo play works on the same server without joining a room.

> This is a **single Node service** with in-memory rooms. Host it on a normal Node host (local machine, Render, Railway, Fly.io, etc.). Do **not** deploy multiplayer as a Vercel static/serverless app: WebSockets and the room loop need a long-running Node process.

> If Windows PowerShell blocks `npm.ps1` with an execution-policy error, use `npm.cmd start` / `npm.cmd test` (or run `cmd /c npm start`) instead.

### 2. Solo only (no Node needed)

Any static file server works for solo vs bots:

```powershell
cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"
python -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000/`. The **Play with Friends** section will explain that the room server is unreachable if this static server has no `/ws`; solo remains fully playable. Match counters and the credits page still render, but counters stay at 0 because `/api/stats` is not available on a static-only server.

> Serve from the `eraser-shove` folder itself (the workspace root holds a different project). Do not double-click `index.html` for the intended look: Chrome blocks local font files over `file://`.

No build step, no bundler, no CDN, and no external network requests at runtime (the only network calls are your own same-origin static files and `/ws`).

---

## Play with Friends (online rooms) — how it works

- From the main menu, use **Play with Friends** (below Pick your Ink and Start match).
  - **Create Room** generates a collision-checked 4-character code using an unambiguous alphabet (no `0/O/1/I`) and opens the Room Lobby. Your selected Ink from the main picker is requested if it is free; otherwise the server assigns the first free Ink and tells you why.
  - **Join Room** accepts a code case-insensitively, or open a shared URL such as `?desk=ABCD` with the code pre-filled.
- Each room has six Ink seats: Lime, Cyan, Orange, Pink, Violet, Yellow. Inks are unique — once another player holds one, that seat is disabled for you. Players are identified by their Ink name (no custom display names).
- Seat cards show the Ink sprite, name, and tags: **YOU**, **HOST**, **PLAYER**, or **OPEN / BOT** for empty seats that will become bots.
- The host can start with **1–6 humans**. All six Inks always compete; empty seats are controlled by bots using the same shared simulation.
- The host may switch the whole room **Back to Room Lobby** after a round, or start a **Rematch** immediately with the same humans and refilled bots.
- A non-host sees **“Waiting for host to start…”** in the lobby and **“Waiting for host…” / “Leave Room”** on the results screen.
- Copy Code uses a polite live region to confirm success. The address bar updates to `?desk=CODE` while you are in a room. (URL parameter, element IDs and server protocol names still use `desk` internally for backwards compatibility.)
- Every finished online round (initial match or rematch) is counted server-side as a **Play with friends** match when the authoritative simulation reaches `roundEnd`.

**Server-authoritative:** clients send only a movement vector and a monotonic dash sequence. The server owns positions, collisions, dashes/cooldowns, desk shrinking, pickups, power-ups, eliminations, KO credit, placements and the winner. The client renders authoritative snapshots (20–30 Hz) with about 100 ms of interpolation for remote erasers and never simulates a kill or pickup locally during online play.

**Disconnects:** in the Desk Lobby the player is removed, their Ink freed, and the host role migrates to the earliest-joined remaining human; empty rooms are destroyed. Mid-match, that player’s seat immediately becomes a bot (six erasers remain) and host migration happens if needed. There is **no mid-match rejoin in v1** — a dropped client sees a “Connection lost” alert and returns to the main lobby.

**Rooms live in memory** (no accounts, chat, matchmaking or room persistence). Match counters are the only persisted state (`data/stats.json`). One Node process, no external services.

---

## Main menu, credits page & match counters

The main menu is a two-page vertical scroller (`#menuScroll`, height = viewport − top bar):

- **Page 1 — Main menu**
  - **Left column:** `eraser-shove.onrender.com` pill above the big **Eraser Shove.** title, tagline, description, control guide, and the **Total matches played** card (big all-time total + `Solo vs 5 bots` and `Play with friends` counts).
  - **Right column, top to bottom:** **Pick your Ink** (6 compact Ink frames) → **Start match as Lime** (lime button + `Solo vs 5 Ink bots · One match ≈ 1:30–2:00`) → **Play with Friends** (Up to 6 players, **Create Room** / 4-character code field / **Join Room**, room-code hint).
  - Removed from the old lobby: the “Final Bell · Stage 1 · The Qualifier” kicker, the “Final Bell presents” header line, the “Final Bell” tab-title suffix, and the entire “Meet Coach Ink” turnaround video card.
- **Page 2 — Creators & Feedback** (one scroll down, one scroll up)
  - **Left half (lime):** three stacked link buttons — **Add your ideas in game** (`https://www.rrr.com`), **Report Bug** (`https://www.sss.com`), **Review / Feedback** (`https://www.ggg.com`). These three URLs are placeholders; replace them when the real forms exist.
  - **Right half (dark board):** **RRGZO** in Bowlby One with clickable **@rrgzo** (`https://www.instagram.com/rrgzo`), then **Special thanks to**, then **Anurag** in the same display size with clickable `anuragr3k.vercel.app` (`https://anuragr3k.vercel.app`).
  - All five links open in a new tab with `rel="noopener"`.

**Scrolling:** when both pages fit the viewport, `#menuScroll` gets `.is-snappable` (`scroll-snap-type: y mandatory`, `scroll-snap-stop: always`). A single mouse-wheel notch is handled by `game.js` (preventDefault + one smooth page scroll, 550 ms lock), so one scroll down lands on page 2 and one scroll up returns to page 1; extra wheel events in the same direction do nothing. Touch uses native one-page snap; `PageDown` / `PageUp` / `Home` / `End` page the menu when focus is not in a text field; the bottom hint (`#creditsJumpBtn`) is a real button that jumps to page 2. On short viewports where page 1 does not fit (e.g. phone landscape), `.is-snappable` is not applied and the menu scrolls normally, with page 2 flowing below page 1. The document itself never scrolls in the lobby (scroll container only).

**Match counters**
- `GET /api/stats` → `{ ok: true, total, solo, friends, updatedAt }` (`Cache-Control: no-store`).
- `POST /api/stats/record` with `{ "mode": "solo" | "friends" }` increments one counter and returns the updated stats (400 on invalid mode/JSON, 413 above 2 KB, 405 on wrong method).
- **Solo:** `game.js` calls `recordSoloMatch()` once when the round reaches `roundEnd` (guarded by `soloMatchRecorded`, reset in `startMatch()`), then updates the menu numbers immediately.
- **Play with friends:** `server.js` counts the match server-side the first time the room simulation reaches `roundEnd` (`room.statsCounted`, reset on every start/rematch), so it is authoritative and never double-counted.
- **Persistence:** production mode loads/saves `data/stats.json` atomically (tmp + rename); set `ERASER_STATS_FILE` to override the path. Test-mode servers (`ERASER_TEST=1` / `NODE_ENV=test`) keep counters in memory unless `statsFile` is passed to `createDeskServer()`. `data/` is never served statically and is git-ignored.
- **Static fallback:** if `/api/stats` is unavailable, the menu keeps showing 0s and solo play still works.
- **Note:** solo counts are reported by the client (a friendly, non-competitive counter — not cheat-proof). On Render’s free plan the filesystem is ephemeral, so counters reset when the instance restarts/sleeps; attach a persistent disk (paid) and point `ERASER_STATS_FILE` at it to keep counts across deploys.

---

## Controls

| Platform | Move | Dash |
|---|---|---|
| Desktop | `W A S D` or Arrow keys | `Space` |
| Phone / tablet | Left on-screen joystick | Big `DASH` button |

In the lobby, click/tap an Ink card to select it. In the Desk Lobby, seat cards are normal buttons: `Tab` to one and `Enter`/`Space` to switch to a free Ink. The 4-character code field submits with `Enter`.

- Ink choice is cosmetic — everyone has the same base speed, dash, and shove power.
- Dash cooldown is shown by the ring around your eraser and by the `DASH` button progress ring on touch. With **Spare Spring** active, a second ring appears and two charge pips appear on the `DASH` button.
- **Pickups need no button:** roll over a ringed stationery pickup to collect it automatically.
- On-screen touch controls appear automatically on touch-first devices. In an online match `YOU` and the roster mark your Ink.

---

## How to Play

1. **Move** your eraser around the desk.
2. **Dash** into rivals to shove them. A dashing eraser hits much harder than a gliding one.
3. If an eraser’s center is pushed past the desk edge, it drops out.
4. Every few seconds the desk shrinks inside the **dashed line**. If you are outside the new edge when it closes, you drop out too.
5. **Grab stationery pickups** for a temporary edge. They land with a marker, are collected automatically on contact, and disappear after 12 seconds. Only two are on the desk at once, and the same type never appears twice.
6. The last eraser on the desk wins. A full round takes about **1:45** (at least 1:30, capped near 1:50 by the forced collapse).

Online, the same six Inks can be split between humans and bots. Empty seats become bots at the host’s start; the server runs the synchronized 3–2–1–GO countdown.

### Power-ups

| Pickup | Plate colour | Effect | Duration | Notes |
|---|---|---|---|---|
| **Turbo Tip** | Amber | Next dash is **+30% faster** and its dash shove bonus is **×1.5**. | 1 charge | Applies to the next dash even if a Spare Spring charge pays for it. Boosted dashes get an amber-white comet trail. Re-picking keeps the charge at 1. |
| **Spare Spring** | Cyan | **Two dash charges** instead of one. | 6 s | Each dash spends a charge and starts the normal 1.3 s cooldown; the cooldown restores one charge at a time. On expiry the max returns to 1 and excess charges are removed. |
| **Big Rubber** | Pink | Collision radius and eraser/Ink visuals **×1.35**; outgoing knockback **×1.4** (including the dash bonus); incoming knockback **×0.75**; normal movement **12% slower**. | 9 s | Dash bursts are not slowed. |
| **Glue Stick** | Green | Each dash start drops a **glue patch** (radius 46 px, lasts 6 s). Rivals standing on it move **35% slower**, lingering 1.2 s after leaving. | 8 s | Max 3 active patches per player (oldest is evicted first). The owner is immune; patches do not stack; dashes are not slowed. Patches are clipped to the desk and vanish when the desk shrinks past their centre. |
| **Correction Tape** | Indigo | Saves your next fall: snaps you to the nearest point inside the desk (~12 px margin), cancels outward speed with a slight inward nudge, and grants 0.55 s of edge grace. | 1 charge | **Only eligible to spawn after the first desk shrink.** Works against shoves and shrink cut-offs; a saved fall causes no elimination, KO or placement change. Re-picking keeps the charge at 1. |

- You hold **one timed buff** (Spare Spring, Big Rubber or Glue Stick) at a time: a different buff replaces the old one, and re-picking the same buff refreshes its full duration without stacking.
- **Turbo Tip** and **Correction Tape** are separate charges that coexist with the timed buff and with each other.
- Your **power-up strip** under the roster shows the active timed buff with its remaining seconds and meter, plus any held Turbo Tip or Correction Tape charge.
- **Bots follow exactly the same pickup, movement, dash, collision and edge rules** — they divert to safe pickups when not in danger, path around rival glue patches, and use Turbo/Spring through their normal dash decisions. In online play they are the same simulation code the server uses for humans.

### Match details

- **Six students per match:** solo is you + five bots; online is 1–6 humans with bots filling every empty Ink.
- **Eraser Shove stage:** a last-one-standing desk battle where the desk shrinks over time.
- **Desk pacing:** the desk starts at 446 × 274 px (logical canvas 1000 × 640), first shrinks at 13 s, then gaps ease from 7.6 s down to 2 s. The forced-collapse shrink lands at ~109 s, so normal rounds end between roughly 1:30 and 1:50.
- **Win condition:** exactly one winner is guaranteed. If two erasers go over the edge in the same tick, the one furthest past the edge drops first, leaving one survivor.
- **KO credit:** the last rival to bump you within 3.5 seconds gets credit for your fall. A Correction Tape save clears that credit — nobody is eliminated.
- **Kill feed:** top-left of the arena shows who shoved whom, pickup grabs, tape saves and human buff expiries; eliminated students stay visible in the roster as crossed-out chips.
- **Final standings:** 1st through 6th are recorded and shown in the results card.
- **Rematch / back to lobby:** solo **Rematch** restarts with the same Ink and clears every pickup, patch, buff, charge and HUD entry; solo **Change Ink** returns to the lobby. Online the host’s **Rematch** starts a new synchronized match for everyone; **Back to Desk Lobby** returns the room to seat selection; a non-host can **Leave Desk**.

---

## Characters

The six playable Inks were created from the supplied character turnaround and variation sheet. The transparent game sprites live in `assets/characters/`.

| Ink | Role | Accent | Chest icon |
|---|---|---|---|
| **Lime** | Team Captain | `#ccff00` | Lightning bolt |
| **Cyan** | Tech Whiz | `#19e3ff` | Rocket |
| **Orange** | Sports Ace | `#ff8a1f` | Flame |
| **Pink** | Art Club | `#ff5ca8` | Paintbrush |
| **Violet** | Strategist | `#9b6cff` | Open book |
| **Yellow** | Class Clown | `#ffe14a` | Paper plane |

### Character assets

- `assets/characters/*.png` — transparent cut-outs of the six Inks from the supplied variation sheet (clean alpha matte, neutralized lime fringe, enclosed background gap between legs removed).
- `assets/video/ink-turnaround.mp4` — the supplied Coach Ink turnaround loop (legacy asset; the lobby “Meet Coach Ink” card was removed, so the video is no longer loaded or referenced by the page).
- `assets/video/ink-turnaround-poster.jpg` — poster frame for the legacy turnaround video (unused).
- `assets/reference/ink-reference.jpg` — the original Ink reference image.
- `assets/fonts/bowlby-one-latin.woff2`, `assets/fonts/dm-sans-latin.woff2` — local copies of the Bowlby One and DM Sans fonts from Google Fonts (SIL Open Font License).

The game does **not** load the video or anything from a CDN.

---

## Screens

### Main menu (page 1)
- Full-height first page of `#menuScroll`. **Left column:** website pill (`eraser-shove.onrender.com`), big title, tagline, description, control guide, and the **Total matches played** card (total + solo / play-with-friends split).
- **Right column:** **Pick your Ink** (6 Ink frames; online the selected Ink is requested when you create/join if free) → **Start match as `<Ink>`** (lime) + `Solo vs 5 Ink bots · One match ≈ 1:30–2:00` → **Play with Friends** (Up to 6 players, **Create Room**, 4-character code field, **Join Room**, room-code hint).
- Scroll-down hint button at the bottom jumps to page 2.
- Two decorative words (`AnuragR3k` and `RRGZO`) live in a dedicated, additive, `aria-hidden` lobby-background layer on page 1 only. They are white, low-opacity, non-interactive, non-focusable, non-selectable and never appear in the Room Lobby, game screen, or canvas. The existing green grid and lime disc layers are unchanged; the words were repositioned to open areas of the new layout.

### Creators & Feedback (page 2)
- Lime left half with three stacked feedback link buttons; dark board right half with the creator credits (RRGZO / @rrgzo and Anurag / anuragr3k.vercel.app). See “Main menu, credits page & match counters” above.
- On phones the two halves stack vertically (feedback on top, credits below); on desktop and tablets they are side by side.

### Room Lobby
- Large room code, **Copy Code** (with a polite live confirmation) and **Leave Room**.
- Shareable `?desk=CODE` link.
- Six Ink seats in a responsive grid (6 across on desktop/short landscape, 3 across on tablets, 2 × 3 on phones) with YOU/HOST/PLAYER/OPEN+BOT tags. Free seats are selectable; taken seats are disabled and announce “unavailable”.
- Host: enabled **Start Match** and a note that empty seats become bots. Non-host: disabled Start Match and **“Waiting for host to start…”**.

### Game screen
- **Top bar:** timer, shrinking-desk status with countdown bar, and the number of students still alive.
- **Roster:** all six students as chips with avatar, name, role, and KO count. `YOU` marks the local Ink (solo or online). Eliminated students are crossed out.
- **Power-up strip:** compact row under the roster for the local player only. It appears when you hold something and shows the timed buff with remaining seconds + meter, a Turbo Tip charge, and a Correction Tape charge — each with an inline SVG icon (no emoji) and an accessible label. It sits in normal flow, so it never covers the roster, arena, joystick or DASH button.
- **Arena:** 1000 × 640 logical canvas scaled responsively; the desk is drawn with a wooden frame, laminate top, doodles, and a shrinking safe-zone outline. Pickups are drawn on the desk **beneath** the players: a dashed landing marker during the 0.8 s telegraph, then a bobbing coloured ring/plate with a stationery icon. Glue patches are glossy puddles clipped to the desk top. All character sprites and erasers are rendered in 2.5D on the canvas.
- **World-space effect visuals:** Turbo Tip adds a lit bolt on the eraser tip and an amber-white comet trail on the boosted dash; Spare Spring draws a second charge ring around the eraser; Big Rubber scales the eraser and Ink ×1.35 with a pink aura and heavier outline; Glue Stick adds a green sticky base under the eraser while active; Correction Tape draws a dashed tape halo while charged and a white snap flash when it saves a fall; glued rivals show a green sticky tint at their feet.
- **Countdown:** 3 → 2 → 1 → GO! with escalating synth beeps, synchronized by the server online.
- **Kill feed:** short messages for each elimination, pickup grab, tape save and human buff expiry (top-left of the arena). It is also the polite live region that announces these to screen readers.
- **Result overlay:** champion spotlight, KO count, survival time, placement, full standings, confetti, and the correct solo/host/non-host actions. The local player’s standings row is highlighted.

The result overlay and How to Play dialog are proper modal dialogs and can be dismissed or operated by keyboard. `Escape` closes How to Play.

---

## Project Structure

```text
eraser-shove/
├ index.html            # Menu scroller (main menu + credits page), Room Lobby, HUD/stage, overlays, how-to
├ styles.css            # Design system, menu/credits layout, lobby words layer, room UI, responsive rules
├ sim.js                # Shared simulation (browser global + Node CommonJS); no DOM/UI
├ game.js               # Browser client: canvas, input, audio, HUD, menu scroll/stats, solo + online netcode
├ server.js             # Node static server + WebSocket /ws + rooms + /api/stats + stats persistence (uses ws)
├ package.json          # npm start / npm test; only production dependency: ws
├ package-lock.json
├ render.yaml           # optional Render.com Blueprint (single Node web service)
├ .gitignore            # node_modules/, data/, .env, logs, test caches
├ data/stats.json       # created at runtime by production servers (git-ignored)
├ assets/
│   ├── characters/     # lime.png, cyan.png, orange.png, pink.png, violet.png, yellow.png
│   ├── fonts/          # Bowlby One + DM Sans woff2
│   ├── reference/      # original Ink reference
│   └── video/          # legacy Ink turnaround loop + poster (no longer loaded by the page)
├ tests/
│   ├── cdp_client.py      # minimal Chrome DevTools Protocol client
│   ├── e2e_cdp.py         # solo + menu/credits/stats smoke suite (21 checks)
│   ├── powerups_e2e.py    # pickups / power-ups / pacing / HUD (12 checks)
│   ├── multiplayer_e2e.py # two-tab Play with Friends browser suite (6 checks)
│   ├── decor_e2e.py       # lobby background-word + unchanged-background checks (3 checks)
│   ├── node/sim.test.js   # shared simulation tests (node:test)
│   ├── node/room.test.js  # room/protocol/server tests (node:test, real WebSockets)
│   ├── node/stats.test.js # match-counter API, persistence, online counting (node:test)
│   └── README.md          # test setup, coverage and notes
├ HANDOFF.md            # full developer handoff: architecture, protocol, constants, gotchas
└ README.md
```

`sim.js` is the only gameplay source of truth; `game.js` and `server.js` both load it (browser global `EraserSim`, Node `require`).

---

## Technical Notes

- **Shared simulation:** `sim.js` owns all rules — players, human inputs, dashes/charges, power-ups, bots, physics/collisions, desk schedule, pickups/telegraphs, glue patches, falls, Correction Tape saves, eliminations, KO credit, placements, endgame pressure, winner, match timer, countdown and one-shot events. It has no DOM, canvas, audio, storage or UI code.
- **Deterministic RNG:** every gameplay random choice (bot personality/targeting, pickup type/position, seeds) goes through an injectable seeded RNG, so Node tests are reproducible. Production rooms use fresh cryptographic seeds (test-mode servers use a deterministic sequence).
- **Fixed steps:** server ticks at 60 Hz with a fixed-step accumulator; solo uses the same `advance(dt)` fixed-step path. Snapshots are broadcast at 25 Hz.
- **Snapshots:** serializable state for the match timer/countdown, desk dimensions/shrink state/next shrink, pickups/telegraphs, glue patches, alive count, winner, placements, and each player’s Ink/controller, position/velocity/angle, dash cooldown/time/charges, radius, timed buff/time, Turbo/Tape charges, KOs, alive/placement. One-shot `events` (dash, dust, impacts, pickups, buff expiry, glue drops, tape saves, eliminations, finish, countdown beeps/GO, shrink warnings) are delivered once to drive client audio/feed/particles.
- **Netcode:** JSON over WebSocket, protocol version `v:1`; `create`, `join`, `selectInk`, `start`, `rematch`, `toLobby`, `leave`, `input` (movement vector + monotonic dash sequence), and test-only `test`. Rooms issue 25 Hz `state` messages with `{ epoch, seq, snapshot, events }`. Clients reject stale/duplicate seqs, reset on a new epoch, interpolate remote players ~100 ms behind, lightly smooth the local render position from the newest authoritative state, and never send positions or outcomes.
- **Server safety:** path-traversal-safe static files (originals only, no `node_modules`/`tests`/`server.js`/`package*.json`), `GET /health`, message size cap 4 KB, per-connection token-bucket rate limiting, input validation, WebSocket ping/pong heartbeat cleanup, host migration, and empty-room destruction.
- **Canvas:** fixed 1000 × 640 logical coordinates with device-pixel-ratio backing store (capped at 2×) for crisp rendering.
- **Physics:** equal-mass circle collisions using each player’s **current radius** (base 31 px, Big Rubber 41.85 px) with a dash impulse bonus. A dash sets velocity for 0.22 s, then normal steering resumes; cooldown is 1.3 s. Two players at exactly the same spot separate along a fixed axis.
- **Desk shrink:** timed world events with a 2.4 s warning phase, animated shrink, and a dashed preview of the next safe zone. Bigger starting desk (446 × 274 half-extents) and factor 0.90 give 28 useful shrinks; the first shrink is at 13 s and the last at ~109 s.
- **Pickup spawning:** only during `playing`. First drop at 4.0 s after GO, then one every 6–7.5 s. Max 2 uncollected pickups; 12 s lifetime including the 0.8 s telegraph; rerolls/skips types already on the desk, and excludes Correction Tape until the desk has shrunk at least once. Spawn points use the same safe-half logic as the bots (including upcoming shrink warnings), keep a 52 px usable margin and stay ≥ 70 px from every living player (up to 30 placement attempts, then skip). Pickups outside the desk (minus 2 px inset) are deleted immediately after each desk update.
- **Power-up rules:** one timed buff slot (6 s Spring / 9 s Rubber / 8 s Glue; replace or refresh, never stack), separate Turbo Tip and Correction Tape charges (each caps at 1). Dash charges are spent from `dashCharges`; the 1.3 s cooldown restores one charge at a time. Glue patches are capped at 3 per player, slow rivals to 65% normal movement with a 1.2 s linger and never stack, and are clipped/removed with the desk. Correction Tape resolves inside `checkFalls()` before elimination and uses the upcoming shrink size during a shrink.
- **Bots:** steering toward the nearest/edge-exposed rival, orbiting at close range, retreat steering toward the upcoming safe zone, and gated dash decisions (edge advantage or a neutral attack when both are comfortably inside; extra urge when ≤ 3 remain). Bots divert to safe, reachable pickups only when not in edge danger (`urgency === 0`), never chase pickups that will expire before they arrive, and bend around rival glue patches when a safe alternate heading exists. They use the same pickup, movement, dash, collision and edge rules as humans.
- **Audio:** all sound effects are synthesized on the fly with Web Audio (oscillators + filtered noise): click/select, countdown, dash, bump, fall, warn, shrink, win, plus distinct pickup, glue drop, tape snap and buff-expiry cues. The mute preference is stored in `localStorage`; audio fails silently if unavailable.
- **Persistence:** selected Ink and mute setting are kept in `localStorage` (safe-failing if storage is blocked). Online rooms are not persisted. Match counters are persisted server-side in `data/stats.json` (production) — see “Main menu, credits page & match counters”.
- **Menu scrolling:** `#menuScroll` is the only scroll container in the lobby; `.is-snappable` is toggled by `updateMenuSnap()` only when page 1 and page 2 both fit their page. The custom wheel handler only runs while `.is-snappable` is set, so short viewports fall back to normal scrolling.
- **Reduced motion:** `prefers-reduced-motion` shortens animations, suppresses confetti, and removes pickup bobbing, patch bubble drift, halo rotation and pulse modulation (simpler fades instead).
- **Round cleanup:** `startMatch()` / rematch / return to lobby / `finishRound()` all clear pickups, patches, buffs, charges, HUD strip entries and timers. Pickup, buff, patch and tape-grace timers only advance during `playing`.
- **No tracking, no accounts, no database, no chat.**

---

## Multiplayer Protocol (v1, overview)

All messages are JSON with a `type` and `v: 1`.

Client → server:

```text
create         { ink }                   -> room
join           { code, ink }             -> room (or error)
selectInk      { ink }                   -> room broadcast
start          {}                        (host, Desk Lobby only)
input          { x, y, dashSeq }         (playing only; dashSeq monotonic)
rematch        {}                        (host, after roundEnd)
toLobby        {}                        (host, after roundEnd)
leave          {}                        -> left
test           { action, ... }           (test-mode servers only: advance/skip)
```

Server → client:

```text
hello    { protocol }
room     { room: { code, phase, hostId, youClientId, youInk, canStart, players, seats[{ink,clientId,isHost,isYou,occupied}] } }
state    { epoch, seq, snapshot, events }        (25 Hz while a match runs)
notice   { code, message }                       (e.g. requested Ink was taken)
error    { code, message }                       (bad_code, not_found, full, in_progress, not_host, version, rate_limit, ...)
left     {}
pong     {}
```

Version-mismatched clients are rejected with a readable “reload the page” error. The client exposes no debug controls to the server; test hooks are rejected unless the server runs with `ERASER_TEST=1` (or `NODE_ENV=test`).

HTTP endpoints on the same origin:

```text
GET  /health             -> { ok: true }
GET  /api/stats          -> { ok: true, total, solo, friends, updatedAt }
POST /api/stats/record   { mode: "solo" | "friends" } -> updated stats (400/405/413 on bad input)
GET  /ws                 -> 426 Upgrade Required
```

Online matches are counted as `friends` by the server itself when a room simulation reaches `roundEnd` (once per start/rematch); `POST /api/stats/record` with `mode: "solo"` is called by the browser when a solo round ends.

---

## Debug Mode

Add `?debug=1` to the URL (for example `http://127.0.0.1:8000/?debug=1`) to expose `window.__eraserDebug`:

```js
__eraserDebug.snapshot();     // state, match time, desk, pickups, patches, players (incl. power state), nextPickupIn
__eraserDebug.start('pink');  // select an Ink and start a solo match
__eraserDebug.autoHuman();    // let bot logic drive the human player
__eraserDebug.skipCountdown();
__eraserDebug.rematch();
__eraserDebug.lobby();

// Power-up / test helpers (solo simulation)
__eraserDebug.advance(1.5);              // fast-forward the simulation (playing or countdown) and return a snapshot
__eraserDebug.spawnPickup('turbo', 500, 338); // force-place a pickup (type + optional x,y)
__eraserDebug.grantPower('spring', 'lime');   // give a power-up to a player id (default: human)
__eraserDebug.placePlayer('cyan', 400, 338, 0, 0); // teleport a player with optional velocity
__eraserDebug.dash('lime', 1, 0);        // trigger a dash in a direction (default: normal input/face)
__eraserDebug.freezeBots(true);          // freeze bot steering (for isolated ability checks)
__eraserDebug.setPickupTimer(999);       // override seconds until the next automatic drop
__eraserDebug.rollPickupType();          // roll a pickup type using the live duplicate/tape rules

// Online inspection + test-mode server hook
__eraserDebug.net();                     // mode, screen, connected, code, hostId, isHost, phase, youInk, epoch, seq
__eraserDebug.test('advance', { seconds: 130 }); // only honored by ERASER_TEST=1 servers
__eraserDebug.dropConnection();          // debug-only: emulate a lost socket for the Connection lost UI
__eraserDebug.stats();                   // current menu match counters { total, solo, friends }
__eraserDebug.refreshStats();            // re-fetch /api/stats and resolve with the updated counters
```

Without `?debug=1`, the debug object is not created. Snapshot fields remain additive; existing fields keep their original shape.

---

## Accessibility

- **Structure:** semantic landmarks (`header`, `main`, `footer`), one `h1` in the main menu only, labelled sections, and a labelled canvas arena. The Room Lobby uses a labelled `h2` and a `main` landmark. The credits page has a visually hidden `h2`.
- **Menu paging:** the scroll-down hint is a real button; `PageDown` / `PageUp` / `Home` / `End` move between menu pages when not typing in the room-code field; the credits and feedback links are ordinary anchors with visible focus styles and `target="_blank" rel="noopener"`.
- **Character cards:** a `role="radiogroup"` of `role="radio"` cards with roving `tabindex`, `aria-checked`, and arrow-key selection.
- **Desk UI:** the code field has a visually hidden label and accepts uppercase/lowercase; Create/Join/Copy/Leave/Start are normal buttons. Seat cards are buttons with `aria-pressed`, descriptive `aria-label`s (Ink, ownership, “becomes a bot”), `disabled` for Inks held by others, and visible tags. Free seats are reachable and switchable by keyboard. Host/waiting state is exposed as text (`role="status"`), not colour alone. Errors use inline `role="alert"` regions, and copy confirmation uses a polite status region.
- **Dialogs:** the result overlay and How to Play modal use `role="dialog"`, `aria-modal="true"`, and labelled headings. How to Play moves focus to its close button, closes with `Escape`, its close button, “Got it”, or a backdrop click, and returns focus to the trigger. The result overlay focuses **Rematch** (host/solo) or **Leave Room** (online guest).
- **Live regions:** the countdown uses `aria-live="assertive"`; the kill feed uses `aria-live="polite"`. Pickup grabs by the local player, tape saves, buff expiries and online action errors are appended to that polite feed or the result feedback region, so they are announced without stealing focus.
- **Keyboard play:** the whole game can be played from the keyboard — `Tab` / `Enter` for menus, arrow keys on the Ink cards, `WASD` / arrows to move, and `Space` to dash. On the result overlay, `Tab`, `Enter`, and `Space` operate the available actions normally. Enter submits the desk code.
- **Touch:** joystick and DASH button expose accessible labels; hints switch for coarse-pointer devices. Desk Lobby controls are not covered by the in-match joystick/DASH (touch controls only render in the game screen).
- **Background words:** strictly decorative — one `aria-hidden="true"` layer, `pointer-events:none`, not focusable/selectable, no animation, lobby only.
- **Reduced motion:** `prefers-reduced-motion` shortens animations and suppresses confetti.
- **Known limitations:** dialogs do not hard-trap `Tab` focus; there has been no screen-reader session or formal WCAG audit. The palette is chosen for strong contrast, but contrast has not been formally certified.

---

## Scope

- **Solo:** single human vs five bots, fully offline once the static files are loaded (match counters need the Node service).
- **Play with Friends:** up to six humans per room, server-authoritative, in-memory, single Node instance. No matchmaking, accounts, chat, spectators, reconnect/rejoin mid-match, or multiple instances sharing rooms. The wider *Final Bell* event lineup is still not part of this build.
- **Credits & feedback:** feedback buttons point at the placeholder URLs (`www.rrr.com`, `www.sss.com`, `www.ggg.com`) until real destinations are provided.

---

## Testing

Fast Node tests (shared simulation + room protocol) need only Node 18+:

```powershell
npm test
```

That runs `tests/node/sim.test.js` (seeded determinism, setup, inputs, power-ups, pickups, disconnect-to-bot, complete winner), `tests/node/room.test.js` (real WebSocket rooms: codes, create/join, seat uniqueness, full/not-found/in-progress errors, host start, bots, authoritative inputs, dash dedupe, state sync, online power-ups, disconnects/host migration, rematch/back-to-lobby, empty-room cleanup, heartbeat, rate limits, static safety, protocol version, test-hook gating) and `tests/node/stats.test.js` (stats API + validation, JSON-file persistence/sanitization, online match counted once at roundEnd and again on rematch, test `advance` counting, `/data` static denial).

Browser end-to-end suites use Chrome DevTools Protocol (`tests/cdp_client.py`) and are **not** pytest:

### Prerequisites for browser tests

1. Start the Node server **with test hooks enabled** (needed for fast deterministic online rounds), from `eraser-shove`:
   ```powershell
   $env:ERASER_TEST='1'; npm start
   ```
   Solo suites also pass against a static-only server (e.g. `python -m http.server 8000 --bind 127.0.0.1`); the multiplayer suite needs the Node `/ws` server.
2. Launch Chrome with remote debugging on `:9222`:
   ```powershell
   & 'C:\Program Files\Google\Chrome\Application\chrome.exe' `
     --headless=new --remote-debugging-port=9222 `
     --user-data-dir="$env:TEMP\eraser-chrome" --window-size=1440,900 about:blank
   ```
3. `pip install requests websocket-client`

### Run

```powershell
npm test                        # Node sim + room/protocol + stats tests (24 tests, fast, no browser)
python tests/decor_e2e.py       # lobby background words + unchanged background (3 checks, ~5 s)
python tests/multiplayer_e2e.py # two-tab Play with Friends suite (6 checks, ~25-35 s, ERASER_TEST=1)
python tests/powerups_e2e.py    # pickups / power-ups / pacing / HUD (12 checks, ~50 s)
python tests/e2e_cdp.py         # menu, credits, stats, solo smoke suite (21 checks, ~4.6 min; two real-time rounds)
```

Useful subsets:

```powershell
python tests/e2e_cdp.py --skip round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink
python tests/multiplayer_e2e.py --only mp_create_join_seats_copy_url_and_errors mp_start_sync_movement_results_rematch_and_desk_lobby
python tests/powerups_e2e.py --only turbo_tip_boost_and_consumption glue_stick_patches_slow_limits_and_despawn
```

What the browser suites cover:

- **`multiplayer_e2e.py`** — create/join via code and `?desk=` URL, copy code, invalid/unknown/offline errors, host migration and waiting states, six-seat Ink uniqueness and swapping, host start with bots filling empty seats, both clients entering the same match, movement/dash authority and state sync, identical `roundEnd` results, rematch, Back to Room Lobby, Leave Room, host disconnect → seat becomes a bot → controls migrate, offline solo fallback, connection-lost return to the main lobby, the friends counter shown on the menu after online rounds, and Room Lobby layout at 1440×900, 390×844 and 844×390 (no overflow, 6/2/6 seat columns, usable controls, no touch joystick/DASH overlap).
- **`decor_e2e.py`** — exactly one `AnuragR3k` and one `RRGZO`, only inside the `aria-hidden` lobby layer, white at 0.14–0.28 opacity, non-interactive/non-focusable/non-selectable/no animation, different open positions, no page overflow at 390 px, existing grid/lime background layers unchanged, and neither word visible in the game screen or in the canvas stage during play. (The credits page separately shows RRGZO/Anurag as real content; the “once in lobby text” check scopes to `#lobby`.)
- **`powerups_e2e.py`** — the five abilities, pickup lifecycle/rules, HUD strip, cleanup, bot pickup play, fast-forwarded full round, responsive strip layout.
- **`e2e_cdp.py`** — main-menu layout/copy/order (no Final Bell/Coach Ink, URL pill, stats card, Pick your Ink → Start match → Play with Friends), credits page links/fonts/split colors, single-wheel page flip down/up (desktop + phone stack), solo match counter increment shown on the menu, desktop/mobile fit, match flow, HUD/shrink states, two real-time round-end/rematch flows, resilience, mobile touch controls, and basic accessibility.

All suites must finish with zero uncaught console/runtime errors. The only allowed browser log in the offline check is the expected failed WebSocket handshake when the network itself is emulated offline.

### Latest verification snapshot (1 Jan 2027 — menu redesign + match counters)

```
npm test                         24 / 24 passed  (~1.3 s, 0 failures)
tests/decor_e2e.py                3 / 3 passed   (~4.1 s, 0 console errors)
tests/multiplayer_e2e.py          6 / 6 passed   (~24 s, 0 console errors)
tests/powerups_e2e.py            12 / 12 passed  (~56 s, 0 console errors)
tests/e2e_cdp.py                 21 / 21 passed  (~4.6 min, 0 console errors)
```

See `HANDOFF.md` and `tests/README.md` for architecture, protocol, room lifecycle, constants, debug/test hooks, deployment notes and tuning history.

---

## Deployment notes (single Node service)

- **Service:** `npm start` (`node server.js`), Node 18+. It serves static files + WebSocket `/ws` + `/health` on `PORT` (default 8000), bound to `0.0.0.0`.
- **Platforms:** any long-running Node host — local machine, Render, Railway, Fly.io, a VPS/container. Set `PORT` if the platform provides one. Health checks can target `/health`.
- **Not supported:** Vercel static/serverless deployment for multiplayer. A static host can still serve the solo game, but without `/ws` rooms cannot connect (the lobby shows the friendly “Can’t reach the room server” message and solo still works) and match counters stay at 0.
- **State:** rooms are in memory. Restarting the process closes all rooms. Match counters are saved to `data/stats.json` (or `ERASER_STATS_FILE`) when the filesystem is writable/persistent; on hosts with an ephemeral filesystem they reset on restart. There is no database or cross-instance coordination; run a **single instance** (or add a shared state/pub-sub layer before scaling out).
- **WebSockets:** the host/proxy must allow WebSocket upgrades for `/ws` and should not buffer long-lived connections.
- **Environment:** `ERASER_TEST=1` enables the test-only `test` message actions (`advance`, `skip`). Never set it in production; without it those messages are rejected.
- **No secrets needed.** `.env` is git-ignored; the only optional env vars are `PORT`, `HOST`, `ERASER_STATS_FILE` (path for persisted counters) and `ERASER_TEST` (tests only).

### Render.com quick deploy

1. Push this project (or the parent repo) to GitHub/GitLab/Bitbucket. Render deploys from Git, not from a local folder. `render.yaml` is included.
2. In Render: **New + → Web Service** (not Static Site), choose the repo.
   - Root Directory: `eraser-shove` if the game is in a subfolder; otherwise blank.
   - Runtime: Node
   - Build Command: `npm ci`
   - Start Command: `npm start`
   - Health Check Path: `/health`
   - Instances: **1** (do not autoscale — rooms are in-memory)
3. Environment: add `NODE_VERSION=20`. Do **not** set `PORT` (Render injects it), `ERASER_TEST`, or `NODE_ENV=test`. The server binds `0.0.0.0` and WebSockets share the service origin at `wss://<app>.onrender.com/ws`.
4. Open `https://<app>.onrender.com/` and check `/health` returns `{"ok":true}`.
5. Free instances sleep after inactivity (slow first load; restart drops rooms and resets `data/stats.json`). Use a paid always-on instance if you need reliable rooms; for persistent match counters attach a Render Disk (e.g. mounted at `/var/data`) and set `ERASER_STATS_FILE=/var/data/stats.json`.

Or use the Blueprint: commit `render.yaml`, then Render **New + → Blueprint** and point it at the repo.
