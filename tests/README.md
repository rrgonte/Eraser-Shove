# Eraser Shove — E2E Tests

Focused end-to-end checks for the **Eraser Shove** browser game, driven through the Chrome DevTools Protocol (CDP).

> These are **not pytest tests**. `e2e_cdp.py` and `powerups_e2e.py` are standalone scripts with their own runners. Both import the `Tab` helper from `tests/cdp_client.py`.

## Prerequisites

1. **Static server** at `http://127.0.0.1:8000/`, started from the **`eraser-shove` project root** (not the workspace root, which holds a different project):
   ```powershell
   cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"
   python -m http.server 8000 --bind 127.0.0.1
   ```
2. **Chrome** running with remote debugging on port 9222, for example (Windows):
   ```powershell
   & 'C:\Program Files\Google\Chrome\Application\chrome.exe' `
     --headless=new --remote-debugging-port=9222 `
     --user-data-dir="$env:TEMP\eraser-chrome" --window-size=1440,900 about:blank
   ```
3. **Python 3** with:
   ```bash
   pip install requests websocket-client
   ```

Each suite opens and closes its own tab. They do **not** start the server or Chrome.

## Run

```powershell
python tests/e2e_cdp.py        # main smoke suite: 19 checks, ~4.5 minutes
python tests/powerups_e2e.py   # pickups / power-ups / pacing / HUD: 12 checks, ~50 seconds
```

- **Main suite (19 checks, ~4.5 min):** most of the time is the two complete real-time matches (~106 s each with the current pacing) that verify the result overlay, standings and rematch / Change Ink flow.
  ```powershell
  python tests/e2e_cdp.py --only lobby_how_modal match_dash_and_cooldown mobile_portrait_and_touch_controls
  python tests/e2e_cdp.py --skip round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink
  ```
- **Power-up suite (12 checks, ~50 s):** uses the debug `advance()` helper to fast-forward simulated time (1/60 s steps through the same `stepPlaying` function as the real loop), so 6–9 s buffs, 12 s pickup lifetimes and a complete ~106 s round finish in seconds.
  ```powershell
  python tests/powerups_e2e.py --only turbo_tip_boost_and_consumption glue_stick_patches_slow_limits_and_despawn
  ```

Both runners print `[PASS]` / `[FAIL]` per check, a summary, and exit non-zero if anything fails.

## Files

| File | Purpose |
|---|---|
| `e2e_cdp.py` | 19-check standalone E2E smoke runner (lobby, layout, match flow, real-time round end, resilience, mobile) |
| `powerups_e2e.py` | 12-check focused runner (five abilities, pickup spawning/safe-zone/despawn, HUD strip + announcements, cleanup, bot pickup play, full-round pacing/winner, responsive strip layout) |
| `cdp_client.py` | Small reusable CDP `Tab` helper (cache disabled, mouse, keyboard, touch, screenshots, console-error capture) |
| `README.md` | This file |

## Coverage — `e2e_cdp.py` (19 checks)

### Lobby — 8 checks
- Title, 6 character cards with loaded images, one selected card, `#chosenName` sync
- Real click selects an Ink; arrow keys move selection and focus within the `radiogroup`
- How to Play modal: open, focus to close button, Escape / Got it / backdrop-close, focus return
- Sound toggle updates muted state and `aria-label`; brand link leaves the state intact
- Local-only resources (no external requests, no error statuses), fonts and video loaded, zero console errors
- Basic accessibility assertions: single `h1`, no duplicate IDs, accessible button names, radio semantics, canvas label, live-region attributes, dialog roles/`aria-modal`/labels
- Without `?debug=1` there is no debug object, and Play → countdown → timer still works
- Desktop fit: lobby fits with no horizontal/vertical scroll at 1440×900, 1366×768, 1280×720; game screen fits 1366×768 with a full-size arena

### Match Flow — 5 checks
- Real Play click → countdown overlay → GO! → overlay hides → timer ticks
- ArrowRight / ArrowDown / `A` move the human in the expected directions
- `Space` dash: immediate cooldown + velocity burst; cooldown recovers; a second dash fires
- HUD and roster: 6 chips, one `YOU` chip matching the human, shrinking bar drains, warning state, shrinking/danger state (waits up to 14 s for the first shrink warning at ~10.6 s)
- Selecting Cyan makes Cyan the human for the next match

### Round End — 2 checks (real-time, ~106 s each)
- **Auto-played match:** ends before the 150 s timeout, `roundEnd`, `90 ≤ matchTime ≤ 130` (pacing: minimum 1:30), exactly one survivor, 1–6 placement permutation, winner placement 1, overlay + title/subtitle/stats, 6 ordered standings rows, champion image, confetti. Then **Space on the focused Rematch button** resets to countdown with 6 alive, cleared placements, same Ink and hidden overlay.
- **Human-out match:** holding ArrowUp drives the human off the desk (6th place, kill feed says out); bots finish; bot-win title/subtitle/`statPlace` verified; real click on Change Ink returns to the lobby; selecting Pink and starting again makes Pink the human.

### Resilience — 1 check
- Rapid double-click on Play leaves one clean countdown; `blur` and stray `Escape` during play do not break the match; zero console errors

### Mobile — 2 checks
- **390×844 touch:** no overflow, lobby and game fit, topbar hidden, joystick (112px) and DASH (90px) inside the viewport, arena visible, and a real touch tap on DASH starts the dash cooldown
- **844×390 landscape:** game fits with no scroll, arena stays usable, DASH stays touch-sized

## Coverage — `powerups_e2e.py` (12 checks)

1. `turbo_tip_boost_and_consumption` — +30% dash speed (1118 vs 860), ×1.5 dash bonus in a real collision, charge spent at dash start, `dashTurbo` flag, applies to a Spare Spring-funded dash, second spring dash is normal, HUD slot hides when spent, re-pickup pins at 1.
2. `spare_spring_charges_refresh_replace_expire` — immediate 2 charges, consecutive dashes, one-charge-at-a-time recharge (1.3 s each), HUD pips/dual ring + aria-label, same-buff refresh, different-buff replacement trims max to 1, 6 s expiry removes excess charges and announces.
3. `big_rubber_stats_knockback_and_expiry` — radius 41.85 / scale 1.35 / out 1.4 / in 0.75, incoming Δv ×0.75 and outgoing Δv ×1.4 vs baseline, movement ×0.88, 9 s expiry restores everything, HUD hides.
4. `glue_stick_patches_slow_limits_and_despawn` — patch at dash start (x/y, radius 46, life 6 s), owner immunity, rival movement ×0.65, 1.2 s linger after leaving, cap 3 per player with oldest evicted, non-stacking, 6 s expiry, patch removed when the shrinking desk passes its centre.
5. `correction_tape_save_grace_and_shrink_cutoff` — charge pinned at 1, HUD slot + SVG icon, ordinary fall saved to nearest inside point (~12 px margin) with inward nudge, 0.55 s grace keeps the player inside, no elimination/KO/placement change; shrink cut-off saved to the next safe bounds and survives the completed shrink.
6. `pickup_human_collection_hud_and_announcement` — 0.8 s telegraph, collect radius = current radius + 18 (47 px collects, 55 px does not; Big Rubber 56 px collects), Spare Spring applied, HUD strip name/time/meter/SVG, countdown, expiry hides strip, polite feed lines, Turbo slot without buff.
7. `pickup_spawn_timing_safe_zone_lifetime_and_rules` — countdown freeze, first drop at 4.0 s, gaps within 6–7.5 s, max 2 active, no duplicate active types, 52 px safe-zone margin + 70 px player spacing, 12 s lifetime (incl. telegraph), no Tape before first shrink, weighted type rolls after first shrink, active types skipped.
8. `pickup_despawn_on_shrink_and_safe_zone` — pickups outside `desk − 2 px` disappear immediately as the desk shrinks; inside pickups remain.
9. `rematch_lobby_and_roundend_cleanup` — rematch clears pickups, patches, buffs, charges, radius/stats, placements, timers and HUD slots; countdown does not tick timers; return to lobby clears everything mid-round.
10. `bots_collect_and_use_pickups` — real bot AI (no auto-human, human idle) collects multiple pickups in 48 simulated seconds and uses them (patches, turbo dashes, dual-charge spring, Big Rubber observed).
11. `full_round_finishes_with_one_winner_and_clears_effects` — simulated full auto-human round: ≥ 90 s and ≤ 125 s, exactly one survivor matching `winnerId`, effects cleared at finish, result overlay + 1..6 placements after the real-time finishing delay.
12. `power_strip_layout_desktop_and_phone` — with all three slots active: no overflow, strip in flow above the arena and below the roster, no intersection with HUD top / roster / arena / joystick / DASH at 1440×900, 390×844 (touch) and 844×390 (touch), 3 visible slots each with one inline SVG icon, no emoji, readable font sizes.

## Notes

- Every check starts from a clean `localStorage`, a cache-busted URL and disabled network cache, so stale CSS/JS cannot hide a regression.
- The runners call `Page.bringToFront` so headless tabs do not throttle `requestAnimationFrame` (which would stretch the 3-second countdown and the ~106 s matches).
- `?debug=1` exposes `__eraserDebug`: `snapshot()`, `start(id)`, `autoHuman(true)`, `skipCountdown()`, `rematch()`, `lobby()`, plus `advance(seconds)`, `spawnPickup(type, x, y)`, `grantPower(type, playerId)`, `placePlayer(id, x, y, vx, vy)`, `dash(playerId, dx, dy)`, `freezeBots(on)`, `setPickupTimer(seconds)` and `rollPickupType()`. The main suite uses these only for acceleration/state, never to fake round results; `powerups_e2e.py` uses `advance`/`placePlayer`/`freezeBots` to isolate abilities deterministically and reads real snapshot/DOM state for every assertion.
- `powerups_e2e.py` runs timed placements and advances inside a single `tab.eval` call so real-time `requestAnimationFrame` frames cannot interleave with a controlled experiment.
