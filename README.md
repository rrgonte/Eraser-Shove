# Eraser Shove — Final Bell

**Six Inks. One desk. Last eraser standing.**

A fast, browser-based school-desk party game built around the six **Ink** mascot characters. Pick one Ink, face five rivals on a giant school desk, and try to be the last eraser left on top as the desk shrinks.

Play **solo vs five Ink bots** or open an online **Desk** for up to six humans (one unique Ink each). Empty Ink seats become bots when the host starts.

The browser game is zero-build and dependency-free at runtime: plain HTML, CSS, Canvas 2D, and Web Audio. Online play needs the project’s small Node.js service (`ws` is the only production dependency).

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

- `npm start` serves the static game **and** the WebSocket endpoint `/ws` on the same origin (default port **8000**, bind `0.0.0.0`).
- Set `PORT` to change the port, e.g. PowerShell: `$env:PORT=8080; npm start`.
- Health check for hosting: `GET /health` → `200 {"ok":true}`.
- Create a Desk from the lobby, share the 4-character code (or the `?desk=ABCD` link), and up to 5 friends can join. Solo play works on the same server without joining a Desk.

> This is a **single Node service** with in-memory rooms. Host it on a normal Node host (local machine, Render, Railway, Fly.io, etc.). Do **not** deploy multiplayer as a Vercel static/serverless app: WebSockets and the room loop need a long-running Node process.

> If Windows PowerShell blocks `npm.ps1` with an execution-policy error, use `npm.cmd start` / `npm.cmd test` (or run `cmd /c npm start`) instead.

### 2. Solo only (no Node needed)

Any static file server works for solo vs bots:

```powershell
cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"
python -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000/`. The **Join Desk or Create Desk** section will explain that the desk server is unreachable if this static server has no `/ws`; solo remains fully playable.

> Serve from the `eraser-shove` folder itself (the workspace root holds a different project). Do not double-click `index.html` for the intended look: Chrome blocks local font files over `file://`.

No build step, no bundler, no CDN, and no external network requests at runtime (the only network calls are your own same-origin static files and `/ws`).

---

## Online Desks — how it works

- From the main lobby, use **Join Desk or Create Desk**.
  - **Create Desk** generates a collision-checked 4-character code using an unambiguous alphabet (no `0/O/1/I`) and opens the Desk Lobby. Your selected Ink from the main picker is requested if it is free; otherwise the server assigns the first free Ink and tells you why.
  - **Join Desk** accepts a code case-insensitively, or open a shared URL such as `?desk=ABCD` with the code pre-filled.
- Each room has six Ink seats: Lime, Cyan, Orange, Pink, Violet, Yellow. Inks are unique — once another player holds one, that seat is disabled for you. Players are identified by their Ink name (no custom display names).
- Seat cards show the Ink sprite, name, and tags: **YOU**, **HOST**, **PLAYER**, or **OPEN / BOT** for empty seats that will become bots.
- The host can start with **1–6 humans**. All six Inks always compete; empty seats are controlled by bots using the same shared simulation.
- The host may switch the whole room **Back to Desk Lobby** after a round, or start a **Rematch** immediately with the same humans and refilled bots.
- A non-host sees **“Waiting for host to start…”** in the lobby and **“Waiting for host…” / “Leave Desk”** on the results screen.
- Copy Code uses a polite live region to confirm success. The address bar updates to `?desk=CODE` while you are at a desk.

**Server-authoritative:** clients send only a movement vector and a monotonic dash sequence. The server owns positions, collisions, dashes/cooldowns, desk shrinking, pickups, power-ups, eliminations, KO credit, placements and the winner. The client renders authoritative snapshots (20–30 Hz) with about 100 ms of interpolation for remote erasers and never simulates a kill or pickup locally during online play.

**Disconnects:** in the Desk Lobby the player is removed, their Ink freed, and the host role migrates to the earliest-joined remaining human; empty rooms are destroyed. Mid-match, that player’s seat immediately becomes a bot (six erasers remain) and host migration happens if needed. There is **no mid-match rejoin in v1** — a dropped client sees a “Connection lost” alert and returns to the main lobby.

**Rooms live in memory** (no accounts, database, chat, matchmaking or persistence). One Node process, no external services.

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
- `assets/video/ink-turnaround.mp4` — the supplied Coach Ink turnaround loop, used in the lobby card.
- `assets/video/ink-turnaround-poster.jpg` — poster frame for the turnaround video.
- `assets/reference/ink-reference.jpg` — the original Ink reference image.
- `assets/fonts/bowlby-one-latin.woff2`, `assets/fonts/dm-sans-latin.woff2` — local copies of the Bowlby One and DM Sans fonts from Google Fonts (SIL Open Font License).

The game does **not** require the video to play, and it does not load anything from a CDN.

---

## Screens

### Main lobby
- Hero, control hints, solo launch (`Start match as <Ink>`), and the solo-vs-bots note.
- **Join Desk or Create Desk** section: short explanation, **Create Desk**, and a 4-character code field + **Join Desk**.
- **Pick your Ink** cards. Online, the selected Ink is requested when you create/join if free.
- Two decorative words (`AnuragR3k` and `RRGZO`) live in a dedicated, additive, `aria-hidden` lobby-background layer. They are white, low-opacity, non-interactive, non-focusable, non-selectable and never appear in the Desk Lobby, game screen, or canvas. The existing green grid, lime disc, gradients, cards and layout are untouched.

### Desk Lobby
- Large room code, **Copy Code** (with a polite live confirmation) and **Leave Desk**.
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
├ index.html            # Lobby, desk section, Desk Lobby, HUD/stage, overlays, how-to
├ styles.css            # Design system, lobby background words layer, desk UI, responsive rules
├ sim.js                # Shared simulation (browser global + Node CommonJS); no DOM/UI
├ game.js               # Browser client: canvas, input, audio, HUD, solo + online netcode
├ server.js             # Node static server + WebSocket /ws + authoritative rooms (uses ws)
├ package.json          # npm start / npm test; only production dependency: ws
├ package-lock.json
├ .gitignore            # node_modules/, .env, logs, test caches
├ assets/
│   ├── characters/     # lime.png, cyan.png, orange.png, pink.png, violet.png, yellow.png
│   ├── fonts/          # Bowlby One + DM Sans woff2
│   ├── reference/      # original Ink reference
│   └── video/          # Ink turnaround loop + poster
├ tests/
│   ├── cdp_client.py      # minimal Chrome DevTools Protocol client
│   ├── e2e_cdp.py         # solo smoke suite (19 checks)
│   ├── powerups_e2e.py    # pickups / power-ups / pacing / HUD (12 checks)
│   ├── multiplayer_e2e.py # two-tab online Desks browser suite (6 checks)
│   ├── decor_e2e.py       # lobby background-word + unchanged-background checks (3 checks)
│   ├── node/sim.test.js   # shared simulation tests (node:test)
│   ├── node/room.test.js  # room/protocol/server tests (node:test, real WebSockets)
│   └── README.md          # test setup, coverage and notes
├ HANDOFF.md            # full developer handoff: architecture, protocol, constants, gotchas
└ README.md
```

The video is a progressive-download MP4. `sim.js` is the only gameplay source of truth; `game.js` and `server.js` both load it (browser global `EraserSim`, Node `require`).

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
- **Persistence:** selected Ink and mute setting are kept in `localStorage` (safe-failing if storage is blocked). Online rooms are not persisted.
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
```

Without `?debug=1`, the debug object is not created. Snapshot fields remain additive; existing fields keep their original shape.

---

## Accessibility

- **Structure:** semantic landmarks (`header`, `main`, `footer`), one `h1` in the main lobby only, labelled sections, and a labelled canvas arena. The Desk Lobby uses a labelled `h2` and a `main` landmark.
- **Character cards:** a `role="radiogroup"` of `role="radio"` cards with roving `tabindex`, `aria-checked`, and arrow-key selection.
- **Desk UI:** the code field has a visually hidden label and accepts uppercase/lowercase; Create/Join/Copy/Leave/Start are normal buttons. Seat cards are buttons with `aria-pressed`, descriptive `aria-label`s (Ink, ownership, “becomes a bot”), `disabled` for Inks held by others, and visible tags. Free seats are reachable and switchable by keyboard. Host/waiting state is exposed as text (`role="status"`), not colour alone. Errors use inline `role="alert"` regions, and copy confirmation uses a polite status region.
- **Dialogs:** the result overlay and How to Play modal use `role="dialog"`, `aria-modal="true"`, and labelled headings. How to Play moves focus to its close button, closes with `Escape`, its close button, “Got it”, or a backdrop click, and returns focus to the trigger. The result overlay focuses **Rematch** (host/solo) or **Leave Desk** (online guest).
- **Live regions:** the countdown uses `aria-live="assertive"`; the kill feed uses `aria-live="polite"`. Pickup grabs by the local player, tape saves, buff expiries and online action errors are appended to that polite feed or the result feedback region, so they are announced without stealing focus.
- **Keyboard play:** the whole game can be played from the keyboard — `Tab` / `Enter` for menus, arrow keys on the Ink cards, `WASD` / arrows to move, and `Space` to dash. On the result overlay, `Tab`, `Enter`, and `Space` operate the available actions normally. Enter submits the desk code.
- **Touch:** joystick and DASH button expose accessible labels; hints switch for coarse-pointer devices. Desk Lobby controls are not covered by the in-match joystick/DASH (touch controls only render in the game screen).
- **Background words:** strictly decorative — one `aria-hidden="true"` layer, `pointer-events:none`, not focusable/selectable, no animation, lobby only.
- **Reduced motion:** `prefers-reduced-motion` shortens animations and suppresses confetti.
- **Known limitations:** dialogs do not hard-trap `Tab` focus; there has been no screen-reader session or formal WCAG audit. The palette is chosen for strong contrast, but contrast has not been formally certified.

---

## Scope

- **Solo:** single human vs five bots, fully offline once the static files are loaded.
- **Online:** one room per Desk, up to six humans, server-authoritative, in-memory, single Node instance. No matchmaking, accounts, chat, database, spectators, reconnect/rejoin mid-match, or multiple instances sharing rooms. The wider *Final Bell* event lineup is still not part of this build.

---

## Testing

Fast Node tests (shared simulation + room protocol) need only Node 18+:

```powershell
npm test
```

That runs `tests/node/sim.test.js` (seeded determinism, setup, inputs, power-ups, pickups, disconnect-to-bot, complete winner) and `tests/node/room.test.js` (real WebSocket rooms: codes, create/join, seat uniqueness, full/not-found/in-progress errors, host start, bots, authoritative inputs, dash dedupe, state sync, online power-ups, disconnects/host migration, rematch/back-to-lobby, empty-room cleanup, heartbeat, rate limits, static safety, protocol version, test-hook gating).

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
npm test                        # Node sim + room/protocol tests (fast, no browser)
python tests/decor_e2e.py       # lobby background words + unchanged background (3 checks, ~5 s)
python tests/multiplayer_e2e.py # two-tab online Desks suite (6 checks, ~25-35 s, ERASER_TEST=1)
python tests/powerups_e2e.py    # pickups / power-ups / pacing / HUD (12 checks, ~50 s)
python tests/e2e_cdp.py         # solo smoke suite (19 checks, ~4.5 min; two real-time rounds)
```

Useful subsets:

```powershell
python tests/e2e_cdp.py --skip round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink
python tests/multiplayer_e2e.py --only mp_create_join_seats_copy_url_and_errors mp_start_sync_movement_results_rematch_and_desk_lobby
python tests/powerups_e2e.py --only turbo_tip_boost_and_consumption glue_stick_patches_slow_limits_and_despawn
```

What the browser suites cover:

- **`multiplayer_e2e.py`** — create/join via code and `?desk=` URL, copy code, invalid/unknown/offline errors, host migration and waiting states, six-seat Ink uniqueness and swapping, host start with bots filling empty seats, both clients entering the same match, movement/dash authority and state sync, identical `roundEnd` results, rematch, Back to Desk Lobby, Leave Desk, host disconnect → seat becomes a bot → controls migrate, offline solo fallback, connection-lost return to the main lobby, and Desk Lobby layout at 1440×900, 390×844 and 844×390 (no overflow, 6/2/6 seat columns, usable controls, no touch joystick/DASH overlap).
- **`decor_e2e.py`** — exactly one `AnuragR3k` and one `RRGZO`, only inside the `aria-hidden` lobby layer, white at 0.14–0.28 opacity, non-interactive/non-focusable/non-selectable/no animation, different open positions, no overflow at 390 px, existing grid/lime background layers unchanged, and neither word visible in the game screen or in the canvas stage during play.
- **`powerups_e2e.py`** — the five abilities, pickup lifecycle/rules, HUD strip, cleanup, bot pickup play, fast-forwarded full round, responsive strip layout.
- **`e2e_cdp.py`** — lobby, desktop/mobile layout, match flow, HUD/shrink states, two real-time round-end/rematch flows, resilience, mobile touch controls, and basic accessibility.

All suites must finish with zero uncaught console/runtime errors. The only allowed browser log in the offline check is the expected failed WebSocket handshake when the network itself is emulated offline.

### Latest verification snapshot (31 Dec 2026–1 Jan 2027)

```
npm test                         20 / 20 passed  (~1.4 s, 0 failures)
tests/decor_e2e.py                3 / 3 passed   (~4.2 s, 0 console errors)
tests/multiplayer_e2e.py          6 / 6 passed   (~25 s, 0 console errors)
tests/powerups_e2e.py            12 / 12 passed  (~56 s, 0 console errors)
tests/e2e_cdp.py                 19 / 19 passed  (~4.3 min, 0 console errors)
```

See `HANDOFF.md` and `tests/README.md` for architecture, protocol, room lifecycle, constants, debug/test hooks, deployment notes and tuning history.

---

## Deployment notes (single Node service)

- **Service:** `npm start` (`node server.js`), Node 18+. It serves static files + WebSocket `/ws` + `/health` on `PORT` (default 8000), bound to `0.0.0.0`.
- **Platforms:** any long-running Node host — local machine, Render, Railway, Fly.io, a VPS/container. Set `PORT` if the platform provides one. Health checks can target `/health`.
- **Not supported:** Vercel static/serverless deployment for multiplayer. A static host can still serve the solo game, but without `/ws` online desks cannot connect (the lobby will show the friendly “Can’t reach the desk server” message and solo still works).
- **State:** rooms are in memory. Restarting the process closes all rooms. There is no database or cross-instance coordination; run a **single instance** (or add a shared state/pub-sub layer before scaling out).
- **WebSockets:** the host/proxy must allow WebSocket upgrades for `/ws` and should not buffer long-lived connections.
- **Environment:** `ERASER_TEST=1` enables the test-only `test` message actions (`advance`, `skip`). Never set it in production; without it those messages are rejected.
- **No secrets needed.** `.env` is git-ignored; the only optional env vars are `PORT`, `HOST`, and `ERASER_TEST` (tests only).
