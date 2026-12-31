# Eraser Shove — Final Bell

**Six Inks. One desk. Last eraser standing.**

A fast, browser-based school-desk party game built around the six **Ink** mascot characters. You pick one Ink, face five bot-controlled Inks on a giant school desk, and try to be the last eraser left on top as the desk shrinks.

Built with zero dependencies: plain HTML, CSS, Canvas 2D, and the Web Audio API.

---

## Play

### Recommended: run a tiny local server

```powershell
cd "C:\Users\Rohan\Documents\Default Project\eraser-shove"
python -m http.server 8000 --bind 127.0.0.1
```

Then open:

```text
http://127.0.0.1:8000/
```

> Serve from the `eraser-shove` folder itself (the workspace root holds a different project).

No build step, no npm install, and no external network requests at runtime.

### Opening the file directly

Double-clicking `index.html` also launches the game in most browsers, but Chrome blocks local font files over `file://` (and logs CORS errors), so the display/body text falls back to system fonts. Use the local server above for the intended look and a clean console.

---

## Controls

| Platform | Move | Dash |
|---|---|---|
| Desktop | `W A S D` or Arrow keys | `Space` |
| Phone / tablet | Left on-screen joystick | Big `DASH` button |

- Pick your Ink from the six character cards. The choice is cosmetic — everyone has the same base speed, dash, and shove power.
- Dash cooldown is shown by the ring around your eraser and by the `DASH` button progress ring on touch. With **Spare Spring** active, a second ring appears around the eraser and two charge pips appear on the `DASH` button.
- **Pickups need no button:** roll over a ringed stationery pickup to collect it automatically. There are no extra controls.
- On-screen touch controls appear automatically on touch-first devices. On a touch laptop with a keyboard, the keyboard hints stay available.

---

## How to Play

1. **Move** your eraser around the desk.
2. **Dash** into rivals to shove them. A dashing eraser hits much harder than a gliding one.
3. If an eraser's center is pushed past the desk edge, it drops out.
4. Every few seconds the desk shrinks inside the **dashed line**. If you are outside the new edge when it closes, you drop out too.
5. **Grab stationery pickups** for a temporary edge. They land with a marker, are collected automatically on contact, and disappear after 12 seconds. Only two are on the desk at once, and the same type never appears twice.
6. The last eraser on the desk wins. A full round takes about **1:45** (at least 1:30, capped near 1:50 by the forced collapse).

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
- **Bots follow exactly the same pickup, movement, dash, collision and edge rules** — they divert to safe pickups when not in danger, path around rival glue patches, and use Turbo/Spring through their normal dash decisions.

### Match details

- **Six students per match:** you + five Ink bots.
- **Eraser Shove stage:** a last-one-standing desk battle where the desk shrinks over time.
- **Desk pacing:** the desk starts at 446 × 274 px (logical canvas 1000 × 640), first shrinks at 13 s, then gaps ease from 7.6 s down to 2 s. The forced-collapse shrink lands at ~109 s, so normal rounds end between roughly 1:30 and 1:50.
- **Win condition:** exactly one winner is guaranteed. If two erasers go over the edge in the same tick, the one furthest past the edge drops first, leaving one survivor.
- **KO credit:** the last rival to bump you within 3.5 seconds gets credit for your fall. A Correction Tape save clears that credit — nobody is eliminated.
- **Kill feed:** top-left of the arena shows who shoved whom, pickup grabs, tape saves and human buff expiries; eliminated students stay visible in the roster as crossed-out chips.
- **Final standings:** 1st through 6th are recorded and shown in the results card.
- **Rematch:** restarts immediately with the same Ink and clears every pickup, patch, buff, charge and HUD entry; **Change Ink** returns to the lobby with the same cleanup.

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

## Game Screen Quick Tour

- **Top bar:** timer, shrinking-desk status with countdown bar, and the number of students still alive.
- **Roster:** all six students as chips with avatar, name, role, and KO count. `YOU` marks the human player. Eliminated students are crossed out.
- **Power-up strip:** compact row under the roster for the human only. It appears when you hold something and shows the timed buff with remaining seconds + a progress meter, a Turbo Tip charge, and a Correction Tape charge — each with an inline SVG icon (no emoji) and an accessible label. It sits in normal flow, so it never covers the roster, arena, joystick or DASH button.
- **Arena:** 1000 × 640 logical canvas scaled responsively; the desk is drawn with a wooden frame, laminate top, doodles, and a shrinking safe-zone outline. Pickups are drawn on the desk **beneath** the players: a dashed landing marker during the 0.8 s telegraph, then a bobbing coloured ring/plate with a stationery icon. Glue patches are glossy puddles clipped to the desk top. All character sprites and erasers are rendered in 2.5D on the canvas.
- **World-space effect visuals:** Turbo Tip adds a lit bolt on the eraser tip and an amber-white comet trail on the boosted dash; Spare Spring draws a second charge ring around the eraser; Big Rubber scales the eraser and Ink ×1.35 with a pink aura and heavier outline; Glue Stick adds a green sticky base under the eraser while active; Correction Tape draws a dashed tape halo while charged and a white snap flash when it saves a fall; glued rivals show a green sticky tint at their feet.
- **Countdown:** 3 → 2 → 1 → GO! with escalating synth beeps.
- **Kill feed:** short messages for each elimination, pickup grab, tape save and human buff expiry (top-left of the arena). It is also the polite live region that announces these to screen readers.
- **Result overlay:** champion spotlight, KO count, survival time, placement, full standings, confetti, and Rematch / Change Ink actions.

The result overlay and How to Play dialog are proper modal dialogs and can be dismissed or operated by keyboard. `Escape` closes How to Play.

---

## Project Structure

```text
eraser-shove/
├ index.html           # Lobby, game HUD/stage, power-up strip, result overlay, how-to modal
├ styles.css           # All visual design, responsive breakpoints, touch controls, power-up strip
├ game.js              # Canvas game loop, physics, pickups/power-ups, bots, HUD, audio, results
├ assets/
│   ├── characters/    # lime.png, cyan.png, orange.png, pink.png, violet.png, yellow.png
│   ├── fonts/         # Bowlby One + DM Sans woff2
│   ├── reference/     # original Ink reference
│   └── video/         # Ink turnaround loop + poster
├ tests/
│   ├── cdp_client.py     # minimal Chrome DevTools Protocol client
│   ├── e2e_cdp.py        # standalone end-to-end smoke suite (19 checks)
│   ├── powerups_e2e.py   # focused pickups / power-ups / pacing / HUD suite (12 checks)
│   └── README.md         # test setup, coverage and notes
├ HANDOFF.md           # full developer handoff: architecture, state, gotchas, tuning notes
└ README.md
```

There is no bundler and no runtime dependency. The video is progressive-download MP4.

---

## Technical Notes

- **Canvas:** fixed 1000 × 640 logical coordinates with device-pixel-ratio backing store (capped at 2×) for crisp rendering.
- **Physics:** equal-mass circle collisions using each player's **current radius** (base 31 px, Big Rubber 41.85 px) with a dash impulse bonus. A dash sets velocity for 0.22 s, then normal steering resumes; cooldown is 1.3 s. Two players at exactly the same spot separate along a fixed axis.
- **Desk shrink:** timed world events with a 2.4 s warning phase, animated shrink, and a dashed preview of the next safe zone. Bigger starting desk (446 × 274 half-extents) and factor 0.90 give 28 useful shrinks; the first shrink is at 13 s and the last at ~109 s.
- **Pickup spawning:** only during `playing`. First drop at 4.0 s after GO, then one every 6–7.5 s. Max 2 uncollected pickups; 12 s lifetime including the 0.8 s telegraph; rerolls/skips types already on the desk, and excludes Correction Tape until the desk has shrunk at least once. Spawn points use the same safe-half logic as the bots (including upcoming shrink warnings), keep a 52 px usable margin and stay ≥ 70 px from every living player (up to 30 placement attempts, then skip). Pickups outside the desk (minus 2 px inset) are deleted immediately after each desk update.
- **Power-up rules:** one timed buff slot (6 s Spring / 9 s Rubber / 8 s Glue; replace or refresh, never stack), separate Turbo Tip and Correction Tape charges (each caps at 1). Dash charges are spent from `dashCharges`; the 1.3 s cooldown restores one charge at a time. Glue patches are capped at 3 per player, slow rivals to 65% normal movement with a 1.2 s linger and never stack, and are clipped/removed with the desk. Correction Tape resolves inside `checkFalls()` before elimination and uses the upcoming shrink size during a shrink.
- **Bots:** steering toward the nearest/edge-exposed rival, orbiting at close range, retreat steering toward the upcoming safe zone, and gated dash decisions (edge advantage or a neutral attack when both are comfortably inside; extra urge when ≤ 3 remain). Bots divert to safe, reachable pickups only when not in edge danger (`urgency === 0`), never chase pickups that will expire before they arrive, and bend around rival glue patches when a safe alternate heading exists. They use the same pickup, movement, dash, collision and edge rules as the human.
- **Audio:** all sound effects are synthesized on the fly with Web Audio (oscillators + filtered noise): click/select, countdown, dash, bump, fall, warn, shrink, win, plus distinct pickup, glue drop, tape snap and buff-expiry cues. The mute preference is stored in `localStorage`; audio fails silently if unavailable.
- **Persistence:** selected Ink and mute setting are kept in `localStorage` (safe-failing if storage is blocked).
- **Reduced motion:** `prefers-reduced-motion` shortens animations, suppresses confetti, and removes pickup bobbing, patch bubble drift, halo rotation and pulse modulation (simpler fades instead).
- **Round cleanup:** `startMatch()` / rematch / return to lobby / `finishRound()` all clear pickups, patches, buffs, charges, HUD strip entries and timers. Pickup, buff, patch and tape-grace timers only advance during `playing`.
- **No tracking, no accounts, no chat.**

---

## Debug Mode

Add `?debug=1` to the URL (for example `http://127.0.0.1:8000/?debug=1`) to expose `window.__eraserDebug`:

```js
__eraserDebug.snapshot();     // state, match time, desk, pickups, patches, players (incl. power state), nextPickupIn
__eraserDebug.start('pink');  // select an Ink and start a match
__eraserDebug.autoHuman();    // let bot logic drive the human player
__eraserDebug.skipCountdown();
__eraserDebug.rematch();
__eraserDebug.lobby();

// Power-up / test helpers
__eraserDebug.advance(1.5);              // fast-forward the simulation (playing or countdown) and return a snapshot
__eraserDebug.spawnPickup('turbo', 500, 338); // force-place a pickup (type + optional x,y)
__eraserDebug.grantPower('spring', 'lime');   // give a power-up to a player id (default: human)
__eraserDebug.placePlayer('cyan', 400, 338, 0, 0); // teleport a player with optional velocity
__eraserDebug.dash('lime', 1, 0);        // trigger a dash in a direction (default: normal input/face)
__eraserDebug.freezeBots(true);          // freeze bot steering (for isolated ability checks)
__eraserDebug.setPickupTimer(999);       // override seconds until the next automatic drop
__eraserDebug.rollPickupType();          // roll a pickup type using the live duplicate/tape rules
```

Without `?debug=1`, the debug object is not created. All new snapshot fields are additive; existing fields keep their original shape.

---

## Accessibility

- **Structure:** semantic landmarks (`header`, `main`, `footer`), one `h1` in the lobby, labelled sections, and a labelled canvas arena.
- **Character cards:** a `role="radiogroup"` of `role="radio"` cards with roving `tabindex`, `aria-checked`, and arrow-key selection.
- **Dialogs:** the result overlay and How to Play modal use `role="dialog"`, `aria-modal="true"`, and labelled headings. How to Play moves focus to its close button, closes with `Escape`, its close button, “Got it”, or a backdrop click, and returns focus to the trigger. The result overlay moves focus to **Rematch**.
- **Live regions:** the countdown uses `aria-live="assertive"`; the kill feed uses `aria-live="polite"`. Pickup grabs by the human ("You picked up Spare Spring — …"), tape saves and human buff expiries are appended to that polite feed, so they are announced without stealing focus. Roster, timer, shrink and the power-up strip update visually and are not live regions (the strip carries descriptive `aria-label`s and the `DASH` button label reports "`n` of 2 charges ready" while Spare Spring is active).
- **Keyboard play:** the whole game can be played from the keyboard — `Tab` / `Enter` for menus, arrow keys on the Ink cards, `WASD` / arrows to move, and `Space` to dash. On the result overlay, `Tab`, `Enter`, and `Space` operate Rematch / Change Ink normally.
- **Touch:** joystick and DASH button expose accessible labels; hints switch for coarse-pointer devices.
- **Reduced motion:** `prefers-reduced-motion` shortens animations and suppresses confetti.
- **Known limitations:** dialogs do not hard-trap `Tab` focus; there has been no screen-reader session or formal WCAG audit. The palette is chosen for strong contrast, but contrast has not been formally certified.

---

## Scope

This first build is **single-player vs five bots** for Eraser Shove only. The wider Final Bell design (other stage events and online rooms) is intentionally not part of this build yet. The character select, roster, timer, shrink schedule, and result flow are structured so additional events or online room control can be layered on later.

---

## Testing

The `tests/` folder contains a standalone Chrome DevTools Protocol smoke suite (it is **not** a pytest suite). See `tests/README.md` for coverage and setup details.

### Prerequisites

1. Start a static server **from the `eraser-shove` folder**: `python -m http.server 8000 --bind 127.0.0.1`
2. Launch Chrome with remote debugging on port 9222 (headless or headed):
   ```powershell
   & 'C:\Program Files\Google\Chrome\Application\chrome.exe' `
     --headless=new --remote-debugging-port=9222 `
     --user-data-dir="$env:TEMP\eraser-chrome" --window-size=1440,900 about:blank
   ```
3. Install the two Python packages used by the suite: `pip install requests websocket-client`

### Run

```powershell
python tests/e2e_cdp.py          # main smoke suite: 19 checks, ~4.5 min (two real-time rounds of ~106 s each)
python tests/powerups_e2e.py     # pickups / power-ups / pacing / HUD: 12 checks, ~50 s
```

The main suite opens its own browser tab, uses `?debug=1` for fast starting, disables cache, and covers lobby flow, keyboard/touch controls, the HUD/shrink warning states, round end and standings, rematch/Change Ink, resilience, basic accessibility, desktop fit, and mobile layout. Because rounds now pace at ~1:45, the two round-end checks each play a full real-time match; to skip those two slow checks:

```bash
python tests/e2e_cdp.py --skip round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink
```

`tests/powerups_e2e.py` uses the debug `advance`/`placePlayer`/`grantPower`/`spawnPickup` helpers to isolate each ability in simulated time. It covers Turbo Tip, Spare Spring, Big Rubber, Glue Stick and Correction Tape; pickup telegraph/collection radius/lifetime/spawn cadence/safe-zone placement/despawn on shrink/duplicate and tape-eligibility rules; the human HUD strip, SVG slots and polite announcements; rematch and lobby cleanup; bots collecting and using pickups; a fast-forwarded full round (≥ 90 s, exactly one winner, effects cleared at finish); and power-strip layout at 1440×900, 390×844 and 844×390. Both suites must finish with zero console errors.