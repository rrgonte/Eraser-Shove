# Eraser Shove — Tests

Five test layers, all in this folder:

| Layer | Command | Needs browser? | Needs Node? | Count / rough time |
|---|---|---|---|---|
| Shared simulation + rooms | `npm test` | no | yes (Node 18+, `npm install`) | 20 checks, ~1.5 s |
| Lobby background words | `python tests/decor_e2e.py` | yes | static or Node server | 3 checks, ~5 s |
| Online Desks (two tabs) | `python tests/multiplayer_e2e.py` | yes | Node server with `ERASER_TEST=1` | 6 checks, ~25–35 s |
| Power-ups / pacing / HUD | `python tests/powerups_e2e.py` | yes | static or Node server | 12 checks, ~50 s |
| Solo smoke suite | `python tests/e2e_cdp.py` | yes | static or Node server | 19 checks, ~4.5 min |

> The Python files are **not pytest tests**. Each is a standalone runner with its own `main()`. `cdp_client.py` is a small Chrome DevTools Protocol helper shared by all browser suites.
>
> If PowerShell blocks `npm.ps1`, use `npm.cmd test` / `npm.cmd start`.

## Prerequisites

1. **Node.js 18+** (for the server and `npm test`):
   ```powershell
   cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"
   npm install
   ```
2. **Server on `http://127.0.0.1:8000/`**, rooted at `eraser-shove`:
   - Full online + browser test hooks:
     ```powershell
     $env:ERASER_TEST='1'; npm start
     ```
   - Solo/static-only fallback (no `/ws` online tests):
     ```powershell
     python -m http.server 8000 --bind 127.0.0.1
     ```
   `ERASER_TEST=1` enables only the server-side `test` actions (`advance`, `skip`) used to finish rounds quickly. Normal play never sends/allows them.
3. **Chrome** with remote debugging on port 9222:
   ```powershell
   & 'C:\Program Files\Google\Chrome\Application\chrome.exe' `
     --headless=new --remote-debugging-port=9222 `
     --user-data-dir="$env:TEMP\eraser-chrome" --window-size=1440,900 about:blank
   ```
4. **Python 3** with:
   ```powershell
   pip install requests websocket-client
   ```

The browser suites open/close their own tabs; they do not start the server or Chrome.

## Run

```powershell
npm test                          # shared sim + room/protocol, no browser
python tests/decor_e2e.py         # lobby words + unchanged background
python tests/multiplayer_e2e.py   # online Desks, two independent tabs
python tests/powerups_e2e.py      # five abilities, pickups, HUD, pacing
python tests/e2e_cdp.py           # full solo smoke suite
```

Useful subsets:

```powershell
python tests/e2e_cdp.py --only lobby_how_modal match_dash_and_cooldown mobile_portrait_and_touch_controls
python tests/e2e_cdp.py --skip round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink
python tests/multiplayer_e2e.py --only mp_create_join_seats_copy_url_and_errors mp_start_sync_movement_results_rematch_and_desk_lobby
python tests/powerups_e2e.py --only turbo_tip_boost_and_consumption glue_stick_patches_slow_limits_and_despawn
```

## Files

| File | Purpose |
|---|---|
| `cdp_client.py` | Reusable CDP `Tab` helper (cache disabled, mouse, keyboard, touch, screenshots, console-error capture) |
| `node/sim.test.js` | Seeded shared-simulation tests (rules, inputs, power-ups, full match) |
| `node/room.test.js` | Server room/protocol tests with real `ws` clients |
| `decor_e2e.py` | Additive lobby-background words + unchanged-background checks |
| `multiplayer_e2e.py` | Two-tab online Desks browser suite |
| `powerups_e2e.py` | Focused pickup/power-up/pacing/HUD suite |
| `e2e_cdp.py` | Solo smoke suite (lobby, layout, match flow, real-time round end, resilience, mobile) |
| `README.md` | This file |

## Coverage

### `npm test` — 20 checks (Node, no browser)

- **Simulation:** seeded determinism (same winner/placements/times); six-seat setup with humans/bots; countdown 3-2-1-GO and input ignored until playing; authoritative input clamping and dash-sequence dedupe; power-ups/dash/tape/pickup events; pickup spawn cadence/caps/tape eligibility; disconnect-to-bot; complete matches (≥90 s, exactly one winner, placements 1..6, effects cleared); impact/shrink/elimination event emission.
- **Rooms/protocol (real WebSockets):** `/health`, static MIME/content, path-traversal and sensitive-file denial, `/ws` 426, method limits; version/binary/bad-JSON/unknown-type/oversized-message handling; create/join code format & uniqueness; requested Ink fallback notice; full/in-progress/not-found/bad-code errors; Ink race (first wins, loser error + refreshed seats); host-only start; empty seats become bots; synchronized countdown and movement gating; fake client fields ignored; dash dedupe/stale sequence; state sync across two clients; online power-up pickup/turbo dash via the shared sim; disconnect during match → bot seat; host migration (match and lobby); rematch/back-to-lobby; empty-room destruction; heartbeat dead-socket cleanup; rate limiting; test hooks disabled outside test mode.

### `decor_e2e.py` — 3 checks

- Exactly one `.lobby-words` layer and exactly two `.lobby-word`s, one `AnuragR3k` and one `RRGZO`; each appears exactly once in visible text.
- Layer is `aria-hidden="true"`, `pointer-events:none`, `user-select:none`, absolute/clipped/z-index 0, adds no background; words are `#fff` at 0.14–0.28 opacity, non-focusable, no animation, readable size, in the lobby (never `#gameScreen`), and their centres are not over interactive UI.
- Different non-overlapping positions; no horizontal/vertical overflow at desktop and 390×844; body background, `.lobby::before` grid and `.lobby::after` lime layer are unchanged; words hidden during play and no word text in the in-match screen/stage.

### `multiplayer_e2e.py` — 6 checks (two independent tabs)

- Create/join by code and `?desk=` URL, copy-code feedback, host/guest tags, requested Ink, unique seats, taken seats disabled, free-Ink switch, invalid/unknown code alerts, invite joining.
- Host start → both clients in the countdown/game, six Inks with humans/bots, `YOU` markers, movement and dash authority, shared state convergence, identical final snapshot, winner/placements/titles/standings, host Rematch (new epoch), guest Waiting/Leave, Back to Desk Lobby, Leave Desk.
- Host disconnect mid-match → Cyan seat becomes a bot, guest promoted, Rematch/Back to Desk Lobby controls work, new match/lobby/leave.
- Offline/format/not-found errors; desktop emulation offline shows “Can’t reach the desk server. Solo play still works.” and solo starts.
- Debug-only unexpected socket close → “Connection lost” + main lobby + solo still usable.
- Desk Lobby layout at 1440×900 (6 columns), 390×844 (2×3), 844×390 (6 compact): no overflow, seats/controls usable, no touch joystick/DASH overlap.

### `powerups_e2e.py` — 12 checks

Turbo Tip (+30%, ×1.5 bonus, consumption, spring-funded dash), Spare Spring (2 charges, one-at-a-time recharge, refresh/replace/expiry), Big Rubber (radius/scale/knockback/movement), Glue Stick (patches/slow/linger/cap/non-stacking/desk despawn), Correction Tape (charge/save/grace/shrink cut-off), pickup telegraph/collection radius/HUD/announcements, spawn timing/safe-zone/lifetime/weights/tape eligibility, despawn after shrink, rematch/lobby cleanup, bots collect/use pickups, a fast-forwarded full round with exactly one winner + cleared effects, and power-strip layout at 1440×900, 390×844, 844×390.

### `e2e_cdp.py` — 19 checks

Lobby (8), desktop layout/arena, match flow (5), two real-time ~106 s round-end/rematch/Change Ink checks, resilience, mobile portrait touch controls, and mobile landscape fit.

## Notes

- Every browser check starts from clean `localStorage`, a cache-busted URL and disabled network cache so stale CSS/JS cannot hide a regression.
- Browser runners call `Page.bringToFront` so headless tabs do not throttle `requestAnimationFrame` (which would stretch countdowns/matches).
- `?debug=1` exposes `__eraserDebug` (`snapshot`, `start`, `autoHuman`, `skipCountdown`, `rematch`, `lobby`, power-up helpers, `advance`) plus online inspection (`net`) and the test-only `test`/`dropConnection` helpers. Without the query flag there is no debug object.
- `powerups_e2e.py` and `multiplayer_e2e.py` use `advance`/`skip` and deliberate tab/network simulation for fast deterministic runs; server test actions are rejected unless the server is started with `ERASER_TEST=1` (or `NODE_ENV=test`).
- The offline check allows the browser’s own failed-WebSocket network log because Chrome logs the handshake failure itself; application exceptions/console errors must stay at zero.
- Latest results (31 Dec 2026): `npm test` 20/20; decor 3/3; multiplayer 6/6; powerups 12/12; `e2e_cdp.py` 19/19.
