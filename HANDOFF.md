# Handoff — Eraser Shove

> **Location note (31 Dec 2026):** on 30 Dec 2026 the Eraser Shove files were deleted to the Recycle Bin when the workspace root (`Default Project`) was replaced by the **RRGZO** static site (`index.html`, `script.js`, `style.css`, `rrgzo-main.zip`, …). On 31 Dec 2026 the game was recovered by copying those items out of the Recycle Bin into `Default Project\eraser-shove\`; the Recycle Bin copies were left untouched. The workspace root is no longer this game's root — always serve from `eraser-shove\`. The old `portfolio/` RRGZO folder is still in the Recycle Bin if needed.

**Handoff date:** 29 December 2026 (recovered 31 December 2026; power-ups + pacing pass 31 December 2026; online rooms + lobby decorative words 31 December 2026; **main menu redesign + credits/feedback page + match counters 1 January 2027**)  
**Project root:** `C:\Users\Rohan\Documents\Default Project\eraser-shove`  
**Current build:** **Eraser Shove — solo vs five bots, five stationery power-ups, server-authoritative Play with Friends rooms for up to 6 humans, redesigned two-page main menu (scroll down to Creators & Feedback), and persisted match counters**  
**Last full verification (1 Jan 2027):** `npm test` **24/24** (~1.3s); `tests/decor_e2e.py` **3/3** (~4.1s); `tests/multiplayer_e2e.py` **6/6** (~24s); `tests/powerups_e2e.py` **12/12** (~56s); `tests/e2e_cdp.py` **21/21** (~4.6 min), all with 0 console errors

---

## 0. Latest pass — Main menu redesign, credits page & match counters (1 Jan 2027)

**Branding cleanup**
- Tab title is now exactly `Eraser Shove` (no “Final Bell”).
- Header brand is just the eraser mark + `ERASER SHOVE` (the “Final Bell presents” kicker span is gone; the title is vertically centered in the top bar).
- The “Final Bell · Stage 1 · The Qualifier” lobby kicker and the entire **Meet Coach Ink** card/video are removed from the page. The legacy files `assets/video/ink-turnaround.*` are still in `assets/video/` but are no longer referenced or requested. The How-to-Play kicker now reads “Quick guide”.

**Page 1 — main menu** (`#menuScroll > #lobby.lobby > .lobby-inner`)
- `#menuScroll` is a dedicated scroll container of height `calc(100dvh - var(--topbar-h))`; the document itself never scrolls in the lobby.
- Left column (`.hero-copy`): `eraser-shove.onrender.com` pill (`.site-url`, links to `https://eraser-shove.onrender.com`), big **Eraser Shove.** title, tagline, description, control guide, and the **Total matches played** card (`#matchStats`: `#statTotal`, `#statSolo`, `#statFriends`).
- Right column (`.hero-actions`), top to bottom: **Pick your Ink** (existing `#characterGrid` moved inside; compact 6-across frames, fixed sprite heights so images no longer overflow/clip the names) → **Start match as `<Ink>`** (`#playBtn` now has `.btn-start`: lime fill, ink text, dark arrow circle) + `Solo vs 5 Ink bots · One match ≈ 1:30–2:00` → **Play with Friends** (`#deskSection.friends-card`: heading, `UP TO 6 PLAYERS` badge, **Create Room** `#createDeskBtn`, code field `#deskCodeInput`, **Join Room** `#joinDeskBtn`, room-code hint, inline `#deskMainMsg`).
- `#creditsJumpBtn` is a real button at the bottom of page 1 (“Scroll down — Creators & Feedback”).
- Background words layer (`.lobby-words`) remains a direct child of `#lobby` with exactly `AnuragR3k` and `RRGZO`; positions were adjusted in the appended CSS for the new layout. The existing `.lobby::before` grid and `.lobby::after` lime disc are untouched (decor suite still verifies this).

**Page 2 — Creators & Feedback** (`#creditsPage`, sibling of `#lobby` inside `#menuScroll`)
- Two equal halves. Left (lime `#ccff00`): eyebrow “Feedback” + three stacked link buttons — **Add your ideas in game** → `https://www.rrr.com`, **Report Bug** → `https://www.sss.com`, **Review / Feedback** → `https://www.ggg.com` (placeholder URLs supplied by the user; swap when real forms exist).
- Right (dark board `#0f211d`): “Created by” + **RRGZO** (Bowlby One) + clickable **@rrgzo** → `https://www.instagram.com/rrgzo`; divider line; “Special thanks to”; **Anurag** at the same display size + clickable `anuragr3k.vercel.app` → `https://anuragr3k.vercel.app`. All links use `target="_blank" rel="noopener"`.
- Divider badge (lime eraser face) sits at the center. On phones (≤560px) the halves stack vertically (feedback top, credits bottom), each filling half of the scroller.
- `#lobby` and `#creditsPage` are hidden together by hiding `#menuScroll`; `#lobby` still gets `.hidden` when leaving the lobby (tests rely on it). `showMainLobby()` removes `hidden`, resets `menuScroll.scrollTop = 0`, re-runs `updateMenuSnap()` and `refreshStats()`.

**Single-scroll paging**
- `.menu-scroll.is-snappable` enables `scroll-snap-type: y mandatory`; `#lobby` and `#creditsPage` use `scroll-snap-align: start; scroll-snap-stop: always; height: 100%`.
- `updateMenuSnap()` (called on init, lobby show, resize, load, `fonts.ready`) adds `.is-snappable` only when `#lobby.scrollHeight` and `#creditsPage.scrollHeight` both fit `menuScroll.clientHeight`. If page 1 does not fit (e.g. 844×390 phone landscape), the class is absent: CSS falls back to `height:auto; min-height:100%`, snap is off, and the menu scrolls normally.
- `initMenuScroll()` adds a `wheel` listener on `#menuScroll` (passive:false) that only runs while `.is-snappable`: it `preventDefault()`s vertical wheel deltas and smooth-scrolls exactly one page in the wheel direction (`goToMenuPage`), with a 550 ms lock; extra wheel events at page 2 (down) or page 1 (up) are ignored. Verified with real CDP `mouseWheel` events: one notch down → `scrollTop = clientHeight`; one notch up → 0.
- `#creditsJumpBtn` click jumps to page 2. `PageDown`/`PageUp`/`Home`/`End` page the menu when `.is-snappable` and focus is not in a text field (integrated in the window `keydown` handler).
- `credits-half` has `overflow:hidden` — without it the decorative pseudo-elements inflated `#creditsPage.scrollHeight` and blocked snap detection.

**Match counters (new feature)**
- Server (`server.js`): `GET /api/stats` → `{ ok, total, solo, friends, updatedAt }`; `POST /api/stats/record` body `{ mode: 'solo' | 'friends' }` → increments and returns stats. Validation: invalid JSON/mode → 400, body > 2048 bytes → 413, wrong method → 405. Responses are `Cache-Control: no-store`.
- Persistence: production (`testMode` false) loads/saves `data/stats.json` (override with `ERASER_STATS_FILE`) using tmp-file + rename. Test-mode servers keep counters in memory unless `options.statsFile` is passed. `sanitizeStats()` forces non-negative ints and recomputes `total = solo + friends`; corrupt files load as zeros. `data` is in `DENY_TOP` (never served) and `.gitignore`.
- Online counting: `countRoomMatch(room)` runs in `tickAll()`, `stepSim()` and the test-only `advance` handler; when `room.sim.state === 'roundEnd'` and `!room.statsCounted`, it sets `room.statsCounted = true` and calls `recordMatch('friends')`. `startMatchInRoom()` resets `room.statsCounted = false` for every start/rematch, so each completed round counts once.
- Solo counting: `game.js` `endRound()` calls `recordSoloMatch()` when `mode === 'solo'`; guarded by `soloMatchRecorded` (reset in `startMatch()`), updates `applyMenuStats(data)` on success. `refreshStats()` runs on init and every `showMainLobby()`; fetch failures (static fallback/offline) are ignored and the menu keeps its current numbers.
- Counts are formatted with `toLocaleString('en-US')`. Static-only servers have no `/api/stats`, so counters stay at 0 and solo remains playable.
- Debug additions: `__eraserDebug.stats()` and `__eraserDebug.refreshStats()`.

**Room terminology (main menu + room flow)**
- Main menu: “Join Desk or Create Desk” → **Play with Friends**; “Create Desk” → **Create Room**; “Join Desk” → **Join Room**; hint: “Room codes are 4 characters — letters and numbers, no 0, O, 1 or I.”
- Room lobby: kicker “Online room”, title `Room XXXX`, button **Leave Room**. Results: **Back to Room Lobby** (host) / **Leave Room** (guest).
- Client messages now say “room server”, “Room code …”, “No room found…”, etc. Server `codeError` and room errors say “Room …” while keeping the tested substrings (`4 letters or numbers`, `full (6 of 6 players)`, `already in progress`). Internal names (`desk` IDs, `?desk=CODE`, WebSocket actions, `createDeskServer`) are unchanged for compatibility.

**Tests updated / added**
- `tests/node/stats.test.js` (new, 4 tests): stats API + validation, file persistence + sanitization + `/data` denial, online room counted once at roundEnd and again on rematch, test `advance` counting. `package.json` test script now includes it → **24/24**.
- `tests/e2e_cdp.py` (**21** checks): `lobby_loads_and_cards` now asserts exact title, no Final Bell/Coach Ink copy, URL pill above title, stats card, right-column order and room labels; `lobby_resources_fonts_and_no_errors` asserts no `<video>` and no `ink-turnaround` requests; layout/mobile tests assert `.is-snappable` and page-1 fit at 1440×900 / 1366×768 / 1280×720 / 390×844; new `lobby_credits_page_and_single_scroll` (5 links, colors, fonts, real wheel down/up, hint button, mobile stacked layout) and `menu_stats_counter_updates_after_solo_match` (skips gracefully if `/api/stats` is missing).
- `tests/multiplayer_e2e.py`: expected labels updated to “Back to Room Lobby” / “Leave Room” / “No room found” / “reach the room server”; after two online rounds the guest’s menu must show the server’s `friends` count.
- `tests/decor_e2e.py`: word-count check scoped to `#lobby.innerText` (the credits page intentionally shows RRGZO as real content); `centerClosestInteractive` selector updated for `.friends-card`, `.match-stats`, `.site-url`, `.credits-page`. Still 3/3.
- `tests/powerups_e2e.py`: unchanged, 12/12.
- Viewport checks done during the pass: 1440×900, 1366×768, 1280×720, 1024×768, 768×1024, 390×844, 375×667, 360×640 snap and fit; 844×390 flows without snap as designed.

**Gotchas**
- Do not set `height:auto` on `.lobby-inner` while `.is-snappable` is on: page 1 must fill `100%` of `#menuScroll` so the hint sits at the bottom and the hero is vertically centered.
- Decorative pseudo-elements on `.credits-half` must stay clipped (`overflow:hidden`) or `#creditsPage.scrollHeight` exceeds its height and `updateMenuSnap()` disables snap.
- `#lobby` height is `100%` in snap mode; the fallback rule is `.menu-scroll:not(.is-snappable) > #lobby.lobby, … > #creditsPage { height:auto; min-height:100% }`.
- Counter persistence on Render free is ephemeral (`data/stats.json` resets on restart/sleep). For durable counts attach a Render Disk and set `ERASER_STATS_FILE` (e.g. `/var/data/stats.json`).
- Solo counts are client-reported (friendly counter, not cheat-proof); online counts are authoritative.
- The three feedback URLs are placeholders from the user (`rrr.com`, `sss.com`, `ggg.com`).

---

## 1. TL;DR

Eraser Shove is finished and playable as a complete vertical slice of the *Final Bell* school-game concept:

- Six playable **Ink** mascots taken from the user-supplied variation sheet are used as character cards and as in-game eraser riders.
- Pick one Ink, face five bots on a shrinking school desk, dash into rivals to shove them off, and be the last eraser standing.
- Every round resolves to exactly one winner with valid 1st–6th placements, a results screen, confetti, **Rematch**, and **Change Ink**.
- **Five pickup power-ups** — Turbo Tip, Spare Spring, Big Rubber, Glue Stick and Correction Tape — spawn automatically during play, are collected by rolling over them (no extra controls), and are used by both the human and bots under identical rules.
- **Longer rounds:** bigger desk (446 × 274 half-extents), slower shrink (factor 0.90, first shrink at 13s, gaps 7.6s → 2s). Normal rounds run **~1:45–1:50** (observed 105.9–107.2s across simulated auto matches; forced-collapse shrink at ~109s), never below 1:30 in testing.
- Human HUD has a compact **power-up strip** (timed buff + remaining seconds, Turbo Tip charge, Correction Tape charge) with inline SVG icons and polite screen-reader announcements via the kill feed.
- **Online Desks:** create/join a 4-character room code (or `?desk=ABCD` share link), unique Inks per human, empty seats become bots at host start, synchronized server countdown, the host controls Rematch / Back to Desk Lobby, non-hosts wait or leave, disconnects convert a seat to a bot and migrate the host. The simulation is server-authoritative and shared with solo.
- **Shared simulation module:** `sim.js` is the single source of gameplay truth in both the browser and Node. `server.js` (Node 18+, only production dependency `ws`) serves static files + `/ws` + `/health`, runs 25 Hz snapshots over a fixed 60 Hz tick, and keeps rooms in memory.
- **Lobby decorative words:** exactly one white, low-opacity `AnuragR3k` and one `RRGZO` in a dedicated `aria-hidden` background layer on the main lobby only; the existing green grid/lime background layers are untouched.
- Lobby, Desk Lobby, game screen, result overlay, how-to modal, touch controls, and responsive layouts are implemented.
- Zero-build browser client: plain HTML, CSS, Canvas 2D, Web Audio. No client frameworks, no bundler, no external assets/CDNs. Online needs the small Node service; solo works from any static server.

**What is intentionally not built yet:** the other *Final Bell* stage events, online reconnection/rejoin, shared-room multi-instance scaling, accounts/chat/matchmaking. See [Backlog](#10-backlog--next-steps).

---

## 2. Run & Operate

### Run the game now

Requirements: **Node.js 18+** for online play. A production-mode Node service (no test hooks) was left **running** at **http://127.0.0.1:8000/** after verification (PID `7840` at handoff; the PID changes per host/restart — verify before relying on it). Test suites that need deterministic online rounds must restart it with `ERASER_TEST=1`.

Full game (static + WebSocket + rooms):

```powershell
cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"
npm install
npm start
```

Solo-only static fallback (no online desks):

```powershell
cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"
python -m http.server 8000 --bind 127.0.0.1
```

Then open **http://127.0.0.1:8000/**.

- `npm start` binds `0.0.0.0` on `PORT` (default **8000**), serves the game and `/ws` on the same origin, replies to `GET /health` with `{"ok":true}`.
- Set `PORT` for other hosts: `$env:PORT=8080; npm start`.
- **Do not** target Vercel static/serverless for multiplayer; this is a single long-running Node service (Render/Railway/Fly.io/VPS/local are fine). Rooms are in-memory; run one instance.
- `ERASER_TEST=1` enables the `test` WebSocket actions used by the browser multiplayer suite. Never set it in production (the server rejects them otherwise).
- If PowerShell blocks `npm.ps1` via execution policy, use `npm.cmd start` / `npm.cmd test` or `cmd /c npm start`.

To check / stop a running server:

```powershell
Get-NetTCPConnection -LocalPort 8000 -State Listen | Select-Object OwningProcess
Stop-Process -Id <pid>
```

> Do **not** double-click `index.html` for the intended look: Chrome blocks local `@font-face` files over `file://` (the game runs, but fonts fall back and the console logs CORS errors). Use the local server.

### Run the tests

```powershell
# Fast Node tests (shared sim + room/protocol; no browser)
npm test

# Browser E2E: start the Node server with test hooks, then Chrome debugging:
$env:ERASER_TEST='1'; npm start
& 'C:\Program Files\Google\Chrome\Application\chrome.exe' `
  --headless=new --remote-debugging-port=9222 `
  --user-data-dir="$env:TEMP\eraser-chrome" --window-size=1440,900 about:blank

python tests/decor_e2e.py        # 3 checks, ~5s (words + unchanged background)
python tests/multiplayer_e2e.py  # 6 checks, ~25s (two tabs; needs ERASER_TEST=1)
python tests/powerups_e2e.py     # 12 checks, ~50s
python tests/e2e_cdp.py          # 19 checks, ~4.5 min (two real-time ~106s rounds)
```

- Requirements: Node 18+ (and `ws` via `npm install`) for the Node tests/server; Python 3 with `requests` and `websocket-client` for the CDP suites.
- Multiplayer browser tests use the test-only `advance`/`skip` WebSocket actions for fast deterministic rounds; the server rejects those unless `ERASER_TEST=1`/`NODE_ENV=test`. Production play never exposes them.
- Solo browser suites also work against a static-only server. The multiplayer suite needs the Node `/ws` server.
- Useful options:
  ```powershell
  python tests/e2e_cdp.py --skip round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink
  python tests/e2e_cdp.py --only lobby_how_modal match_dash_and_cooldown mobile_portrait_and_touch_controls
  python tests/powerups_e2e.py --only turbo_tip_boost_and_consumption glue_stick_patches_slow_limits_and_despawn
  python tests/multiplayer_e2e.py --only mp_create_join_seats_copy_url_and_errors mp_desk_lobby_layout_desktop_and_phone
  ```
- Details: [`tests/README.md`](tests/README.md).
- None of the browser suites is a pytest suite; each `.py` file is the entry point. `powerups_e2e.py` uses the debug `advance()` helper to fast-forward simulated time, so it stays ~50s while exercising 6-9s buffs, 12s pickup lifetimes and a complete 106s round.

### Debug mode

Append `?debug=1` to the URL to expose `window.__eraserDebug`:

```js
__eraserDebug.snapshot()          // state, matchTime, desk, players, placements, winnerId + pickups, patches, nextPickupIn, per-player power state
__eraserDebug.start('pink')       // select an Ink + start a match
__eraserDebug.autoHuman(true)     // let bot logic drive the human
__eraserDebug.skipCountdown()
__eraserDebug.rematch()
__eraserDebug.lobby()

// Added 31 Dec 2026 (all additive, debug-only):
__eraserDebug.advance(seconds)                 // fixed 1/60s simulation steps through playing/countdown; returns snapshot
__eraserDebug.spawnPickup(type, x, y)          // force-place a pickup; x/y optional (random safe spot when omitted)
__eraserDebug.grantPower(type, playerId)       // give a power-up to that player (default human); returns snapshot
__eraserDebug.placePlayer(id, x, y, vx, vy)    // teleport a player and set velocity; clears dash state; returns snapshot
__eraserDebug.dash(playerId, dx, dy)           // call tryDash (direction optional); returns boolean
__eraserDebug.freezeBots(on)                   // zero bot inputs so ability tests are isolated; reset by startMatch
__eraserDebug.setPickupTimer(seconds)          // override the next automatic drop timer
__eraserDebug.rollPickupType()                 // roll a type using live duplicate + tape-eligibility rules

// Online inspection + test-only server hook (added 31 Dec 2026)
__eraserDebug.net()                            // mode, screen, connected, code, clientId, hostId, isHost, phase, youInk, epoch, seq, seats
__eraserDebug.test('advance', { seconds: 130 }); // server action; rejected unless the server runs with ERASER_TEST=1
__eraserDebug.dropConnection()                 // debug-only: emulate a lost socket and exercise the Connection lost UI
```

Without `?debug=1`, no debug object is created. Tests rely on these hooks; keep every existing `snapshot()` field backward-compatible (new fields are additive). `snapshot().players[]` also includes `name`, `color`, and `controller` (online) while retaining `isHuman` for the local Ink; these are additive.

`snapshot()` now also returns:
- `nextPickupIn` — seconds until the next automatic drop attempt.
- `pickups[]` — `{ id, type, x, y, age, telegraph, collectible, expiresIn }`.
- `patches[]` — `{ id, ownerId, x, y, radius, age, life, remaining }`.
- per player (in addition to the original fields): `dashCharges`, `maxDashCharges`, `dashTurbo`, `turbo`, `tape`, `buff`, `buffTime`, `radius`, `scale`, `outMul`, `inMul`, `glueSlow`, `tapeGrace`.
- `desk` keeps `hw, hh, shrinking, shrinkIndex, nextShrinkAt` unchanged.

---

## 3. Controls & Rules

| Platform | Move | Dash |
|---|---|---|
| Desktop | `W A S D` or Arrow keys | `Space` |
| Touch | Left joystick | `DASH` button |

- You + 5 Ink bots per match. Choosing an Ink is cosmetic; base stats are identical for all six Inks.
- Move with acceleration/drag; dash gives a short velocity burst (860 px/s, 0.22s, drag 5.2), cooldown **1.3s**. Each player has a charge pool (`dashCharges / maxDashCharges`, default 1/1); a dash spends one charge, the cooldown restores one charge at a time.
- Dash into a rival for a strong shove bonus (+260 impulse, applied once per dash per target, ×1.5 with Turbo Tip). Collisions use each player's current radius (base 31px, Big Rubber 41.85px) and asymmetric Big Rubber multipliers.
- An eraser is eliminated when its center passes the desk edge by more than 2.5 px — unless it holds Correction Tape, which spends its charge to snap the player inside and grant 0.55s edge grace.
- **Desk shrink (31 Dec pacing):** start half-size 446 × 274, factor **0.90** per shrink, first shrink at **13.0s**, gap starts at 8.0s and steps down by 0.4s per shrink to the 2.0s minimum. `FORCE_INDEX` recomputes to **28** (forced-collapse shrink at **109.0s**, done at 110.15s). A dashed **SAFE ZONE** preview appears 2.4s before each shrink.
- Round length: simulated auto matches ended at **105.9–107.2s** (8/8 runs); real-time E2E matches ended at 106.0s and 106.2s matchTime. Forced endgame pressure guarantees a finish shortly after 110s. Minimum observed round length comfortably exceeds 1:30.
- KO credit: the last rival to bump you within 3.5s gets the KO if you fall. A Correction Tape save clears that credit.
- Placements: elimination order gives 6th→2nd; survivor gets 1st. Tie-break safety net exists in `eliminate()`/`checkFalls()`. Exactly one winner is preserved with tape saves.
- **Pickups (no extra controls):** roll over a ringed stationery pickup to collect it automatically (collect radius = current radius + 18px, same rule for human and bots). No pickup spawns outside `playing`.
- **Power-up strip:** under the roster, human only; visible only while holding something; shows the timed buff with remaining seconds + meter, Turbo Tip charge, Correction Tape charge.
- **Bots:** identical pickup/movement/dash/collision/edge rules; they divert to safe pickups, avoid rival glue when a safe path exists, and use Turbo/Spring through existing dash logic.

### 3.1 Power-up mechanics & constants (top of `sim.js`)

| Ability | Constants | Behaviour / implementation notes |
|---|---|---|
| **Turbo Tip** | `TURBO_SPEED_MUL=1.3`, `TURBO_BONUS_MUL=1.5` | `p.turbo` (0/1; re-pickup pins at 1). `tryDash()` reads and zeroes it at dash start regardless of whether a Spare Spring charge pays for the dash, sets `dashTurbo=true`, speed = `DASH_SPEED × 1.3`. `resolveCollision()` multiplies the flat `DASH_BONUS` by 1.5 when `dashTurbo`. `dashTurbo` clears when `dashTime` ends. Visual: lit bolt on the eraser tip while held, amber-white comet trail + spark lines while dashing. |
| **Spare Spring** | `SPRING_DURATION=6`, `SPRING_MAX_CHARGES=2` | Timed buff. `applyTimedBuff()` sets `maxDashCharges=2`, `dashCharges=2`, `dashCooldown=0`. Dash condition is `dashCharges > 0` (so a second dash is allowed during cooldown); each dash spends a charge and resets cooldown to 1.3s; when cooldown hits 0 one charge is restored and the cooldown restarts only if more charges are still missing. Expiry (or replacement) sets max 1, trims excess charges, and zeroes cooldown when already at max. Visual: second concentric ring around the eraser (`drawDashRing`), two pips + dual conic fill + "`n` of 2 charges ready" aria-label on `#dashBtn`. |
| **Big Rubber** | `RUBBER_DURATION=9`, `RUBBER_SCALE=1.35`, `RUBBER_OUT_MUL=1.4`, `RUBBER_IN_MUL=0.75`, `RUBBER_SLOW_MUL=0.88` | Timed buff. Updates `p.radius=R×1.35`, `p.scale=1.35`, `p.outMul=1.4`, `p.inMul=0.75`. Collision: `rsum = a.radius + b.radius`; positional split 50/50; elastic impulse to A = `j × b.outMul × a.inMul`, to B = `j × a.outMul × b.inMul`; dash bonus to target = `DASH_BONUS × (turbo?1.5:1) × attacker.outMul × target.inMul` (recoil 0.22× that bonus). Non-dash movement acceleration ×0.88. Rendering scales eraser/Ink/rings by `p.scale`, adds pink aura, heavier outline strokes (`paintEraser(p, heavy)`), wider shadow/dust, and shifts the `YOU` tag above the scaled Ink. All hard-coded radius uses in bots, collisions, collection and rendering were replaced with `p.radius`/`p.scale`. |
| **Glue Stick** | `GLUE_DURATION=8`, `GLUE_PATCH_RADIUS=46`, `GLUE_PATCH_LIFE=6`, `GLUE_PATCH_MAX=3`, `GLUE_SLOW_MUL=0.65`, `GLUE_LINGER=1.2` | Timed buff. Every `tryDash()` start while `p.buff==='glue'` calls `dropGluePatch(p)` at the dash start position (before movement); if the owner already has 3 active patches the oldest is removed first. Patches tick in `updatePowerTimers()`; pruned when `|x−CX| > desk.hw || |y−CY| > desk.hh` right after `updateDesk()`. In `updatePlayers()`: any rival whose centre is within 46px of a live patch owned by someone else gets `glueSlow = 1.2` (set, not added — no stacking); otherwise it decays by dt. Slow multiplies non-dash acceleration by 0.65; dash bursts are unaffected. Owner is immune. Visual: glossy wobbly puddle with radial gradient, rim, specular arc/highlight, four bubbles with highlights, fade-in 0.12s and fade-out in the final 1s, clipped to the desk top rect (`drawPatches()`), plus a green sticky base under the eraser while the buff is active and a sticky tint on slowed rivals. |
| **Correction Tape** | `TAPE_GRACE=0.55`, `TAPE_MARGIN=12`, `TAPE_NUDGE=150`, `PICKUP_TAPE_MIN_SHRINK=1` | `p.tape` (0/1; re-pickup pins at 1), independent of the timed buff. In `checkFalls()`, fallen players with `tapeGrace>0` are skipped; otherwise before `eliminate()` a holder triggers `saveWithTape()`: `tape=0`; bounds = `tapeBounds()` (current desk, or `min(desk, toHw/toHh)` during a shrink so the rest of the shrink cannot push the player straight back out); nearest inside point = clamp to `hw−12, hh−12`; outward velocity component on each axis is cancelled and a 150 px/s inward nudge applied; `dashTime` capped at 0.05s, `dashHits` cleared; `tapeGrace=0.55`; `tapeFlash=0.5`; last-hit credit cleared; no elimination, placement or KO change. During grace `keepInsideGrace()` clamps the player inside the same bounds every frame and zeroes outward velocity. Visual: dashed indigo/white halo while charged; white/indigo expanding ring + "SAVED!" float text + feed line when triggered. |

**Pickup system constants:** `POWER_TYPES=['turbo','spring','rubber','glue','tape']`, `POWERUPS` metadata (names, short float text, colors), `PICKUP_WEIGHTS` 24/22/20/22/12, `PICKUP_DROP_FIRST=4.0`, `PICKUP_DROP_MIN=6.0`, `PICKUP_DROP_MAX=7.5`, `PICKUP_MAX_ACTIVE=2`, `PICKUP_LIFETIME=12` (total from spawn, including the telegraph), `PICKUP_TELEGRAPH=0.8`, `PICKUP_COLLECT_PAD=18`, `PICKUP_EDGE_MARGIN=52`, `PICKUP_MIN_PLAYER_DIST=70`, `PICKUP_PLACE_RETRIES=30`, `PICKUP_DESPAWN_INSET=2`, `PICKUP_TAPE_MIN_SHRINK=1`, `PICKUP_ICON_R=21`.

- **Spawning (`updatePickupSpawning` / `trySpawnPickup`):** timer runs only inside `stepPlaying()`. When it fires and fewer than 2 pickups exist, `rollPickupType()` rolls weighted from all 5 types and rerolls (up to 12 attempts) if the type is already active on the desk or is `tape` while `desk.shrinkIndex < 1`, returning null to skip. Position: up to 30 random candidates inside `getSafeHalf()` inset by 52px on each axis; rejects candidates within 70px of any living player; skip if none fit. Successful spawn resets the timer to `rand(6.0, 7.5)`; firing while 2 are active is skipped and the timer resets to a fresh 6–7.5s.
- **Per frame (`stepPlaying`)**: `updatePowerTimers` (patch ages, buff expiry, tape grace/flash) → `updatePickupSpawning` → `updatePlayers` (AI/input, glue slow/linger, dash/cooldown/charge recharge, movement, tape grace clamp, collisions) → `updatePickups` (age, lifetime end, collection) → `updateDesk` → `prunePickupsToDesk` (pickups outside `desk.hw/hh − 2` removed immediately; patches with centre outside desk removed) → `checkFalls`.
- **Collection (`updatePickups` / `collectPickup`):** once `age ≥ 0.8`, any living player whose centre is within `p.radius + 18` collects it (the first in player order wins; pickups are spliced in the same step). `collectPickup` applies the power, plays `pickup`, spawns a short float text (`TURBO!`, `SPARE SPRING!`, …), and pushes a feed line: human gets `You picked up <Name> — <blurb>`, bots get `<Name> grabbed <Power>.`.
- **Buff slot (`applyTimedBuff` / `clearBuff`):** same type → `buffTime = duration` only (no stack); different type → old buff cleared silently, new buff applied. Natural expiry via `updatePowerTimers` announces on the human feed and plays the subtle `expire` cue. `stripPlayerPower()` resets all state on elimination; `clearPowerEffects()` empties pickups/patches, resets timers and HUD, and is called from `startMatch()`, `returnToLobby()` and `finishRound()`.
- **Timed buff HUD (`updatePowerHud`)**: caches `any/buff/time/turbo/tape`; updates `#powerStrip` visibility, `#powerBuff[data-type]` + icon (`POWER_ICON_SVG`), name, remaining time to 0.1s, meter width, `aria-label`, and toggles `#powerTurbo` / `#powerTape`. Shown only while the human is alive and in `countdown`/`playing`/`finishing`; `startMatch`, `finishRound`, `eliminate`-driven updates and `returnToLobby` clear it.
- **Glue slow in bots:** `steerAroundGlue(p, sx, sy, safe)` checks live patches against the desired heading (line-segment distance ≤ `46 + 0.3×radius`); if the straight path would cross (or the bot is inside) a patch, it blends 0.55 forward + 1.05 perpendicular toward the side that is farther from the patch, picks the first side whose 72px probe stays inside `safe − radius − 18`, and falls back to the original heading only when neither side is safe. Applied only when edge `urgency === 0`.
- **Correction Tape edge cases:** two players clamped to the same saved point still separate sanely because `resolveCollision` now handles exact coincidence explicitly (`nx=1, ny=0, dist=0.0001` instead of dividing `dx=1` by `0.0001`, a pre-existing explosion bug fixed on 31 Dec). Saved players count as alive for `checkFalls()`'s survivor check, so the one-winner guarantee is unchanged.

**Pacing tuning notes (31 Dec 2026):**
- `START_HW/START_HH` 405/252 → 446/274 keeps the desk inside the 1000×640 logical canvas with room for the wood frame, HUD, and dashed safe-zone label (widest desk edge at x=54…946, y=64…612).
- `SHRINK_FACTOR` 0.82 → 0.90, `SHRINK_START` 6.5 → 13.0, `SHRINK_GAP_START` 5.0 → 8.0, `SHRINK_GAP_STEP` 0.25 → 0.4, `SHRINK_GAP_MIN` stays 2.0. `findForceIndex()` now returns 28; shrink #28 starts at 109.0s and the endgame separation push (`ENDGAME_PUSH=300`) applies as soon as `shrinkIndex >= 28`.
- Bot tuning for the new pacing: dash range stays 46–172px; the strict "target nearer the edge" rule was extended with a neutral attack (own edge < −34px, target edge < 30px, dist < 140px, half chance) plus a 0.42 chance floor when ≤ 3 players remain, so bot-only endgames no longer orbit without dashing; `aiThink` now ticks even when no rival is alive (defensive). Orbit/approach switch moved from 118px to 112px. Result: 8/8 simulated auto matches finished at 105.9–107.2s, and both real-time E2E matches finished at ~106s matchTime.
- If pacing is retuned again, re-run `tests/e2e_cdp.py --only round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink` and confirm `matchTime` stays within the 90–130s assertion in the first test, then re-run `python tests/powerups_e2e.py` (the full-round check asserts ≥ 90s and ≤ 125s).

The result overlay shows **"You win!"** if the local Ink wins, otherwise `<Ink> wins!`; `#statPlace` always shows the **local player's** placement. Standings/winner/KOs/time update accordingly. On the overlay, `Space` and `Enter` activate the focused button normally.

### 3.2 Online Desks — architecture, protocol & room lifecycle (31 Dec 2026)

**Modules / boundaries**
- `sim.js` — **all** gameplay: constants, players/controllers, human inputs, `tryDash` & charge recharge, five power-ups, glue patches, pickups/telegraphs, bots, physics/collisions, desk shrink/endgame, falls, Correction Tape saves, eliminations/KO/placements, winner, match timer/countdown, seeded RNG, state machine (`idle/countdown/playing/finishing/roundEnd`), one-shot `events`, and serializable `snapshot()`. No DOM, canvas, audio, storage or UI code.
- `game.js` — **client only**: canvas renderer, input, audio, particles, HUD/power strip, lobby/picker, Desk Lobby UI, netcode/interpolation, solo `sim` driving, debug hooks. Solo and online share the exact same rules because both use `sim.js`.
- `server.js` — Node static server + WebSocket `/ws` + in-memory rooms + authoritative room/match ticking. Only dependency: `ws`.
- `tests/node/room.test.js` uses real `ws` clients against an in-process server; browser tests use two independent CDP tabs.

**Solo vs online**
- Solo: `startMatch()` creates a local `Sim.createSim({ seed })` with `humans: [selectedId]`, renders `sim.snapshot()`, and advances with the same fixed-step accumulator (`sim.advance(dt)`) at 60 Hz.
- Online: the host's `start` creates a server room simulation with humans = occupied Ink seats and bots elsewhere. The server runs `sim.advance(dt)` at 60 Hz and broadcasts `snapshot()` + drained `events` at 25 Hz. Clients send only `{x, y, dashSeq}`; there is no client-side simulation of online play.
- Existing solo debug hooks operate on the local `sim`; online debug exposes `snapshot()`, `net()` and the test-only `test()` hook.

**Room lifecycle**
1. `create` → server generates a collision-checked 4-char code from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `0/O/1/I`), creates `{code, hostId, members, phase:'lobby'}`, seats the creator in the requested Ink if free else Lime/first free. Server broadcasts a personalized `room` view (`youInk`, `canStart`, six seats).
2. `join` → code normalized uppercase; validates format/existence/phase/capacity (6); requests the client's selected Ink, else first free; if the requested Ink was taken it assigns the first free Ink and sends a `notice` (e.g. “Pink was already taken, so you’re playing as Orange.”). First message wins any Ink race; later requests get `error: ink_taken` plus a refreshed room.
3. Desk Lobby: `selectInk` moves a member to any free Ink (old one becomes open); `leave` removes them. Host role = earliest-joined remaining human after a host removal. Empty room → destroyed.
4. Host `start` → server creates the authoritative sim with occupied seats as humans, others bots; increments `epoch`, resets `seq`, broadcasts `room` (phase match) then the first `state` (countdown 3.0s). All clients enter the game screen from that state; movement/dash messages are ignored until the sim is `playing`.
5. During `playing`: server tick loops rooms, broadcasts at 25 Hz. Snapshots carry `{epoch, seq, snapshot, events}`; clients ignore duplicate/stale seq and reset buffers on epoch change. Inputs only set movement/dash sequence; the sim owns charge/cooldown validation.
6. `roundEnd`: host may `rematch` (new sim, same current human seats, bots refilled, epoch+1) or `toLobby` (phase lobby; everyone returns to seat selection). Non-host can `leave`.
7. Disconnect in lobby: remove member, free Ink, migrate host, broadcast, destroy if empty. Disconnect in match: immediately `sim.setController(ink, 'bot')` (six erasers remain), migrate host if needed, broadcast room. No mid-match rejoin; the dropped browser shows “Connection lost…” and returns to the main lobby.
8. Empty rooms are removed; rooms are in memory only. No accounts/database/chat/matchmaking.

**Protocol (JSON, `v: 1`)** — see README for the full table. Client messages: `create`, `join`, `selectInk`, `start`, `input`, `rematch`, `toLobby`, `leave`, `test` (test mode only), plus `ping`. Server messages: `hello`, `room`, `state`, `notice`, `error`, `left`, `pong`. Input `dashSeq` is monotonic; the sim consumes each sequence once and only fires when a dash charge is available, so duplicates/stale requests cannot stack dashes.

**Server hardening**
- Static files: URL-decoded path resolved under `ROOT`; rejects traversal/hidden files/`node_modules`/`tests`/`server.js`/`package*.json`; MIME allow-list; GET/HEAD only; single-range support for video; `X-Content-Type-Options: nosniff`.
- `/health` returns 200 `{ok:true}`; `/ws` GET returns 426; other methods 405.
- WebSocket: 4 KB `maxPayload`, binary frames rejected readably, token-bucket rate limit (burst 240, refill 140/s, repeated abuse closes), app-level version check, message/type/ink/code validation, ping/pong heartbeat terminates unresponsive sockets.
- Test hooks (`test` action `advance`/`skip`) exist only when `ERASER_TEST=1`/`NODE_ENV=test`; otherwise they return a forbidden error. No debug controls are exposed in normal production play.
- Server seeds: production uses `crypto.randomInt`; test-mode servers use a deterministic sequence (base 20261231) so browser rounds/playback are repeatable.

**Online client rendering**
- Buffer keeps the latest 24 authoritative snapshots with receive timestamps. Remote players/desk are interpolated ~100 ms behind (`INTERP_DELAY=0.1`); the local player renders from the newest authoritative state with a light visual smoothing factor (never affecting outcomes/cooldowns). Snapshot `time` drives ambient animations continuously between packets.
- One-shot `events` (`count`, `go`, `dash`, `dust`, `glue`, `pickup`, `expire`, `tape`, `bump`, `warn`, `shrink`, `eliminate`, `finish`) drive all client audio, feed lines, float texts, particles/shake and confetti exactly once; online clients never simulate kills or pickups locally.
- Client identity: `humanId` is set from the room's `youInk` (not the picker after joining); roster `YOU`, local smoothing, HUD/power strip, dash button, result title/placement row all use that.

**Background words (Part 2)**
- `index.html` contains a single `<div class="lobby-words" aria-hidden="true">` inside `#lobby` with exactly two spans: `AnuragR3k` (display font) and `RRGZO` (body font), nothing else.
- CSS (appended at the end of `styles.css`): `.lobby-words { position:absolute; inset:0; z-index:0; overflow:hidden; pointer-events:none; user-select:none; contain:strict; }`; words are `#fff`, opacity `0.26`/`0.22`, rotations −6°/4°, positioned in open background areas (desktop: left 58%/59.5%, top 150px/322px; tablet: 56%/58%, top 118px/180px; phones: top-right of the hero at `right:6px/10px`, top 58px/86px). No animation.
- `.lobby > .hero, .lobby > .picker { position: relative; z-index: 1; }` places all lobby content above the words. The existing `.lobby::before` grid (z -2), `.lobby::after` lime disc (z -1), body background, colours, cards, panels and typography were not modified. The layer is clipped (`overflow:hidden`) so it can never add horizontal/vertical scrolling; verified at 390 px and desktop.
- Because the layer lives inside `#lobby`, it is hidden with the lobby during the Desk Lobby/in-match screens; it is never inside `#gameScreen` or the canvas, and `decor_e2e.py` checks that.

**Multiplayer deployment notes**
- Single Node service, Node 18+, `npm install && npm start`, `PORT` env (default 8000), bind 0.0.0.0, `/health` for probes.
- Vercel static/serverless is **not** suitable for multiplayer; use a long-running Node host (local, Render, Railway, Fly.io, VPS/container) that supports WebSocket upgrades.
- In-memory rooms → single instance; a restart drops rooms. Scaling horizontally would need shared room state/pub-sub (out of scope).
- `ERASER_TEST` must stay unset in production.

**Render.com deploy (verified hosting recipe)**
1. Push the project (or parent repo) to GitHub/GitLab/Bitbucket; Render deploys from Git. `render.yaml` at the project root defines a single `web` service (`runtime: node`, `npm ci` / `npm start`, health check `/health`, `NODE_VERSION=20`).
2. Dashboard alternative: **New + → Web Service** (not Static Site) → repo → Root Directory `eraser-shove` if it is a subfolder → Build `npm ci` → Start `npm start` → Health Check `/health` → one instance.
3. Environment: `NODE_VERSION=20` only. Do not set `PORT` (Render provides it), `ERASER_TEST`, or `NODE_ENV=test`. The server binds `0.0.0.0`; WS uses the same origin (`wss://<app>.onrender.com/ws`), so no extra proxy/route config.
4. Open `/` and check `/health` → `{"ok":true}`. Create a Desk and test in two browser tabs.
5. Free plan sleeps after inactivity (slow first load, rooms dropped on restart). Use a paid always-on instance for reliable rooms. Never scale above one instance. Blueprint: commit `render.yaml`, then Render **New + → Blueprint**.

---

## 4. File Map

| Path | Role |
|---|---|
| `index.html` (~308 lines) | Page shell: topbar (brand without kicker), `#menuScroll` holding page 1 (`#lobby`: site pill, hero info, match-stats card, picker, lime Start button, Play with Friends card, scroll hint, decorative words layer) and page 2 (`#creditsPage`: lime feedback links + dark RRGZO/Anurag credits), **Room Lobby** view, game HUD/roster/power-up strip/stage, result overlay, How to Play modal, `<noscript>`; `#characterGrid` is populated by JS; loads `sim.js` before `game.js`. |
| `styles.css` (~4400 lines) | Complete design system: fonts, tokens, legacy lobby rules, **main-menu redesign block at the end** (`#menuScroll` snap pages, `.lobby-inner`, site pill, match-stats card, compact right-column picker/start/friends, credits split page, responsive desktop/tablet/phone/short-screen rules), character cards, **room lobby/seats**, **lobby words layer**, game HUD/roster/**power-up strip**/stage, overlays, modal, touch controls (incl. **DASH charge pips**), reduced motion. |
| `sim.js` (~1447 lines) | **Shared gameplay simulation** (browser global `EraserSim` + Node `require`): constants, seeded RNG, players/inputs, dashes/charges, power-ups, pickups/patches, bots, collisions, desk schedule, falls, eliminations/placements/winner, events, snapshot. No DOM/UI. |
| `game.js` (~3360 lines) | Browser client in one IIFE: canvas rendering, input, audio, particles, HUD/power strip, main menu/picker, **menu scroll-snap paging + match counters**, Room Lobby UI, netcode/interpolation, solo simulation driving, debug/test hooks. |
| `server.js` (~945 lines) | Node 18+ single service: safe static files, `/health`, **`/api/stats` + `/api/stats/record` with JSON-file persistence**, WebSocket `/ws`, protocol validation/rate limits/heartbeat, in-memory rooms, authoritative 60 Hz ticking + 25 Hz snapshots, **online match counting at roundEnd**, host migration/disconnect-to-bot, test-mode hooks. |
| `package.json` / `package-lock.json` | `npm start` / `npm test` (sim + room + stats tests); only production dependency `ws`. |
| `render.yaml` | Optional Render.com Blueprint: one Node web service, `npm ci`/`npm start`, health `/health`, `NODE_VERSION=20`. |
| `.gitignore` | Ignores `node_modules/`, `.env`, logs and Python test caches. |
| `README.md` | Player/developer overview, controls, power-up table, online Desks, protocol, deployment, background words, accessibility, testing, debug, scope. |
| `HANDOFF.md` | This document. |
| `assets/characters/{lime,cyan,orange,pink,violet,yellow}.png` | Transparent cut-outs of the six Inks (355px tall; background matte removed, lime fringe neutralized, gap between legs cleared). |
| `assets/video/ink-turnaround.mp4` + `ink-turnaround-poster.jpg` | Supplied 4s Coach Ink turnaround loop and poster, used in the lobby card. |
| `assets/reference/ink-reference.jpg` | Original supplied Ink reference. |
| `assets/fonts/bowlby-one-latin.woff2`, `dm-sans-latin.woff2` | Local Google Fonts (SIL OFL): Bowlby One display, DM Sans body. |
| `tests/cdp_client.py` | Reusable Chrome DevTools Protocol `Tab` helper (cache disabled, mouse, keyboard, touch, screenshots, errors). |
| `tests/e2e_cdp.py` | 19-check standalone CDP smoke suite (not pytest). |
| `tests/powerups_e2e.py` | 12-check focused CDP suite for the five power-ups, pickup spawning/safe-zone/despawn, HUD strip, cleanup, bot pickup play, full-round pacing/winner and responsive strip layout. |
| `tests/multiplayer_e2e.py` | 6-check two-tab online Desks browser suite: create/join/share/copy/errors, Ink uniqueness/swapping, host start/bots, authoritative movement/dash/state sync, identical results, rematch/lobby/leave, host disconnect → bot seat + migrated controls, offline fallback, responsive Desk Lobby. |
| `tests/decor_e2e.py` | 3-check lobby background-word suite: exactly two white words in the aria-hidden layer, placement/overflow, unchanged existing background layers, absent during play/in the game screen/canvas. |
| `tests/node/sim.test.js` | Node shared-simulation tests: seeded determinism, six-seat setup, countdown/input gating, authoritative dash dedupe, power-ups/pickups/tape, spawn rules, disconnect-to-bot, full-match one winner/placements/cleanup, event emission. |
| `tests/node/room.test.js` | Node room/protocol tests with real WebSocket clients: health/static/path traversal, version/bad messages, create/join/codes/reassignment/full/in-progress, Ink races, host start/bots, sync/dash/power-ups, disconnects/host migration, rematch/lobby, empty cleanup, heartbeat/rate limits, test-hook gating. |
| `tests/README.md` | Test prerequisites, commands, coverage, notes. |

Not present by design: bundler/build config, database, CI config, git repository. `node_modules/` exists locally after `npm install` and is ignored. Multiplayer is a single Node service; rooms are in memory.

---

## 5. Architecture

### 5.1 State machine (`sim.js`; UI screens in `game.js`)

`countdown → playing → finishing → roundEnd` (plus `idle` before a match; the client adds `lobby`/`deskLobby` screens).

- **countdown**: 3s (3 → 2 → 1) with `count` events; physics frozen; entering playing emits `go` and the client shows `GO!` for ~0.5s.
- **playing**: `matchTime` advances via `stepPlaying(dt)` (shared by solo rAF, server ticks and debug `advance()`): power timers → pickup spawning → players (input/bots, glue slow, dash charges, movement, grace clamp, collisions) → pickup aging/collection → desk shrink → pickup/patch prune → falls → effects. `sim.tick(STEP)` runs this as a fixed 60 Hz step; `sim.advance(dt)` accumulates wall-clock deltas into fixed steps.
- **finishing** (~1.25s): physics frozen; `finishRound()` clears pickups, patches, buffs, charges; the client plays the `finish` event (winner float text, confetti, win jingle), then `roundEnd` emits.
- **roundEnd**: result overlay shown (solo Rematch/Change Ink; online host Rematch/Back to Desk Lobby or guest Waiting/Leave); no timers advance.
- **Solo setup:** the client's `startMatch()` creates `Sim.createSim({seed})`, calls `sim.startMatch({ humans: [selectedId], seed })`, resets client effects/HUD, draws the returned countdown snapshot and blurs the active element.
- **Online setup:** the server's room start does the equivalent with every occupied Ink as a human; clients receive `state` messages and enter the game screen from the countdown snapshot. Client `humanId` comes from the room's `youInk`.
- **round reset:** `sim.startMatch()` resets players/desk/pickups/patches/timers, winner, events and debug bot/auto flags; the client separately clears particles, float texts, fallers, feed and the power strip.

### 5.2 Input

- Keyboard listener on `window`: movement keys tracked in a `Set`; `Space` during `playing` requests a dash; GAME_KEYS/Space are `preventDefault`ed only while the game screen is live (`countdown`/`playing`/`finishing`) so Space never re-clicks gameplay buttons. On `roundEnd`, Space is intentionally **not** prevented so it activates Rematch/Change Ink natively. Editable targets (desk code input) are excluded from gameplay key handling.
- Solo: each frame `computeInputVector()` feeds `sim.setHumanInput(humanId, x, y)`; Space/`#dashBtn` calls `sim.humanDash(humanId)`. Online: the same vector is sent (at most on change, on dash, and every 100 ms while playing) with a monotonic `dashSeq`; the server calls `sim.applyInput` and validates charges/cooldowns.
- Blur/visibility/pagehide clear keys and reset joystick input; online sends a zero vector so the Ink stops promptly.
- Touch: `#joystick` pointer capture sets normalized `joy.x/joy.y`; `#dashBtn` pointerdown dashes. `body.touch` is set at init when `(pointer: coarse)`, and also on the first touch pointerdown for hybrid devices. Gameplay input supports WASD/arrows, not just left/right.
- Countdown/`roundEnd` Space presses are ignored for dash until the state is `playing`. Dashboard/Desk Lobby typing and buttons are normal browser controls.

### 5.3 Physics & collision

- Normal acceleration `1900`, drag `7.2` (terminal ≈248 px/s in 60Hz Euler steps); dash sets velocity 860 (1118 with Turbo Tip), drag `5.2` for 0.22s. Non-dash acceleration is multiplied by `RUBBER_SLOW_MUL` (0.88) when Big Rubber is active and by `GLUE_SLOW_MUL` (0.65) while `glueSlow > 0`.
- `tryDash(p, dir)` (state `playing`, alive, `dashCharges > 0`): spends one charge, resets `dashCooldown = 1.3`, consumes Turbo Tip, drops a glue patch if the Glue Stick buff is active, spawns dust and plays `dash`.
- `resolveCollision(a, b, dt)`: radius-sum overlap (`a.radius + b.radius`, base 31, rubber 41.85), separation 50/50; exact-coincidence case uses a fixed normal (`nx=1, ny=0`, `dist=0.0001`) so players never explode off the desk; restitution 1.0 with `pushToA = j × b.outMul × a.inMul`, `pushToB = j × a.outMul × b.inMul`; once-per-dash bonus `DASH_BONUS × (turbo?1.5:1) × attacker.outMul × target.inMul` (recoil 0.22×); endgame push once `desk.shrinkIndex >= FORCE_INDEX`; last-hit timestamps, flash/particles/shake/sound.
- Eraser heading angle lerps toward travel direction + π/2 (wide side leads); character sprite is drawn upright with a lean based on vx.
- Correction Tape grace: `keepInsideGrace(p)` runs right after position integration while `p.tapeGrace > 0`, clamping to `tapeBounds()` minus 12px and zeroing outward velocity; `checkFalls()` skips anyone with grace and calls `saveWithTape()` instead of `eliminate()` when a fallen player holds tape.

### 5.4 Desk shrink, endgame & winner guarantee

- Constants near top of `game.js`: `START_HW=446`, `START_HH=274`, `SHRINK_WARN=2.4`, `SHRINK_DUR=1.15`, `SHRINK_FACTOR=0.90`, `SHRINK_START=13.0`, `SHRINK_GAP_START=8.0`, `SHRINK_GAP_STEP=0.4`, `SHRINK_GAP_MIN=2.0`; `FORCE_INDEX` computed as first n where `(hw+pad)^2 + (hh+pad)^2 < R^2` (=**28**; `R=31` base radius is intentional here because desk collapse is defined against the base eraser, not buffs).
- `buildShrinkTimes()` schedules `FORCE_INDEX + 2` shrinks so the schedule never runs dry: times start 13.0, 20.6, 27.8, 34.6, 41.0, 47.0, 52.6, 57.8, 62.6, 67.0, 71.0, 74.6, 77.8, 80.6, 83.0, 85.0 … then every 2.0s; #28 at **109.0s** (done 110.15s).
- `deskSizeFor(n)` shrinks by 0.90 per step through `FORCE_INDEX`, then halves each extra step as a fallback.
- After `FORCE_INDEX`, `resolveCollision` adds `ENDGAME_PUSH` (300) separation pressure so two overlapping erasers on a tiny desk always separate and at least one falls — this fixed a real infinite-stall bug.
- `checkFalls()` sorts fallen players by how far past the edge they are; if two go together, the furthest drops first and exactly one survivor remains.
- `eliminate(p)` assigns placement from alive count before removal, credits `lastHitBy` within 3.5s, starts fall animation, spawns particles/float text, adds kill-feed message, plays sound; if one survivor remains it calls `finishRound()`.

### 5.5 Bots (`updateBot`)

- Same movement/dash/pickup rules as the human (no cheating: bots see only the real `pickups`/`patches` arrays and use `tryDash`). Bots steer toward a rival chosen by weighted distance + nearness to the edge; all edge checks use `p.radius` (so Big Rubber bots keep a wider margin).
- Strong inward steering when near or predicted outside the upcoming safe bounds (`getSafeHalf()` uses the post-shrink desk during warning/active shrink). Urgency 1 = in the padding band, urgency 2 = predicted outside the hard margin; urgency ≥ 2 cancels dash requests and pickup diversion.
- Orbit at close range; small sinusoidal wobble for varied paths.
- **Pickup seeking:** `aiPickupT` (0.55–1.2s) re-evaluates a target when `urgency === 0`. `pickupWantedByBot()` skips charges/buffs the bot already holds and pickups it cannot reach before expiry (`PICKUP_LIFETIME − age < telegraph remaining + distance/230 + 0.4`); `pickupInSafeArea()` requires the pickup inside `safe − (radius + 24)` so bots never chase pickups inside the shrink warning zone or near the edge. A found pickup is adopted with 0.9 probability if within 140px, else 0.55 (so diversions stay occasional). Chase steering adds 0.95 weight (0.55 when a rival is within 74px). The target is dropped on pickup removal, expiry, or urgency > 0.
- **Glue avoidance:** when `urgency === 0` and patches exist, `steerAroundGlue()` bends the heading around any rival patch that the next 96px would cross (or that the bot is standing in) toward whichever perpendicular side has a safe 72px probe; if neither side is safe, the original heading wins (survival first).
- **Dash decisions:** `aiThink` ticks every frame (also with no target); dash condition `dashCharges > 0 && aiThink <= 0`, distance 46–172px, landing point 150px ahead inside both `safe − radius − 14` and `desk − radius − 14`, then either edge advantage (`targetEdge > ownEdge + 6`) or a neutral attack (`ownEdge < −34 && targetEdge < 30 && dist < 140`, half chance); chance = `0.62 × clamp(1.25 − dist/230, 0.35, 1) × (0.7 + aiAggro × 0.75)` with a `Math.max(chance, 0.42)` floor when ≤ 3 players remain. Final gate requires `safe.hw > 60 && safe.hh > 45` and re-checks `p.dashCharges > 0` and landing safety. Spare Spring lets bots chain a second dash because the gate is charge-based, and Turbo Tip is consumed by `tryDash` exactly as for the human.
- Randomized per bot: `aiAggro` (0.38–0.78), `aiOrbit` ±1, `aiThink`, `seed`. In `advance()` runs, bots collected and used every power type (e.g. 8 pickups in 52s; patches, turbo dashes, dual-charge springs and Big Rubber all observed).

### 5.6 HUD, result overlay & copy

- HUD DOM updates cached in `hudCache`: time (`m:ss`), alive count, shrink label/value/fill/mode (`Desk holds` → `Shrink in` warning → `Desk shrinking` danger).
- HUD values are read from `view` — the solo live snapshot, or the online authoritative/interpolated snapshot — and still cached in `hudCache`.
- Roster generated per match: all six Inks with avatar, name, YOU tag for the local Ink (solo or online), role, KO count, `.out` on elimination; `syncRoster(snap)` updates KO/out state from authoritative state/events.
- **Power-up strip (`#powerStrip`)**: sits inside `.hud` in normal flow after `#roster`; `hidden` whenever the human holds nothing. Slots: `#powerBuff` (`data-type` = spring/rubber/glue, `#powerBuffIcon` inline SVG from `POWER_ICON_SVG`, `#powerBuffName`, `#powerBuffTime` like `5.9s`, `#powerBuffFill` meter, aria-label "Name, N.N seconds left"), `#powerTurbo` (static inline SVG bolt, label "Turbo Tip charge ready: your next dash is boosted"), `#powerTape` (static inline SVG tape dispenser, label "Correction Tape charge ready: saves your next fall"). `updatePowerHud(force)` caches `any/buff/time/turbo/tape`; called each playing frame, from `advance()`, `startMatch()`, `finishRound()`, `returnToLobby()` and `grantPower`.
- **DASH button**: `updateDashButton()` now derives `--ready` from charge counts. Single charge behaves as before. With Spare Spring (`maxDashCharges = 2`) it toggles `.dual` (shows `#dashPips` two dots: `.on`, `.charge` with a `--p` conic fill, or off), `--ready` is the combined fill of both charges, `aria-label` becomes "Dash, N of 2 charges ready"; `.ready` is true whenever at least one charge is available.
- **Kill feed announcements:** `addFeedMessage` is used for pickup grabs (human: "You picked up Spare Spring — Two dash charges for 6 seconds."; bots: "<Name> grabbed <Power>."), tape saves ("Your Correction Tape snapped you back from the edge!" / "<Name>'s Correction Tape snapped them back from the edge.") and human buff expiry ("<Power> wore off."). The feed is `aria-live="polite"`, already the project's a11y convention for round events; it also persists visually for ~3.8s. `clearFeed()` runs on startMatch/returnToLobby.
- `showResult(snap)` sets `--champ` color on card/badge, champion sprite, title (`You win!` only when the local Ink won, else `<Name> wins!`), subtitle (local win line or winner + local placement), stats (winner KOs, match time, **local placement**), ordered standings rows with exactly one `.you`, builds 42 DOM confetti spans (skipped under reduced motion), shows overlay and focuses Rematch/Leave Desk on the next frame.
- **Online result controls:** `applyResultButtons(room)`/`updateResultControls(room)` show host/solo Rematch (enabled) plus **Back to Desk Lobby** (online host) or **Change Ink** (solo); online guests see disabled **Waiting for host…** and **Leave Desk**. Host migration while the overlay is open refreshes these controls and moves focus off a now-disabled Rematch.
- **Desk Lobby DOM:** `renderDeskRoom` sets the code/share link and host/guest status; `renderDeskSeats` renders six seat buttons with sprite/name/tags (YOU/HOST/PLAYER/OPEN+BOT), `aria-pressed`, descriptive labels and `disabled` for taken Inks; `copyDeskCode` writes the code (clipboard API + `execCommand` fallback) and announces in `#copyCodeStatus` (`role=status`). Seat focus is preserved across re-renders; initial focus goes to Start (host) or the local seat (guest).
- Kill feed: top-left DOM list, max 4 items, each fades after ~3.8s; human elimination adds a second “You're out” message.

### 5.7 Rendering

- One canvas, logical 1000×640, DPR capped at 2; CSS size fitted by `fitStage()` into `#stageWrap` (ResizeObserver + resize). `setupCanvas()` re-allocates backing store when DPR changes.
- Draw order: backdrop (chalkboard, faint grid, doodles, vignette) → desk (shadow, wood frame, laminate top with grain/sheen/doodles, inner edge, label, shrink safe-zone outline) → **glue patches (`drawPatches`, clipped to the desk top rect, under pickups)** → **pickups (`drawPickups`, on the desk beneath players)** → alive players by y → falling players → particles → floating texts. Subtle screen shake from `shake`.
- **Pickups (`drawPickups`, `drawPickupIcon`):** telegraph (< 0.8s) = type-colored dashed ring at `PICKUP_ICON_R + 8`, inner disc growing with progress, four landing crosshair ticks; active = soft desk shadow, bobbing (skipped under reduced motion) coloured radial plate radius 21 with dark outline + highlight arc, then a procedural white/dark stationery icon: turbo = lightning bolt, spring = three stacked coil loops, rubber = chunky eraser block, glue = glue stick with drop, tape = correction tape dispenser with reel and strip. Alpha fades in the last 1.6s with a blink pulse (static under reduced motion).
- **Glue patches (`drawPatches`):** cached-free loop per patch with a wobbly 24-segment blob gradient (light yellow-green to darker rim), dark-green rim stroke, white specular arc + gloss ellipse, four bubbles with highlights drifting slightly over time (static under reduced motion); alpha fades in over 0.12s and fades out over the final second. Clip uses the same `frame`/`radius` math as `drawDesk`.
- **Eraser puck (`paintEraser(p, heavy)`):** extruded side, top gradient, white paper sleeve band, bevel + ink stroke; Big Rubber passes `heavy=true` for thicker outline strokes (3.6px edge, 2.6px bevel) plus a light inner weight ring. Drawn with `ctx.scale(p.scale)` so rubber scales it ×1.35. A lit Turbo Tip bolt (amber fill, glow shadow) is drawn on the local forward edge while `p.turbo > 0`.
- **Charge rings (`drawDashRing`):** scaled by `p.scale`; normal = single radius-40 ring (ready pulse / white refill arc); Spare Spring = inner radius-40 ring (first charge) + outer radius-47.5 cyan-accented ring (second charge), each full when available, partial while its charge is recharging, empty otherwise.
- **Player decorations (`drawPlayer`):** normal dash trail or amber-white comet trail + spark lines for `dashTurbo`; pink radial aura while Big Rubber is active; green sticky base ellipse while Glue Stick is active; dashed indigo + thin white halo at radius `44/47.5 × scale` while Correction Tape is charged; green sticky tint + droplets at the feet while `glueSlow > 0`; shadow, rings, eraser, Ink (86px × scale, bob reduced under reduced motion), `YOU` tag above the scaled Ink, then flash ring for collision (`flash`) or a larger white/indigo double ring for `tapeFlash`. Fallers use `(1 − 0.24u) × scale`.
- Characters: `paintInk` draws cut-out sprite (86px tall) at feet with bob and lean; fallback vector sketch if image fails. `YOU` tag floats above human.
- Particles: dust (radius/scale aware), stars, crumbs, rect confetti, plus tape-save sparks via `spawnImpact`; float text uses Bowlby One with ink stroke.
- CSS-driven pieces: background, cards, HUD, power-up strip, overlays, modal, confetti overlay, touch controls, DASH pips; sprites loaded via `Image` preload before `init()`.

### 5.8 Audio

- Pure Web Audio synthesis in `game.js` (`unlockAudio`, `tone`, `noise`, `playSound`) — no audio files.
- Sounds: click/select/beep/go/dash/bump/fall/warn/shrink/win, plus (31 Dec 2026) `pickup` (rising triangle 660→990 Hz + sine 1320 Hz chime), `glue` (low 180→88 Hz sine squelch + short low-pass noise), `tape` (band-pass 2800→950 Hz snap noise + 480→780 Hz triangle zip), `expire` (soft 520→340 Hz sine + 390→260 Hz triangle fall). All respect `muted` (early return in `playSound`/`tone`/`noise`). `pickup` plays for any collection (human or bot), `glue` at every patch drop, `tape` only on a tape save, `expire` only when the human's timed buff ends naturally.
- AudioContext created lazily on user gesture; all calls fail silently if unavailable. Mute state and selected Ink live in `localStorage` (safe-fail if storage blocked). Sound button at top-right toggles `.muted` + aria-label.

### 5.9 CSS structure

- Design tokens in `:root`: lime `#ccff00`, ink `#0b0d0c`, cream paper `#f3eedf` / `#fffdf4`, chalk `#f8f2dd`, chalkboard `#0f211d` / `#091512`, panel `#182e29`, player colors, fonts.
- Layout sections: topbar → lobby/hero/coach card/picker → game/HUD/roster/stage/overlays/touch controls/footer → result overlay → modal → responsive queries → reduced motion.
- Breakpoints: `1120px` (picker 6→3 cols), `920px` (coach hidden, single-column hero), `760px` (compact HUD/mobile grid/modal stack), `680px` (avatars/KO hidden in roster, result overlay stack, single-column standings), `560px` (phone tightening), `370px` (picker 2 cols).
- Size queries: short desktop `(max-height: 900px) and (min-width: 769px)` for fitting the lobby; short portrait/tall-narrow tweaks for 768×1024; touch in-game hides topbar and expands game to `100dvh`.
- Touch controls: fixed joystick 112px, DASH 90–98px (≥44px targets), `.ready` state via `--ready` conic-gradient; `.dual` shows `#dashPips` (two 10px dots at top-right of the button; `.on` lime, `.charge` conic fill via `--p`, otherwise dim).
- **Power-up strip styles** (immediately before `.stage-wrap`): `.power-strip` is a centred wrapping flex row (`gap: 6px; margin-top: 6px`), `.power-slot` is a pill (`min-height: 26px`, dark translucent background, `--pc` per-slot accent, thin coloured border, icon badge + name + time/meter), `.power-meter` is a 2px bottom bar. `[hidden]` rules force `display:none`. Under `max-width: 760px`, `body.touch`, and `max-height: 460px` the strip tightens (smaller gaps/padding/icons, `.power-sub` hidden on touch/short screens) so it stays compact in 390×844 portrait and 844×390 landscape. Measured with all three slots active: 1120×29 at 1440×900 (arena 1022×654), 374×24 at 390×844 (arena 374×239), 810×23 at 844×390 (arena 409×262); no overlap with HUD top, roster, arena, joystick or DASH.
- `.how-tip` style for the How to Play stationery tip (dark green text on translucent lime card for readable contrast against the cream modal).
- Do not remove JS-reliant classes: `.hidden`, `.char-card.selected`, `.roster-chip.out`, `.shrink-status.warning/.danger`, `.dash-btn.ready`, `.dash-btn.dual`, `.dash-pips i.on/.charge`, `.confetti span`, `.feed-item.fade`, `.countdown span.go`, `.seat-card.you/.host/.occupied/.empty`, `.seat-tag.you/.host/.player/.open/.bot`, body classes `in-game`, `playing`, `touch`, `desk-active`.
- **Online desk styles** (end of `styles.css`): `.desk-section` panel + `.btn-desk` variants/`.desk-code-input`/`.desk-msg`; `.desk-lobby` header/code/share/seats/status/foot; `.seat-card` colored cards + tags/check; `.result-feedback`; `.sr-only`. Responsive: 6 seat columns by default, 3 ≤760px, 2×3 ≤560px, compact 6-column row on short landscape (`max-height:460px`); short desktop (`max-height:800px`) compacts the main desk section + picker so 1280×720 still fits. Measured Desk Lobby: 1440×900 seats 6×78px; 390×844 2 columns, 64px rows; 844×390 6 columns, 52px rows (content ends ~206px). Touch joystick/DASH live inside `#gameScreen`, so they never show in the Desk Lobby.
- **Lobby words layer:** `.lobby-words` is an absolute inset layer (`z-index:0`, `overflow:hidden`, `contain:strict`, pointer-events/user-select none); `.lobby-word` is `#fff`, opacity 0.26/0.22, display font / body font, rotated; `.lobby > .hero, .lobby > .picker` get `position:relative;z-index:1`. Existing `.lobby::before`/`::after` background layers are untouched. Phone variants put the words top-right of the hero; no animation; no overflow.
- Full descriptions and per-viewport metrics: see section 7 and agent reports summarized below.

### 5.10 Character assets

Generated by the user in Google Flow from the supplied reference. The variation sheet (`Mascot_character_variation_sheet_df35981e.png`) is a 3×2 grid on lime `#CCFF00`; each cell was matted into `assets/characters/*.png`:

- Flood-fill background removal from cell borders with threshold ~42 RGB distance; largest foreground component kept.
- Enclosed background gap between the legs removed (otherwise a lime patch stayed inside the silhouette).
- Boundary pixels decontaminated using nearest-interior color + coverage alpha; no outer dilation ring.
- Lime bounce light/fringe neutralized to neutral gray on non-lime Inks (and below row 300 on Lime only, preserving the lime jacket).
- Yellow sprite is wider than the others (214px vs ~212px) because its arm/jacket pose extends further; that is expected.
- Sprites are transparent RGBA; the `#cccc00`-style lime jacket pixels and white eyes are original render colors.

### 5.11 Shared simulation module (`sim.js`)

`sim.js` is a UMD-style module: `window.EraserSim` in the browser and `module.exports` in Node. `createSim({seed})` returns an instance with `startMatch`, `tick(STEP)`, `advance(dt)` (fixed-step accumulator), `applyInput`, `setHumanInput`, `humanDash`, `setController`, `snapshot`, `drainEvents`, and debug mutators. It owns the state machine, seeded RNG, desk schedule, power-ups/pickups/patches, bots, collisions, falls/tape saves, eliminations/placements/winner, timers and one-shot events. `game.js` renders `snapshot()` and translates events into audio/feed/particles; `server.js` broadcasts `{epoch, seq, snapshot, events}`. There is no copy of gameplay rules in the client or server.

### 5.12 Node service, rooms & netcode (`server.js`)

- `createDeskServer({testMode, manualTick, seed, quiet})` builds an HTTP server (static + `/health`) and a `ws` server on `/ws`; `listen(port, host)` is promise-based; `close()` clears timers/sockets/rooms. `require.main === module` starts it from `PORT`/`HOST`.
- Room object: `{code, hostId, members: Map<clientId, conn>, phase, sim, seq, epoch, createdAt}`. Each conn stores `{id, ws, room, ink, joinOrder, isAlive, token bucket}`. Room view includes the personalized `youClientId`/`youInk`/`canStart` and six seats.
- One 60 Hz interval advances every match room through `sim.advance(dt)`; a 25 Hz broadcast sends snapshots + drained events. `manualTick` disables intervals for in-process Node tests, which use `stepSim(seconds)` for deterministic ticks.
- Host controls: `start` (lobby only), `rematch` (roundEnd only), `toLobby` (roundEnd only). Room `epoch` increments per match; `seq` resets. Test-mode `test` actions: `advance` (fast-forward through roundEnd, drops events) and `skip` (fast-forward countdown), both rejected unless `ERASER_TEST=1`/`NODE_ENV=test`.
- Heartbeat: ping every 15s; unresponsive sockets terminated; close removes the member using the room rules (free Ink/migrate host in lobby; setController bot + migrate host in a match; destroy if empty).
- Static safety, message limits, rate limiting and version checks are listed in section 3.2.

### 5.13 Online client rendering & interpolation

`handleStateMessage` rejects duplicate/stale `seq`, resets on `epoch`, pushes `{t: performance.now()/1000, snap}` into a 24-entry buffer, processes events once, syncs roster, and either starts the game screen (first state/epoch) or updates the result overlay. Each rAF: `buildOnlineView` interpolates desk `hw/hh` and remote player positions/angles at `now - 0.1s`, copies discrete fields (charges, buff, alive, etc.) from the latest snapshot, and lightly smooths the local player's rendered position/angle toward the newest authoritative state (snap if >140px). Local movement input is sent on change, on dash, and every 100 ms while `playing`. The client never runs physics for online seats; solo still drives `sim.js` locally.

### 5.14 Online probability/edge-case notes

- Test-mode deterministic seeds: base `20261231`, incremented per match/rematch. Production uses `crypto.randomInt` seeds.
- `setController(ink,'bot')` keeps the player state (position/charges/buff) and just switches control; the bot logic starts steering on the next tick and the match continues with six erasers.
- Leaving the Desk Lobby sends `leave` and closes the socket; the server frees the Ink. Leaving a live match is not offered in the UI (closing the tab navigates the disconnect rules).
- `?desk=CODE` is prefilled on load; joining uses the currently selected Ink if free. `setUrlDesk` keeps other query params (e.g. `debug=1`) and clears `desk` on leave. Host migration/room updates are broadcast as personalized `room` messages; result controls refresh from them.
- `navigator.onLine === false` short-circuits Create/Join with the friendly offline alert, so an emulated offline browser does not emit an app error. A genuinely failed WebSocket handshake is handled by rejecting the connection promise, showing the alert and leaving solo usable; the browser may still log its own network handshake failure.

---

## 6. Design Tokens & Content Reference

### The six Inks

| id | Name | Role | Accent | Dark | Light | Sprite |
|---|---|---|---|---|---|---|
| `lime` | Lime | Team Captain | `#ccff00` | `#8fbf00` | `#ecff8f` | `assets/characters/lime.png` |
| `cyan` | Cyan | Tech Whiz | `#19e3ff` | `#0b97ba` | `#9bf3ff` | `assets/characters/cyan.png` |
| `orange` | Orange | Sports Ace | `#ff8a1f` | `#c35a00` | `#ffc284` | `assets/characters/orange.png` |
| `pink` | Pink | Art Club | `#ff5ca8` | `#c42b75` | `#ffb2d4` | `assets/characters/pink.png` |
| `violet` | Violet | Strategist | `#9b6cff` | `#6439cc` | `#d2bcff` | `assets/characters/violet.png` |
| `yellow` | Yellow | Class Clown | `#ffe14a` | `#bf990c` | `#fff4ad` | `assets/characters/yellow.png` |

Source of truth for gameplay identities/colors is `INKS` in `sim.js`; the browser `CHARACTERS` in `game.js` mirrors those ids/colors and adds roles + sprite paths. Per-card `--c` custom properties are set when `buildPicker()` builds the DOM.

### Key DOM IDs (do not rename)

`lobby`, `gameScreen`, `stageWrap`, `stage`, `gameCanvas`, `playBtn`, `chosenName`, `characterGrid`, `brandLink`, `howBtn`, `soundBtn`, `howModal`, `howClose`, `howOk`, `resultOverlay`, `confetti`, `championBadge`, `championImg`, `resultTitle`, `resultSub`, `statKos`, `statTime`, `statPlace`, `placementList`, `rematchBtn`, `changeBtn`, `resultFeedback`, `timeValue`, `aliveValue`, `shrinkBox`, `shrinkLabel`, `shrinkValue`, `shrinkFill`, `roster`, `countdown`, `killFeed`, `joystick`, `joystickKnob`, `dashBtn`, `dashPips`, `touchControls`, plus (31 Dec 2026) `powerStrip`, `powerBuff`, `powerBuffIcon`, `powerBuffName`, `powerBuffTime`, `powerBuffFill`, `powerTurbo`, `powerTape`.

Online UI IDs: `deskSection`, `deskSectionTitle`, `createDeskBtn`, `joinDeskForm`, `deskCodeInput`, `joinDeskBtn`, `deskMainMsg`, `deskLobby`, `deskLobbyTitle`, `deskRoomCode`, `copyCodeBtn`, `leaveDeskBtn`, `copyCodeStatus`, `deskShareUrl`, `deskSeats`, `deskLobbyMsg`, `deskLobbyStatus`, `startDeskBtn`. Decorative layer: `.lobby-words`, `.lobby-word-a`, `.lobby-word-b` (inside `#lobby`, after the lobby opening tag). `#powerStrip` is inside `.hud` after `#roster`; `#dashPips` is inside `#dashBtn`; `#resultFeedback` is inside the result card actions.

### Original design reference (context only)

`Honeycomb Run`, `Pen Fight`, and `Pillow Fort Fight` were the reference set for the wider *Final Bell* party game. This build implements only **Eraser Shove** from that design; other suggested events (Chalk Hop Duel, Paper Plane Plunge, Tiffin Tower, Bottle Flip Battle, Eraser Knock) are not built.

---

## 7. Verification Snapshot

### Online Desks + lobby background words (31 Dec 2026–1 Jan 2027)

Environment: Node service (`node server.js`) on `127.0.0.1:8000` with `ERASER_TEST=1` for browser test hooks; Chrome headless on `:9222`; portable Node 26.15.1 used for npm install/test (no system Node). These are the final post-fix runs after restarting the Node service with the current `server.js`.

```
npm test                         20 / 20 passed  (~1.4 s, 0 failures)
python tests/decor_e2e.py         3 / 3 passed   (~4.2 s, 0 console errors)
python tests/multiplayer_e2e.py   6 / 6 passed   (~25 s, 0 console errors)
python tests/powerups_e2e.py     12 / 12 passed  (~56 s, 0 console errors, after the shared-sim refactor)
python tests/e2e_cdp.py          19 / 19 passed  (258.5 s, 0 console errors; real-time rounds 97.5 s / 105.9 s matchTime)
```

- **Node tests:** seeded sim determinism, six-seat setup, countdown input gating, authoritative input clamping/dash sequence dedupe, power-up/pickup/tape events, pickup spawn caps/tape eligibility, disconnect-to-bot, a complete match (≥90s, exactly one winner, placements 1..6, effects cleared), event types; server room codes (format/alphabet/uniqueness), create/join/reassignment/full/in-progress, Ink race (first wins, loser error+refresh), host start with bots, state sync/dash dedupe/power-ups online via real WebSockets, host disconnect → bot seat, host migration, rematch/toLobby, empty-room cleanup, heartbeat dead-socket termination, rate limiting, path-traversal denial, protocol version/gating of test hooks.
- **Multiplayer browser (two independent tabs):** create/join by code and `?desk=` URL, copy code live status, host/guest seat tags, Ink swap + disabled taken seats, wrong-format and unknown-code inline alerts, host start with four bots, both clients in the game with correct `YOU`, movement/dash authority, identical `roundEnd` snapshots, result titles/rows/buttons per role, host rematch (epoch+1, all six alive), Back to Desk Lobby, guest Leave Desk, host disconnect → Cyan becomes a bot → guest promoted and gets Rematch/Back to Desk Lobby controls, offline alert + solo fallback, and Desk Lobby layout at 1440×900 (6 columns), 390×844 (2×3), 844×390 (6 compact columns) with no horizontal/vertical overflow and no touch joystick/DASH overlap.
- **Decor:** exactly one `AnuragR3k` and one `RRGZO` in the single `.lobby-words` `aria-hidden` layer, white at computed opacity 0.26/0.22, non-interactive/non-selectable/non-focusable/no animation, different positions in open background areas (desktop 829/202 and 850/383; phone 262/110 and 328/142), no overlap, no overflow at 390 px, existing `.lobby::before` grid / `.lobby::after` lime layer / body paper colour unchanged, and hidden/absent from the game screen during play.
- **Solo re-verification against the shared client:** full 19/19 in 258.5 s. Fast subset: lobby (8), layout at 1440×900 / 1366×768 / 1280×720 (no scroll; arena 870×557 at 1366), match countdown/movement/dash/HUD/shrink states, resilience, mobile portrait (joystick 112px, DASH 90px, arena 374×239, touch dash) and landscape (arena 452×289). Real-time rounds: auto-played match ended at 100.1 s real / 97.48 s matchTime (Lime winner, human 1st, Rematch reset), human-out bot match 109.0 s real / 105.95 s matchTime (bot winner, 6th, Change Ink → Pink). A test-only stale lobby snapshot bug (selected Ink not reflected after Change Ink) was found and fixed before this run.
- **Connection lost:** debug-only `dropConnection()` closes the active socket path without killing the server; the client shows “Connection lost…”, hides the Desk Lobby/result, clears `?desk=`, focuses Play, and solo still starts. Covered by the multiplayer suite.
- **Visual:** Desk Lobby screenshots/measurements at desktop/portrait/landscape; lobby words present but subtle in the open grid areas; existing background untouched.

### Power-ups, pickup system, bot + pacing pass (31 Dec 2026)

Environment: static server PID `2956` on `127.0.0.1:8000` rooted at `eraser-shove\`; headless Chrome on `:9222` with `--user-data-dir=%TEMP%\eraser-chrome --window-size=1440,900`; Chrome was stopped after verification.

```
python tests/powerups_e2e.py   →  Total: 12   Passed: 12   Failed: 0   Time: 49.3s   (0 console errors)
python tests/e2e_cdp.py        →  Total: 19   Passed: 19   Failed: 0   Time: 269.1s  (0 console errors)
```

`powerups_e2e.py` highlights:
- **Turbo Tip:** normal dash 860 px/s vs turbo 1118 px/s (±1.5); `dashTurbo` flag set while dashing, `turbo` charge consumed at dash start, dash charge spent; identical dash collision victim velocity ratio **1.35** (from +30% speed + ×1.5 flat bonus); Turbo applies to the first Spare Spring-funded dash, second spring dash is normal (860); HUD Turbo slot hides immediately after spending; re-pickup pins charge at 1.
- **Spare Spring:** 6.0s buff, immediate 2/2 ready charges, DASH `.dual` + two `.on` pips + "2 of 2" aria-label; two consecutive dashes (charges 2→1→0, cooldown 1.3s restarted each time), third dash rejected during cooldown; after 1.3s charges 1/2 with recharge continuing (pips `on` + `charge`), after a second 1.3s 2/2 with cooldown 0; same-buff refresh back to 6.0s and 2 charges; replaced by Big Rubber → max 1, charges trimmed to 1, HUD only shows Big Rubber; natural expiry → buff cleared, max 1, charges 1, HUD hidden, polite feed "Spare Spring wore off."
- **Big Rubber:** radius 41.85, scale 1.35, outMul 1.4, inMul 0.75; incoming collision Δv ×0.75 and outgoing Δv ×1.4 vs baseline (within 2.5 px/s); normal movement acceleration ratio **0.880** of baseline; HUD 9.0s → 8.9s; expiry restores radius 31, scale 1, out/in 1, HUD hides; collection radius check: a pickup 56px from a rubber human is collected (59.85 reach) while a normal human ignores one at 55px (49 reach).
- **Glue Stick:** one patch dropped at dash start `(380,338)`, ownerId cyan, radius 46, life 6s, Glue Stick buff 8.0s; owner `glueSlow = 0` on own patch; rival `vx` ratio **0.650** of baseline while on patch; slow lingers (0.6s after leaving still > 0, gone by 1.3s); patches 2–4 placed, cap holds at 3 with oldest evicted (ids 2,3,4 at x=360,340,400); standing in all three still gives `glueSlow = 1.2` and the same ×0.65 speed (no stacking); all expire ~6s after the newest drop; a patch at x=930 removed at t=13.55s as desk.hw passed 430 during the first shrink.
- **Correction Tape:** charge pinned at 1 on re-pickup, HUD tape slot + SVG icon visible; ordinary fall from `(500,40,vy=-300)` saved at y≈76 (desk − 12px), outward velocity cancelled and nudged inward (+150 px/s), `tapeGrace ≈ 0.53`, no elimination/placement/KO change, 6 alive, feed announcement, HUD slot hides; alive and inside through grace and afterward. Shrink cut-off: at t≈13.8s (desk shrinking, hw < 415) a player at x=915 is snapped to x≈887 → 889 (next safe half-width − 12px), vx < −100, grace > 0.45, and after the shrink completes (t≈15.4) is alive inside the new desk with 6 alive.
- **Pickup spawn rules:** countdown `advance(2.0)` keeps `matchTime=0`, zero pickups, `nextPickupIn` untouched; natural spawns over 38s (bots frozen, human idle at spawn): first drop **4.00s**, gaps e.g. `[6.58, 7.03, 6.36, 6.08, 7.4]`, max active 2, never duplicate active types, no Correction Tape before first shrink, every newly spawned pickup inside safe zone minus 52px margin and ≥70px from every living player, first pickup last seen at age ≈11.6–11.9 and gone after its 12s lifetime, idle human never auto-collected (70px spacing holds). `rollPickupType()` 300 rolls before first shrink contain no `tape`; after `advance(13.2)` `tape` appears; with `turbo` + `rubber` active, 200 rolls only return `spring`/`glue`/null.
- **Despawn on shrink:** with pickups at (930,338) edge, (500,338) middle and (620,420) near, every 0.1s sample through the first shrink had no pickup outside `desk − 2px`; edge pickup removed at t≈13.5s exactly as `desk.hw` dropped below 430; inside pickups remained.
- **Collection / HUD / a11y:** pickup at 47px collected only after telegraph ended (0.8s; still teleported and uncollected at 0.3s), Spare Spring applied 6s buff + 2 charges, HUD strip visible with buff name/meter/time, polite kill feed "You picked up Spare Spring…", HUD time/meter run down (e.g. 5.9s → 4.9s, meter 99% → 82%), expiry hides strip and announces "Spare Spring wore off."; 47px collects, 55px does not; Turbo HUD slot appears with no timed buff slot; Turbo slot + tape slot SVG counts = 1 each; no emoji in strip.
- **Rematch / lobby cleanup:** with rubber + turbo + tape on human, glue patch from cyan, two pickups on desk and all three HUD slots visible, `rematch()` returns state `countdown`, 0 pickups, 0 patches, all six players buff null / buffTime 0 / turbo 0 / tape 0 / 1 dash charge / max 1 / radius 31 / scale 1 / out 1 / in 1 / glueSlow 0 / tapeGrace 0 / placement null, desk 446×274 index 0, `nextPickupIn=4.0`, HUD strip and slots hidden, DASH not dual, feed empty; `advance(2.0)` keeps countdown frozen; after skip + `advance(0.05)` state playing with no pickups and `nextPickupIn > 3.5`. `lobby()` mid-round clears pickups/patches/buffs/charges/HUD and hides the game screen.
- **Bots (real AI, 48s sim in 0.25s steps, idle human):** a run collected **8 pickups** (types glue, rubber, spring, spring, spring, turbo, rubber, rubber), effect samples 169, patches present in 37 samples, turbo dashes observed, dual-charge spring and Big Rubber observed. (Earlier runs: 6–7 pickups incl. tape; patches/turbo/spring/rubber all exercised.)
- **Full simulated round (auto-human, real bots/pickups):** winner Lime in **107.2s**, alive drops at 54.3/55.3/83.6/87.6/107.2s, exactly one survivor, winnerId matches, `matchTime` in [90,125], pickups/patches empty, all buffs/charges reset, placements 1..6 permutation at roundEnd, result overlay visible, HUD strip hidden and DASH not dual. Additional ad-hoc `advance(1.0)` sampling of **8 auto matches** (different Inks) ended at **105.9, 105.9, 105.9, 105.9, 106.0, 106.0, 106.0, 107.1s** — all well above 1:30 and bounded near 1:50.
- **HUD strip layout (all 3 slots active):** 1440×900 → strip 1120×29 at y=169, arena 1022×654; 390×844 (touch) → strip 374×24 at y=77, arena 374×239, joystick 112px, DASH 90px; 844×390 (touch) → strip 810×23 at y=87, arena 409×262. No horizontal/vertical overflow; strip does not intersect HUD top, roster, arena, joystick or DASH; three visible slots each with one inline SVG icon; name font ≥ 9.5px, time ≥ 8.5px; `aria-label="Your power-ups"`.
- **Manual visual check (screenshots at 1440×900, 390×844, 844×390):** pickup plates (tape, spring) and telegraph marker, glossy green glue patch with bubbles/specular, dashed tape halos, Big Rubber aura + scaled eraser/Ink with heavier outline and pink rings, double spring rings, lit Turbo bolt, HUD strip with Big Rubber 7.7s / Turbo Tip / Correction Tape, kill feed. Found and fixed the How-to modal `.how-tip` contrast (dark green text on translucent lime card). Phone portrait keeps 374×239 arena; landscape 844×390 shows HUD/roster/strip above a 409×262 arena with joystick left and DASH right, no overlap.

`e2e_cdp.py` main suite (re-run after changes; only timing constants/assertions updated for the new pacing, no checks removed):
- Lobby 8 checks unchanged: resources 13 requests all local, fonts + video OK, modal, sound toggle, a11y basics, no debug without `?debug=1`.
- Desktop layout: lobby fits 1440×900 / 1366×768 / 1280×720; arena **870×557** at 1366×768 with no power-ups active; with the power strip active at 1440×900 the arena is 1022×654.
- Match flow: countdown/GO, keyboard movement, dash burst 432.2 px/s at sample time + 1.3s cooldown + second dash, HUD/roster, shrink bar + warning (now waited up to 14s for the 13s first shrink) → danger/shrinking states, character selection applies.
- Real-time round end: **autoHuman match ended in 107.7s real (matchTime=106.24s)**, winner Cyan, human 2nd; Space on focused Rematch reset to countdown/alive 6 and cleared placements; **human-out bot match ended in 105.6s real (matchTime=105.97s)**, bot-win title/subtitle/6th stats, Change Ink → lobby → Pink selected → humanId pink. Test bounds updated to `90 ≤ matchTime ≤ 130` and `ROUND_TIMEOUT=150s`.
- Resilience, mobile portrait (joystick 112, DASH 90, arena 374×239, touch dash cooldown 1.13) and mobile landscape (arena 452×289 when the strip is hidden) all pass with zero console errors.

### Prior build — Takeover re-verification (29 Dec 2026, before power-ups/pacing)

```
Total: 19   Passed: 19   Failed: 0   Time: 152.0s
```

- Fresh full run against the unchanged project files. Server PID `16160` on `:8000`, headless Chrome on `:9222`, Chrome stopped again afterwards.
- Observed this run: lobby resources 13 requests all local; lobby fits 1440×900 / 1366×768 / 1280×720; arena **870×557** at 1366×768; ArrowRight dx **+105.0**, ArrowDown dy **+58.4**, `A` dx **−56.9**; dash burst **557.7 px/s**, cooldown **1.22s**; shrink bar **88% → 67%**; auto-played match **50.9s** real (`matchTime=49.48`), winner Yellow, human 3rd; human-out bot match **49.0s** real (`matchTime=49.38`); mobile joystick 112px, DASH 90px, arena 374×239, touch dash cooldown 1.22; landscape arena 452×289.
- No project source files were changed during takeover verification; only this document was updated.

### Final full E2E run (orchestrator, after all merges)

```
Total: 19   Passed: 19   Failed: 0   Time: 145.2s
```

Highlights from the output:

- Lobby: 8 checks, including modal Escape/Got it/backdrop/focus return, sound toggle, local-only resources (13 requests, all local; fonts + video OK), no console errors.
- Layout: lobby fits **1440×900, 1366×768, 1280×720** with no horizontal/vertical scroll and all six cards inside the viewport; arena **870×557** at 1366×768, all within viewport.
- Input: ArrowRight dx **+102.9px**, ArrowDown dy **+97.2px**, `A` dx **−69.9px**; dash burst speed **469.5 px/s**, cooldown **1.18s**, recovered then second dash works.
- HUD: shrink bar **84% → 64%**, warning → danger states verified; roster 6 chips, 1 YOU chip.
- Auto-played match: ended **44.9s** real (`matchTime=43.47`), winner Pink, human 2nd, valid 1–6 placements, overlay+standings+confetti, **Space on focused Rematch** reset to countdown/alive 6.
- Human-out bot match: human drove off with ArrowUp (6th, kill feed “out”), bots finished in **49.0s** real (`matchTime=49.51`), bot-win title/subtitle/6th stats verified, Change Ink → lobby, Pink selected → humanId pink.
- Mobile 390×844: joystick **112px**, DASH **90px**, arena **374×239**, real touch tap on DASH triggered a dash (`cooldown=1.12`).
- Mobile landscape 844×390: arena **452×289**, no overflow, DASH touch-sized.
- Resilience: double-click Play leaves one clean countdown; `blur` and stray Escape during play don’t break the match.

### Earlier visual subagent audit (not all repeated by the 19-check suite)

- 1024×768 lobby fit; 768×1024 fit; 760×960 had ~5px vertical overflow (minor, left as acceptable).
- Result overlay and How-to modal fit 390×844 after width clamp fix.
- Game screen verified at 1440×900, 1366×768, 1024×768, and 1024×600.
- Known acceptable exception: 760×960 lobby is 5px taller than the viewport.

### Baseline note (31 Dec 2026 — current)

Auto-played matches now settle at **~106s** (105.9–107.2s across 16 simulated runs and two real-time runs), driven by the bigger desk + slower shrink and the forced-collapse shrink #28 at 109.0s. The old `30–55s` / `15–66s` expectations were pacing checks for the prior constants, not a product requirement; they were intentionally updated to `90 ≤ matchTime ≤ 130` (and the HUD warning wait from 5s to 14s) to match the new requirement that rounds last **at least 1:30**. If you change shrink constants or bot gating, rerun the two real-time round-end checks and `python tests/powerups_e2e.py` and keep those bands in sync.

---

## 8. Key Decisions & Constraints

1. **Vertical slice first, now with online Desks:** the game is Eraser Shove only (solo vs bots + online desks), with a single small Node service for rooms. Static files still run solo with no backend; multiplayer requires the Node process.
2. **Character identity from supplied assets:** the six variation sprites are the visual core; no new character generation was done for the game. Coach Ink turnaround video is the only use of the base Ink asset.
3. **Shrink-to-force-end design:** instead of a fixed round timer, the desk shrinking guarantees a finish; `FORCE_INDEX` + endgame push handle the corner case of two erasers surviving on a tiny desk. This was the most important gameplay bug found and fixed.
4. **One canvas + DOM HUD:** gameplay visuals are drawn in Canvas; HUD/roster/overlays are DOM for accessibility, crisp text, and easy responsive layout. Overlay/draw are separate systems; keep result copy in sync with `showResult()`.
5. **No hard modal focus trap:** dialogs carry dialog semantics and focus management (open→close button/Rematch, close→trigger) and Escape/backdrop handling, but Tab can leave the dialog. This is documented in README Accessibility; do not claim a trap unless implemented.
6. **Space handling:** Space must never trigger focused buttons during a live round, but remains a normal activation key on the result overlay (this was fixed in integration; tests press Space to trigger Rematch).
7. **Accessibility scope:** labelled controls, live regions for countdown/kill feed, keyboard controls, reduced motion, readable contrast palette. Not audited with a screen reader and no formal WCAG certification; roster/timer updates are visual only.
8. **Client is dependency-free; the server uses only `ws`:** no client framework/bundler/CDN. Node 18+ is required for the online service; `npm test` runs the shared-sim and room/protocol suites without a browser. Browser suites still use Python + CDP. A portable Node 26.15.1 installation was used for verification on this machine (no system-wide Node was present).
9. **Test suite is real-time:** leave `Page.bringToFront` in the CDP helper; background tabs throttle `requestAnimationFrame`, stretching the 3s countdown and 50s matches. Tests clear `localStorage` and use cache-busting URLs each run.
10. **Docs accuracy:** README intentionally documents limitations (no focus trap, no formal contrast audit) rather than overstating WCAG compliance.
11. **Pickups are automatic:** no new controls or keybinds were added. Collection is pure proximity (`p.radius + 18`) checked in `updatePickups`; spawn positions are random inside the safe half (52px margin, 70px from living players, 30 retries) and the same rules apply to bots.
12. **12s pickup lifetime includes the 0.8s telegraph:** the pickup exists for 12s total and is collectible from 0.8s to 12.0s; `PICKUP_LIFETIME` is the single source of truth (snapshot `expiresIn`, fade-out, bot reachability). A pickup on the desk is deleted as soon as the desk no longer contains its centre (2px inset).
13. **One timed buff + two independent charges:** `buff`/`buffTime` (spring/rubber/glue) replaces or refreshes, never stacks; `turbo` and `tape` are 0/1 charges independent of the buff and of each other.
14. **Dash charges model:** `dashCharges / maxDashCharges` replaces the old `dashCooldown <= 0` dash gate everywhere, including bots and the HUD. `dashCooldown` remains in `snapshot()` with the same meaning (seconds until the next charge is ready / 0 when a charge is ready and no recharge is pending).
15. **Tape during a shrink:** `tapeBounds()` uses `min(desk, toHw/toHh)` while shrinking so the save targets the final safe size; grace clamping uses the same bounds. This is what makes Correction Tape reliable against shrink cut-offs without extending the 0.55s grace.
16. **Additional debug helpers beyond the brief:** `placePlayer`, `dash`, `freezeBots`, `setPickupTimer`, `rollPickupType` were added alongside the requested `spawnPickup`, `grantPower` and `advance` so the focused suite can isolate abilities deterministically in simulated time. They are all inside `setupDebug()` behind `?debug=1`, additive, reset by `startMatch()`, and cannot be reached without the debug flag.
17. **Pre-existing collision bug fixed:** `resolveCollision()` previously set `dx=1, dist=0.0001` and then computed `nx = dx/dist = 10000`, which launched two exactly-coincident players to ±309,619 and eliminated both. Fixed to use `nx=1, ny=0`; relevant to tape saves clamping multiple players to the same point.
18. **Test timing changes are deliberate:** `tests/e2e_cdp.py` updates are limited to `ROUND_TIMEOUT` 75→150s, the HUD shrink-warning wait 5→14s, and the auto-match `matchTime` band 15-66 → 90-130. No checks were removed or weakened; the new suite lives in `tests/powerups_e2e.py`.
19. **One shared simulation for solo and online:** gameplay was extracted into `sim.js` rather than duplicated. The client owns no online physics; the server owns all online outcomes. This is the central invariant for future changes — put rules in `sim.js`, never in `game.js` or `server.js`.
20. **Server authoritative, clients input-only:** movement is a vector, dash is a monotonic sequence; there is no client position/score/KO field in the protocol. Client interpolation is rendering-only and cannot change cooldowns or results.
21. **Fixed-step, seeded:** 60 Hz fixed simulation steps on client/server; all gameplay randomness uses the injectable seeded RNG. Test-mode servers use deterministic seeds; production uses cryptographic seeds.
22. **Snapshots at 25 Hz + one-shot events:** state is periodic and idempotent; audio/feed/particles/confetti are driven by one-shot events, so clients never replay a sound every snapshot. Clients ignore stale/duplicate `seq` and reset buffers on `epoch`.
23. **Rooms in memory, one instance:** no DB/accounts/reconnect. Disconnect-to-bot + host migration keep a match finishing with six erasers and exactly one winner. Scaling horizontally would require shared room state/pub-sub (not built).
24. **Test hooks are opt-in:** `test` WebSocket actions exist only when `ERASER_TEST=1`/`NODE_ENV=test`; production rejects them. Browser tests use `advance`/`skip` to finish deterministic rounds without playing ~106 s in real time.
25. **Additive lobby words:** the background words are a separate `aria-hidden` layer inside `#lobby` only; existing `.lobby::before`/`::after` backgrounds are untouched, and hero/picker are only raised in stacking order. Verified at 390 px with no overflow and no visibility during play.

---

## 9. Known Limitations & Gotchas

- **Online is single-instance and has no mid-match rejoin.** Rooms live in memory in one Node process; a restart drops them. No matchmaking, spectators, accounts, chat, persistence or cross-instance sharing. A disconnected player’s seat becomes a bot; that client returns to the main lobby and must rejoin a future room.
- **No other Final Bell events.** Stage 1 qualifier / Stage 2 best-of-3 from the earlier design board are not implemented; this is just the Eraser Shove event.
- **Only one match format:** one round; placements 1–6. No point totals across heats, no difficulty selector, no pause/settings menu beyond mute.
- **Rounds are long by design:** ~1:45–1:50 per round (minimum 1:30 requirement). The two real-time round-end checks in `tests/e2e_cdp.py` therefore take ~110s each and the full 19-check suite runs ~4.5 minutes. Use `--skip round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink` for a ~45s smoke pass, or `tests/powerups_e2e.py` (~50s) for pickup/ability coverage using simulated time.
- **Buff/visual timing depends on `time`/`matchTime`:** tests that place players or spawn pickups rely on `debug.advance()` running synchronously in one eval so real-time rAF frames cannot interleave. Keep `stepPlaying()`/`sim.tick(STEP)` as the single playing-step entry point if you add per-frame logic, or debug/server advance will silently diverge from the real loop.
- **Online debug/test hooks:** `__eraserDebug.test()` sends a WebSocket action that is rejected unless the server runs with `ERASER_TEST=1`/`NODE_ENV=test`. Do not expose test hooks in production; do not assume server-side advance/skip works on a regular deployment.
- **Client human identity online:** `humanId` is set from the room’s `youInk`. If you add new online UI, use `getLocalPlayer(snap)`/`humanId`, not the lobby picker’s `selectedId`.
- **`pickupSeq`/`patchSeq` are not reset between matches** (ids only grow within a page session); tests should not assume ids restart at 1 across rematches.
- **Not a git repository** (a `.gitignore` now exists for `node_modules/`, `.env`, logs and test caches). Files are the source of truth; consider `git init` before larger changes.
- **No lint/format/build pipeline.** The client is a single ~3460-line IIFE, the shared simulation ~1570 lines and the server ~880 lines. Gameplay changes belong in `sim.js`; adding another event type may justify extracting a protocol constants module later.
- **Chrome `file://` font CORS:** opening `index.html` directly works but font files are blocked and fall back; always serve over HTTP for the intended look.
- **Shared test/server state:** browser tests require a clean server on `:8000` (rooted at `eraser-shove\`, not the workspace root; Node service for multiplayer, static fallback for solo) and Chrome debugging on `:9222`; each suite owns its own tabs but will fail if those aren't up. Multiplayer/decor tests additionally need the Node server with `ERASER_TEST=1` for `test` actions. At handoff the Node service is running in **production mode** (PID `7840`, test hooks disabled) and headless Chrome was stopped. Neither auto-restarts.
- **Portable Node for verification:** no system Node was installed; a portable Node 26.15.1 in `%TEMP%\opencode\node-v26\...` was used with `npm install`. Install Node 18+ normally on the next machine; `node_modules/` is not committed.
- **Sprite sizes:** cut-outs are ~355px tall displayed at ≤190px in lobby and 86px in-game, so resolution is comfortable; if larger art is needed, regenerate at higher res and preserve filename mapping/aspect ratios.
- **Yellow sprite width:** yellow is a bit wider (214px vs 212px) due to its arm/jacket pose; not a bug.
- **Timer/cooldown UI at round end:** `dashCooldown` can show 0 immediately after 1.3s; sanity-check timing in tests before assuming a bug.
- **Sound autoplay policies:** AudioContext is only unlocked on a user gesture; headless/bot tests may mutate audio state without audible output.
- **No analytics, accounts, chat, database, matchmaking or external services.** The only backend is the single WebSocket/static Node process for online rooms.

---

## 10. Backlog / Next Steps

### P0 — Immediate housekeeping if continuing
1. Initialize git (`git init`, first commit of current project).
2. Confirm `npm test` (20), `python tests/decor_e2e.py` (3), `python tests/multiplayer_e2e.py` (6), `python tests/powerups_e2e.py` (12) and `python tests/e2e_cdp.py` (19) still pass on your machine after any environment changes. Multiplayer/decor need `ERASER_TEST=1 npm start` + Chrome `:9222`.
3. Keep `HANDOFF.md` and `README.md` in sync when adding features (simulation constants live at the top of `sim.js`; the README has the player-facing power-up table and online Desks guide).

### P1 — Highest-value product additions
1. **Online v1 already ships:** rooms, room codes/share URLs, server-authoritative play, bots, host migration, rematch/lobby and disconnect-to-bot are implemented. Next online steps would be reconnect/reserved seats, spectators, public matchmaking, a room browser, multiple server instances with shared state, and per-format settings (best-of-3, bot difficulty).
2. **Full Final Bell event flow:** Stage 1 qualifier (Eraser Shove + Chalk Hop + Paper Plane Plunge/Tiffin Tower), top 2 → Stage 2 best-of-3 duel (Chalk Hop Duel, Bottle Flip Battle, Eraser Knock). Needs scoring/advancement layer and additional mini-games; the design board from the earlier conversation is the reference.
3. **Bot difficulty selector** (Easy / Normal / Spicy) and possibly a local 2-player shared-keyboard mode; exposes `aiAggro`/dash chance and separate control sets.

### P2 — Polish & accessibility
1. Hard focus trap for How to Play and Result overlay; return focus after all close paths; test via keyboard.
2. Screen-reader/ARIA improvements: live region for roster/KO/alive updates (carefully, avoid noise); hidden text for shrink warning; run a real screen-reader pass and formal contrast audit; document results.
3. Add a reduced-motion E2E check (e.g., debug hook or full match under `prefers-reduced-motion`), pause-on-visibility option, and rematch/score history.
4. Replace Canvas-only reading with optional high-contrast or colorblind-friendly palette mode; player colors are paired with names/icons, which helps.
5. PWA/offline shell, install icon, share image; caching strategy that avoids stale JS.

### P3 — Code health
1. Split the client (`game.js`: renderer/audio/HUD/lobby/netcode) and server transport into modules if adding more modes; gameplay already lives in `sim.js`. Keep the debug API and protocol stable.
2. Add ESLint/Prettier or equivalent and a lightweight CI job (server + headless Chrome + `python tests/e2e_cdp.py`).
3. Add asset extraction script (`tools/extract_characters.py`) documenting the matte pipeline currently performed in a temp script (not checked in).
4. Performance check on low-end Chromebooks/tablets; cap particle counts if needed.

---

## 11. Starter Walkthrough for the Next Developer

1. **See it run:** `npm install; npm start` → `http://127.0.0.1:8000/`. Click a card, press Play, hold ArrowRight, press Space. For online: Create Desk in the lobby, open a second browser tab/incognito window, Join Desk with the code, then Start Match as host.
2. **Read:** `README.md` (controls, power-up table, online Desks, protocol, deployment) → `HANDOFF.md` (this; section 3.2 online architecture/protocol/room lifecycle, 5.11–5.14 simulation/server/client) → `tests/README.md`.
3. **Inspect code:** `sim.js` is the gameplay source of truth — constants/RNG, `createSim`, `startMatch`, `tick`/`stepPlaying`, `tryDash`, power-ups/pickups, bots, collisions, desk, falls, eliminations, snapshot/events. Then `server.js` (static/health/WS, room handlers, tick/broadcast, disconnect rules) and `game.js` (DOM refs, screens, lobby/Desk Lobby UI, netcode `ensureSocket`/`handleStateMessage`/`buildOnlineView`, rendering, HUD, audio, `setupDebug`). In `styles.css`, search the section banners and the final `ADDITIVE DECORATIVE WORDS` / `ONLINE DESKS` blocks. In `index.html`, verify IDs before renaming anything.
4. **Run tests:** `npm test` for fast rules/protocol; start `ERASER_TEST=1 npm start` + Chrome `:9222` for `tests/decor_e2e.py` (~5s), `tests/multiplayer_e2e.py` (~35s), `tests/powerups_e2e.py` (~50s) and the full `tests/e2e_cdp.py` (~4.5 min). Use `--only ...` for fast iteration.
5. **Make a change safely:**
   - Gameplay/power-ups/online rules: update `sim.js`; keep `snapshot()`/event fields backward-compatible; rerun `npm test`, `tests/powerups_e2e.py`, and `tests/multiplayer_e2e.py` (plus both real-time solo round-end checks).
   - Online transport/rooms: update `server.js`; rerun `npm test` (room suite), then the two-tab multiplayer suite. Keep protocol `v` and message validation; never put gameplay rules in the server.
   - Client/netcode/UI: update `game.js`/`index.html`; preserve solo and online paths, and run `tests/decor_e2e.py`, `tests/multiplayer_e2e.py`, mobile solo checks, and `lobby_a11y_basics`.
   - Visual: update `styles.css`; check 1440×900, 1366×768, 1280×720, 390×844, 844×390, Desk Lobby at all three main sizes, `body.touch`, and the lobby words; ensure `.hidden`/state classes remain and the existing `.lobby::before/::after` backgrounds are untouched.
   - Sprites: replace files in `assets/characters/` keeping exact names; keep transparent background and similar aspect ratio; rerun `lobby_resources_fonts_and_no_errors` + visual spot check.
6. **Hand off again:** update sections 2, 7, 9 and 10 here with new server PIDs, test results, limitations, and backlog.

---

## 12. Ownership & Credits

- **Product direction, design board, and character prompts:** user + prior conversation; *Final Bell* event lineup and the Ink character reference were user-provided.
- **Character assets:** generated by the user in Google Flow (turnaround video + six-character variation sheet + original reference); cut out/matted for the game.
- **Implementation & orchestration:** lead agent + four **Nemotron 3.5** subagents (NVIDIA provider):
  - Gameplay engineering (Nemotron 3.5 Super VL) — `game.js` hardening, endgame stall fix, bots, pacing, tests.
  - Visual/UX polish (Nemotron 3.5 Super VL) — `styles.css` fit/polish across viewports.
  - QA/E2E (Nemotron 3.5 Lightning) — initial test suite + `cdp_client.py`; the lead later replaced the suite with the focused 19-check version after fixing test flaws.
  - Accessibility & docs (Nemotron 3.5 Lightning) — `index.html` additions, README accessibility/testing sections.
- **Final integration & verification:** lead agent — Space-on-result-overlay fix, test suite rewrite, README accuracy fixes, full 19/19 run, cleanup of temporary debug files, server run.
- **Power-ups, pickup system, bot + pacing pass (31 Dec 2026):** lead agent - five pickup power-ups and pickup spawn/telegraph/collection/despawn system, per-player power state, HUD power strip + DASH charge pips, synthesized cues, polite feed announcements, bot pickup seeking/glue avoidance/endgame dash fix, bigger desk + slower shrink pacing, exact-overlap collision fix, debug hooks (`advance`, `spawnPickup`, `grantPower`, `placePlayer`, `dash`, `freezeBots`, `setPickupTimer`, `rollPickupType`), `tests/powerups_e2e.py` (12 checks), timing updates in `tests/e2e_cdp.py`, README + HANDOFF updates, manual desktop/phone visual verification.
- **Online Desks + lobby words pass (31 Dec 2026):** lead agent - extracted the shared `sim.js` (seeded RNG, fixed-step sim, one-shot events, snapshots) from the solo client; added the Node 18+ `server.js` static/WebSocket service with in-memory rooms, room codes, host/seat authority, 60 Hz simulation with 25 Hz snapshots, interpolation clients, disconnect-to-bot + host migration, rate limits/heartbeat/safe static serving and test-only advance/skip hooks; added the **Join Desk or Create Desk** lobby section, Desk Lobby with six seat cards + copy/share/Leave/Start and host/waiting states, online result controls, `?desk=` links and connection-lost/offline handling; added the two additive white background words (`AnuragR3k`, `RRGZO`) alone in an `aria-hidden` lobby layer with no change to the existing background; added `tests/node/sim.test.js` + `tests/node/room.test.js` (20 checks), `tests/multiplayer_e2e.py` (6 checks) and `tests/decor_e2e.py` (3 checks); updated `package.json`, `.gitignore`, README, HANDOFF and tests docs.

---

## 13. Quick Reference Card

```
Run:             cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"; npm install; npm start   → http://127.0.0.1:8000/
                 (solo-only static fallback: python -m http.server 8000 --bind 127.0.0.1)
Env:             PORT (default 8000), HOST (default 0.0.0.0); ERASER_TEST=1 only for test suites
Health:          GET /health → 200 {"ok":true}
Stop server:     Get-NetTCPConnection -LocalPort 8000 -State Listen | Stop-Process -Id <pid>
Test Chrome:     chrome --headless=new --remote-debugging-port=9222 --user-data-dir="%TEMP%\eraser-chrome" --window-size=1440,900 about:blank
Node tests:      npm test                              # 20 checks, ~1.3s
Decor tests:     python tests/decor_e2e.py             # 3 checks, ~5s
Online tests:    python tests/multiplayer_e2e.py       # 6 checks, ~25s (ERASER_TEST=1 server)
Power-up tests:  python tests/powerups_e2e.py          # 12 checks, ~50s
Main tests:      python tests/e2e_cdp.py               # 19 checks, ~4.5 min (two real ~106s rounds)
Debug URL:       http://127.0.0.1:8000/?debug=1        (add net()/test() for online)
Controls:        Move WASD / Arrows · Dash Space · Touch joystick + DASH · Pickups automatic · Desk code Enter
Online:          Create/Join Desk from lobby; 4-char code or ?desk=CODE; host starts; empty Inks = bots
                 host Rematch / Back to Desk Lobby; guest waits or Leave Desk; disconnect → bot + host migration
Power-ups:       Turbo Tip (next dash +30%, bonus ×1.5) · Spare Spring (2 charges, 6s) · Big Rubber (×1.35 size, out ×1.4 / in ×0.75, -12% move, 9s) · Glue Stick (dash patches, rival -35% move + 1.2s linger, 8s) · Correction Tape (1 fall save, after first shrink)
Round length:    ~1:45–1:50 typical (105.9–107.2s observed across 16 sim runs + real-time runs; min > 1:30); cap via FORCE_INDEX = 28 shrinks (~109s) + endgame push
Win condition:   last eraser on the desk; local win title "You win!", else "<Ink> wins!"; tape saves never change KO/placement; exactly one winner online and solo
Server model:    single Node 18+ instance; in-memory rooms; WebSocket /ws same origin; only dependency ws; not Vercel serverless
Render deploy:   Web Service (not Static), root directory optional, npm ci / npm start, health /health, NODE_VERSION=20,
                 no PORT/ERASER_TEST/NODE_ENV=test, exactly 1 instance; render.yaml included; free plan sleeps
Background:      exactly one AnuragR3k + one RRGZO, white 0.26/0.22 opacity, aria-hidden lobby layer only, no existing bg changes
Last test runs:  npm test 20/20; decor 3/3; multiplayer 6/6; powerups 12/12; e2e_cdp 19/19 (31 Dec 2026–1 Jan 2027, 0 console errors)
```

---

*End of handoff. Keep this file current when the next milestone lands.*
