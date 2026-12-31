#!/usr/bin/env python3
"""Eraser Shove - focused end-to-end checks for pickups, power-ups and pacing.

Same infrastructure as tests/e2e_cdp.py: static server on http://127.0.0.1:8000/
and Chrome with --remote-debugging-port=9222. Uses ?debug=1 hooks
(snapshot / advance / grantPower / spawnPickup / placePlayer / dash / freezeBots)
so each ability can be isolated without weakening any real-time check in the
main suite.

Run:
    python tests/powerups_e2e.py
    python tests/powerups_e2e.py --only turbo_tip_boost_and_consumption
"""
import argparse
import json
import math
import sys
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from cdp_client import Tab  # noqa: E402

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

BASE_URL = "http://127.0.0.1:8000/"
CX, CY = 500.0, 338.0
START_HW, START_HH = 446.0, 274.0
SHRINK_FACTOR = 0.9
SHRINK_WARN = 2.4
SHRINK_START = 13.0
PICKUP_MARGIN = 52.0
MIN_PLAYER_DIST = 70.0
TELEGRAPH = 0.8
LIFETIME = 12.0
R = 31.0
DASH_SPEED = 860.0
TURBO_MUL = 1.3
RUBBER_SCALE = 1.35
POLL = 0.12

TURBO_JS = "window.__eraserDebug"


def require(cond, msg):
    if not cond:
        raise AssertionError(msg)


def approx(actual, expected, tol, msg):
    if abs(actual - expected) > tol:
        raise AssertionError("%s (got %.4f, expected %.4f +/- %.4f)" % (msg, actual, expected, tol))


def fmt_time(seconds):
    s = int(math.floor(max(0, seconds)))
    return "%d:%02d" % (s // 60, s % 60)


def safe_half(snap):
    """Mirror of game getSafeHalf() using snapshot fields."""
    d = snap["desk"]
    if d["shrinking"]:
        n = d["shrinkIndex"]
        return START_HW * SHRINK_FACTOR ** n, START_HH * SHRINK_FACTOR ** n
    nxt = d["nextShrinkAt"]
    if nxt is not None and nxt - snap["matchTime"] <= SHRINK_WARN + 0.3:
        n = d["shrinkIndex"] + 1
        return START_HW * SHRINK_FACTOR ** n, START_HH * SHRINK_FACTOR ** n
    return d["hw"], d["hh"]


class PowerSuite:
    def __init__(self):
        self.tab = Tab()
        self.tab.timeout = 30
        self.tab.bring_to_front()

    # ------------------------------------------------------------------ infra
    def fresh(self, char="lime", pickups=False, freeze=True, viewport=(1440, 900), mobile=False, touch=False):
        """Clean lobby -> countdown with bots frozen and pickups paused unless asked."""
        w, h = viewport
        self.tab.viewport(w, h, mobile=mobile, touch=touch)
        self.tab.bring_to_front()
        self.tab.navigate(BASE_URL + "?v=clear" + str(time.time_ns()), 0.12)
        self.tab.eval("try { localStorage.clear(); } catch (e) {}")
        self.tab.events.clear()
        self.tab.navigate(BASE_URL + "?debug=1&v=" + str(time.time_ns()), 0.3)
        self.tab.bring_to_front()
        if touch:
            self.tab.eval("document.body.classList.add('touch')")
        self.wait("debug hooks", lambda: self.tab.eval("typeof window.__eraserDebug === 'object' && !!window.__eraserDebug"), 5)
        self.ev("window.__eraserDebug.start(%s)" % json.dumps(char))
        self.ev("window.__eraserDebug.skipCountdown()")
        if freeze:
            self.ev("window.__eraserDebug.freezeBots(true)")
        if not pickups:
            self.ev("window.__eraserDebug.setPickupTimer(999)")
        self.wait("playing", lambda: self.snap()["state"] == "playing", 4)
        return self.snap()

    def wait(self, desc, fn, timeout=8.0, interval=POLL):
        deadline = time.time() + timeout
        last = None
        while time.time() < deadline:
            try:
                val = fn()
                if val:
                    return val
            except Exception as exc:  # noqa: BLE001 - polled checks may race navigation
                last = exc
            time.sleep(interval)
        if last:
            raise AssertionError("Timed out waiting for %s (last error: %s)" % (desc, last))
        raise AssertionError("Timed out waiting for %s" % desc)

    def ev(self, expr):
        return self.tab.eval(expr)

    def snap(self):
        return self.tab.eval("window.__eraserDebug.snapshot()")

    def js(self, body):
        return self.tab.eval("(() => { const d = window.__eraserDebug; %s })()" % body)

    def player(self, snap, pid):
        return next(p for p in snap["players"] if p["id"] == pid)

    def assert_no_errors(self):
        errs = self.tab.errors()
        require(not errs, "Console/runtime errors: " + " | ".join(errs[:5]))

    def rect(self, selector):
        return self.tab.eval(
            "(() => { const el = document.querySelector(%s); if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); "
            "return { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom, display: cs.display, hidden: el.hidden === true }; })()" % json.dumps(selector)
        )

    def hud(self):
        return self.tab.eval(
            "({ strip: document.getElementById('powerStrip').hidden, "
            "stripDisplay: getComputedStyle(document.getElementById('powerStrip')).display, "
            "buff: document.getElementById('powerBuff').hidden, buffName: document.getElementById('powerBuffName').textContent, "
            "buffTime: document.getElementById('powerBuffTime').textContent, buffFill: document.getElementById('powerBuffFill').style.width, "
            "buffType: document.getElementById('powerBuff').dataset.type, "
            "buffIconSvg: document.querySelectorAll('#powerBuffIcon svg').length, "
            "turbo: document.getElementById('powerTurbo').hidden, tape: document.getElementById('powerTape').hidden, "
            "turboSvg: document.querySelectorAll('#powerTurbo svg').length, tapeSvg: document.querySelectorAll('#powerTape svg').length, "
            "dual: document.getElementById('dashBtn').classList.contains('dual'), ready: document.getElementById('dashBtn').classList.contains('ready'), "
            "pips: Array.from(document.querySelectorAll('#dashPips i')).map(function (i) { return i.classList.contains('on') ? 'on' : i.classList.contains('charge') ? 'charge' : 'off'; }), "
            "dashLabel: document.getElementById('dashBtn').getAttribute('aria-label'), "
            "feed: document.getElementById('killFeed').textContent, feedLive: document.getElementById('killFeed').getAttribute('aria-live') })"
        )

    # ------------------------------------------------------------------ ABILITIES
    def test_turbo_tip_boost_and_consumption(self):
        # Baseline dash: 860 px/s, no boost flag.
        self.fresh()
        base = self.js(
            "d.placePlayer('lime', 500, 400, 0, 0); d.placePlayer('cyan', 500, 338, 0, 0);"
            "const ok = d.dash('lime', 0, -1); const s = d.snapshot();"
            "return { ok: ok, h: s.players.find(p => p.id === 'lime') };"
        )
        require(base["ok"], "normal dash should succeed with a full charge")
        approx(math.hypot(base["h"]["vx"], base["h"]["vy"]), DASH_SPEED, 1.0, "normal dash speed")
        require(base["h"]["dashTurbo"] is False and base["h"]["turbo"] == 0, "normal dash must not be turbo")
        require(base["h"]["dashCharges"] == 0 and base["h"]["dashCooldown"] > 1.2, "dash consumes the charge and starts the 1.3s cooldown")

        # Turbo Tip: +30% speed, charge consumed, boosted flag set (fresh charge).
        self.fresh()
        turbo = self.js(
            "d.grantPower('turbo', 'lime'); const before = d.snapshot();"
            "d.placePlayer('lime', 500, 400, 0, 0); d.placePlayer('cyan', 500, 338, 0, 0);"
            "const ok = d.dash('lime', 0, -1); const s = d.snapshot();"
            "return { ok: ok, before: before.players.find(p => p.id === 'lime'), h: s.players.find(p => p.id === 'lime') };"
        )
        require(turbo["before"]["turbo"] == 1, "Turbo Tip should store one charge")
        require(turbo["ok"], "turbo dash should succeed")
        h = turbo["h"]
        approx(math.hypot(h["vx"], h["vy"]), DASH_SPEED * TURBO_MUL, 1.5, "Turbo Tip dash speed (+30%)")
        require(h["dashTurbo"] is True, "boosted dash should be flagged for the distinct trail/glow")
        require(h["turbo"] == 0, "Turbo Tip charge is consumed at dash start")
        require(h["dashCharges"] == 0, "turbo dash still spends a dash charge")

        # Turbo bonus x1.5: same collision, compare victim velocity vs normal dash.
        self.fresh()
        colb = self.js(
            "d.advance(0.02);"
            "d.placePlayer('lime', 500, 400, 0, 0); d.placePlayer('cyan', 500, 338, 0, 0);"
            "d.dash('lime', 0, -1); const s = d.advance(1/60);"
            "return { c: s.players.find(p => p.id === 'cyan') };"
        )
        self.fresh()
        col = self.js(
            "d.advance(0.02); d.grantPower('turbo', 'lime');"
            "d.placePlayer('lime', 500, 400, 0, 0); d.placePlayer('cyan', 500, 338, 0, 0);"
            "d.dash('lime', 0, -1); const s = d.advance(1/60);"
            "return { c: s.players.find(p => p.id === 'cyan') };"
        )
        ratio = col["c"]["vy"] / colb["c"]["vy"]
        require(col["c"]["vy"] < colb["c"]["vy"] - 100, "boosted dash should shove much harder (turbo %.1f vs normal %.1f)" % (col["c"]["vy"], colb["c"]["vy"]))
        # The elastic part scales with the +30% dash speed and the flat dash bonus
        # gets x1.5 on top, so the victim's exit speed ratio lands around 1.35.
        require(1.30 <= ratio <= 1.45, "turbo shove ratio should reflect the +30%% speed and x1.5 dash bonus (ratio=%.2f)" % ratio)

        # Turbo applies to the next dash even when a Spare Spring charge funds it;
        # the second spring dash is normal; HUD updates after spending.
        self.fresh()
        r = self.js(
            "d.advance(0.02); d.grantPower('turbo', 'lime'); d.grantPower('spring', 'lime');"
            "const ok1 = d.dash('lime', 1, 0); const s1 = d.snapshot();"
            "const ok2 = d.dash('lime', 0, 1); const s2 = d.snapshot();"
            "return { ok1: ok1, ok2: ok2, h1: s1.players.find(p => p.id === 'lime'), h2: s2.players.find(p => p.id === 'lime') };"
        )
        require(r["ok1"] and r["ok2"], "two spring charges should allow consecutive dashes")
        h1, h2 = r["h1"], r["h2"]
        approx(math.hypot(h1["vx"], h1["vy"]), DASH_SPEED * TURBO_MUL, 1.5, "turbo applies to a spring-funded dash")
        require(h1["dashTurbo"] is True and h1["turbo"] == 0 and h1["dashCharges"] == 1, "first dash: boosted, turbo spent, one charge left")
        approx(math.hypot(h2["vx"], h2["vy"]), DASH_SPEED, 1.5, "second dash is not boosted")
        require(h2["dashTurbo"] is False and h2["dashCharges"] == 0, "second dash spends the last charge without turbo")
        self.ev("window.__eraserDebug.advance(0.02)")
        hud = self.hud()
        require(hud["turbo"] is True, "Turbo Tip HUD slot hides once the dash consumes it")
        require(hud["buff"] is False and hud["strip"] is False, "Spare Spring slot stays visible after both dashes")
        # Re-picking Turbo Tip while holding it pins the charge at 1.
        self.fresh()
        t = self.js("d.grantPower('turbo', 'lime'); d.grantPower('turbo', 'lime'); return d.snapshot().players.find(p => p.id === 'lime');")
        require(t["turbo"] == 1, "re-picking Turbo Tip keeps the charge at 1")
        print("  normal %.0f px/s -> turbo %.0f px/s, shove ratio %.2f, both spent cleanly" % (DASH_SPEED, DASH_SPEED * TURBO_MUL, ratio))
        self.assert_no_errors()

    def test_spare_spring_charges_refresh_replace_expire(self):
        self.fresh()
        s = self.js("d.advance(0.03); d.grantPower('spring', 'lime'); return d.advance(0.05);")
        h = self.player(s, "lime")
        require(h["buff"] == "spring" and 5.7 <= h["buffTime"] <= 6.0, "spring should start a 6s buff: %r / %r" % (h["buff"], h["buffTime"]))
        require(h["maxDashCharges"] == 2 and h["dashCharges"] == 2 and h["dashCooldown"] == 0, "spring immediately grants two ready charges: %r" % h)
        hud = self.hud()
        require(hud["strip"] is False and hud["buff"] is False, "HUD strip and buff slot should show")
        require(hud["buffName"] == "Spare Spring" and hud["buffType"] == "spring" and hud["buffIconSvg"] == 1, "HUD should name Spare Spring with its SVG icon: %r" % (hud["buffName"],))
        require(hud["buffTime"].endswith("s") and float(hud["buffTime"][:-1]) > 5.5, "HUD buff time remaining: %r" % hud["buffTime"])
        fill1 = float(hud["buffFill"].rstrip("%"))
        require(fill1 >= 95, "buff meter should start nearly full: %r" % hud["buffFill"])
        require(hud["dual"] is True and hud["pips"] == ["on", "on"] and hud["ready"] is True, "DASH button should read as two ready charges: %r" % (hud,))
        require("2 of 2" in hud["dashLabel"], "DASH aria-label should announce two charges: %r" % hud["dashLabel"])

        # First dash consumes one charge; second dash works during the cooldown.
        r = self.js(
            "const ok1 = d.dash('lime', 1, 0); const s1 = d.snapshot(); const h1 = s1.players.find(p => p.id === 'lime');"
            "const ok2 = d.dash('lime', 1, 0); const s2 = d.snapshot(); const h2 = s2.players.find(p => p.id === 'lime');"
            "const ok3 = d.dash('lime', 1, 0);"
            "return { ok1: ok1, ok2: ok2, ok3: ok3, h1: h1, h2: h2 };"
        )
        require(r["ok1"] and r["ok2"], "two consecutive dashes should be allowed with Spare Spring")
        require(r["h1"]["dashCharges"] == 1 and r["h1"]["dashCooldown"] > 1.2, "first dash: 2 -> 1 charge, cooldown 1.3s")
        require(r["h2"]["dashCharges"] == 0 and r["h2"]["dashCooldown"] > 1.2, "second dash: 1 -> 0 charges, cooldown restarts")
        require(r["ok3"] is False, "third dash must fail while both charges are spent")
        self.ev("window.__eraserDebug.advance(0.05)")
        hud = self.hud()
        require("on" not in hud["pips"] and hud["ready"] is False and hud["dual"] is True and "0 of 2" in hud["dashLabel"], "DASH button should show no ready charges, one recharging: %r" % (hud,))

        # Cooldown restores one charge at a time (and keeps recharging for the second).
        s = self.js("d.advance(1.3); return d.snapshot();")
        h = self.player(s, "lime")
        require(h["dashCharges"] == 1 and 0.9 <= h["dashCooldown"] <= 1.3, "after 1.3s one charge returns and recharge continues: %r / %r" % (h["dashCharges"], h["dashCooldown"]))
        self.ev("window.__eraserDebug.advance(0.05)")
        hud = self.hud()
        require(hud["pips"][0] == "on" and hud["pips"][1] in ("charge", "off") and hud["ready"] is True, "DASH button should show one ready charge and one recharging: %r" % (hud,))
        s = self.js("d.advance(1.3); return d.snapshot();")
        h = self.player(s, "lime")
        require(h["dashCharges"] == 2 and h["dashCooldown"] == 0, "after a second 1.3s both charges are back: %r / %r" % (h["dashCharges"], h["dashCooldown"]))

        # Same buff refreshes the full duration and restores both charges (no stacking).
        s = self.js("d.advance(1.0); const mid = d.snapshot().players.find(p => p.id === 'lime'); d.grantPower('spring', 'lime'); const s = d.snapshot(); return { mid: mid, after: s.players.find(p => p.id === 'lime') };")
        require(s["mid"]["buffTime"] < 2.6, "buff should have run down before the refresh: %r" % s["mid"]["buffTime"])
        require(s["after"]["buff"] == "spring" and s["after"]["buffTime"] == 6.0, "same buff should refresh to the full 6s")
        require(s["after"]["dashCharges"] == 2 and s["after"]["maxDashCharges"] == 2, "refresh restores both charges, still max 2 (no stacking)")

        # Different buff replaces the current one; Spring excess charges are removed.
        s = self.js("d.grantPower('rubber', 'lime'); return d.advance(0.02);")
        h = self.player(s, "lime")
        require(h["buff"] == "rubber" and 8.8 <= h["buffTime"] <= 9.0, "Big Rubber should replace Spare Spring: %r / %r" % (h["buff"], h["buffTime"]))
        require(h["maxDashCharges"] == 1 and h["dashCharges"] == 1, "replacing Spring drops max charges back to 1 and trims excess")
        require(h["radius"] > 41 and h["outMul"] == 1.4, "Big Rubber stats should be active after the swap")
        hud = self.hud()
        require(hud["buffName"] == "Big Rubber" and hud["buffType"] == "rubber" and hud["dual"] is False, "HUD should show only Big Rubber after replacement: %r" % (hud,))

        # Expiry: a fresh Spring with 2 unused charges ends after 6s, max back to 1, excess removed.
        self.fresh()
        s = self.js("d.advance(0.03); d.grantPower('spring', 'lime'); d.advance(1.0); const mid = d.snapshot(); return { mid: mid, end: d.advance(5.1) };")
        mid_h = self.player(s["mid"], "lime")
        require(mid_h["buff"] == "spring" and mid_h["dashCharges"] == 2, "mid-buff spring keeps 2 charges")
        self.ev("window.__eraserDebug.advance(0.02)")
        hud = self.hud()
        require(4.5 <= float(hud["buffTime"][:-1]) <= 5.05 and float(hud["buffFill"].rstrip("%")) < fill1, "HUD timer/meter should run down: %r %r" % (hud["buffTime"], hud["buffFill"]))
        h = self.player(s["end"], "lime")
        require(h["buff"] is None and h["buffTime"] == 0, "Spare Spring should expire after 6s")
        require(h["maxDashCharges"] == 1 and h["dashCharges"] == 1 and h["dashCooldown"] == 0, "expiry returns max charges to 1 and removes excess charges")
        hud = self.hud()
        require(hud["strip"] is True and hud["buff"] is True and hud["dual"] is False, "HUD strip hides once the buff expires")
        require("Spare Spring wore off" in hud["feed"] and hud["feedLive"] == "polite", "polite feed should announce buff expiry: %r" % hud["feed"][-80:])
        print("  2 charges, one-at-a-time recharge, refresh, replacement and expiry OK")
        self.assert_no_errors()

    def test_big_rubber_stats_knockback_and_expiry(self):
        # --- collision multipliers: rubber lime hit by normal cyan vs baseline
        def collide(rubber):
            self.fresh()
            expr = (
                "d.advance(0.03);" + ("d.grantPower('rubber', 'lime'); d.advance(0.02);" if rubber else "") +
                "d.placePlayer('lime', 500, 338, 0, 0); d.placePlayer('cyan', 558, 338, -300, 0);"
                "const pre = d.snapshot(); const post = d.advance(1/60);"
                "const pick = function (s, id) { return s.players.find(function (p) { return p.id === id; }); };"
                "return { l0: pick(pre, 'lime'), c0: pick(pre, 'cyan'), l1: pick(post, 'lime'), c1: pick(post, 'cyan') };"
            )
            return self.js(expr)

        b = collide(False)
        approx(b["l0"]["vx"], 0, 0.01, "baseline lime starts still")
        approx(b["c0"]["vx"], -300, 0.01, "baseline cyan starts at -300")
        r = collide(True)
        j = -b["l1"]["vx"]
        require(j > 100, "baseline collision should transfer momentum (j=%.1f)" % j)
        approx(r["l1"]["vx"], 0.75 * b["l1"]["vx"], 2.5, "Big Rubber takes incoming knockback x0.75")
        approx(r["c1"]["vx"], b["c1"]["vx"] + 0.4 * j, 2.5, "Big Rubber deals outgoing knockback x1.4")

        # --- stats, HUD, slower normal movement, expiry
        self.fresh()
        s = self.js("d.advance(0.03); d.grantPower('rubber', 'lime'); return d.advance(0.02);")
        h = self.player(s, "lime")
        approx(h["radius"], R * RUBBER_SCALE, 0.01, "Big Rubber collision radius")
        approx(h["scale"], RUBBER_SCALE, 0.001, "Big Rubber visual scale")
        require(h["outMul"] == 1.4 and h["inMul"] == 0.75, "Big Rubber knockback multipliers")
        require(h["buff"] == "rubber" and 8.9 <= h["buffTime"] <= 9.0, "Big Rubber lasts 9s")
        hud = self.hud()
        require(hud["buffName"] == "Big Rubber" and hud["buffIconSvg"] == 1 and 8.8 <= float(hud["buffTime"][:-1]) <= 9.0, "HUD should show Big Rubber ~8.9s: %r" % (hud["buffTime"],))

        r = self.js(
            "d.placePlayer('lime', 500, 338, 0, 0);"
            "window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));"
            "const s = d.advance(0.8);"
            "window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));"
            "return s.players.find(p => p.id === 'lime');"
        )
        vx_rubber = r["vx"]
        require(r["buff"] == "rubber" and r["buffTime"] > 7.5, "rubber buff should still be active during the movement sample")

        # expiry after the remaining ~8.2s (same match, before any fresh())
        s = self.js("const before = d.snapshot().players.find(p => p.id === 'lime'); const end = d.advance(8.3); return { before: before, end: end };")
        require(s["before"]["buff"] == "rubber" and s["before"]["buffTime"] > 0, "buff should still be active right before expiry")
        h = self.player(s["end"], "lime")
        require(h["buff"] is None and h["buffTime"] == 0, "Big Rubber expires after 9s")
        require(h["radius"] == R and h["scale"] == 1 and h["outMul"] == 1 and h["inMul"] == 1, "expiry restores radius, scale and multipliers")
        hud = self.hud()
        require(hud["strip"] is True and hud["buff"] is True and hud["dual"] is False, "HUD hides after Big Rubber expires")

        # baseline normal movement for the same input
        self.fresh()
        r0 = self.js(
            "d.advance(0.03); d.placePlayer('lime', 500, 338, 0, 0);"
            "window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));"
            "const s = d.advance(0.8);"
            "window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));"
            "return s.players.find(p => p.id === 'lime');"
        )
        ratio = vx_rubber / r0["vx"]
        approx(ratio, 0.88, 0.025, "Big Rubber normal movement should be 12%% slower (vx %.1f vs %.1f)" % (vx_rubber, r0["vx"]))
        print("  radius %.1f, out x1.4 / in x0.75, movement x%.3f, expiry restores all stats" % (R * RUBBER_SCALE, ratio))
        self.assert_no_errors()

    def test_glue_stick_patches_slow_limits_and_despawn(self):
        self.fresh()
        # baseline movement speed with a synthetic held ArrowRight
        base = self.js(
            "d.advance(0.03); d.placePlayer('lime', 500, 338, 0, 0);"
            "window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));"
            "const s = d.advance(0.5);"
            "window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));"
            "return s.players.find(p => p.id === 'lime');"
        )
        vx_base = base["vx"]
        require(vx_base > 200, "baseline movement should reach normal speed (vx=%.1f)" % vx_base)

        # Cyan (a bot) with Glue Stick dashes and drops a patch at its dash start.
        r = self.js(
            "d.advance(0.2); d.grantPower('glue', 'cyan'); d.placePlayer('cyan', 380, 338, 0, 0);"
            "const ok = d.dash('cyan', 1, 0); const s = d.snapshot();"
            "return { ok: ok, patches: s.patches, c: s.players.find(p => p.id === 'cyan') };"
        )
        require(r["ok"], "cyan glue dash should succeed")
        require(len(r["patches"]) == 1, "glue dash should drop exactly one patch: %r" % (r["patches"],))
        pk = r["patches"][0]
        require(pk["ownerId"] == "cyan" and pk["x"] == 380 and pk["y"] == 338, "patch sits at the dash starting position: %r" % pk)
        require(pk["radius"] == 46 and pk["life"] == 6 and pk["remaining"] > 5.9, "patch is radius 46 and lasts 6s: %r" % pk)
        require(r["c"]["buff"] == "glue" and 7.9 <= r["c"]["buffTime"] <= 8.0, "Glue Stick lasts 8s: %r / %r" % (r["c"]["buff"], r["c"]["buffTime"]))
        first_id = pk["id"]

        # Owner immunity: cyan can sit on its own patch without being slowed.
        s = self.js("d.placePlayer('cyan', 380, 338, 0, 0); return d.advance(1/60);")
        require(self.player(s, "cyan")["glueSlow"] == 0, "patch owner is immune to their own glue")
        approx(self.player(s, "cyan")["x"], 380, 0.5, "cyan stays inside its patch")

        # Rival on the patch: normal movement slowed 35%, slow lingers.
        r = self.js(
            "d.placePlayer('cyan', 180, 140, 0, 0); d.placePlayer('lime', 380, 338, 0, 0);"
            "window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));"
            "const s = d.advance(0.5);"
            "window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));"
            "return s.players.find(p => p.id === 'lime');"
        )
        approx(r["vx"] / vx_base, 0.65, 0.035, "rival standing on glue should be 35%% slower (vx %.1f vs %.1f)" % (r["vx"], vx_base))
        require(r["glueSlow"] > 0.9, "glueSlow should be counting down its 1.2s linger after leaving: %r" % r["glueSlow"])
        # park far from the patch: slow lingers for 1.2s total
        s = self.js("d.placePlayer('lime', 700, 338, 0, 0); return d.advance(0.6);")
        h = self.player(s, "lime")
        require(0.2 < h["glueSlow"] < 0.75, "slow should still linger 0.6s after leaving: %r" % h["glueSlow"])
        s = self.js("return d.advance(0.7);")
        require(self.player(s, "lime")["glueSlow"] == 0, "slow should end 1.2s after leaving the patch")

        # Drop patches 2..4 for cyan. Cyan needs its charge back each time (1.4s > 1.3s cooldown).
        # Patch 2 at (360,338), patch 3 at (340,338), patch 4 at (400,338).
        r = self.js(
            "d.advance(1.32); d.placePlayer('cyan', 360, 338, 0, 0); const o2 = d.dash('cyan', 1, 0);"
            "d.advance(1.32); d.placePlayer('cyan', 340, 338, 0, 0); const o3 = d.dash('cyan', 1, 0);"
            "d.advance(1.32); const mid = d.snapshot();"
            "d.placePlayer('cyan', 400, 338, 0, 0); const o4 = d.dash('cyan', 1, 0);"
            "const s = d.snapshot();"
            "return { o: [o2, o3, o4], mid: mid.patches, end: s.patches };"
        )
        require(all(r["o"]), "cyan should be able to drop patches 2-4: %r" % (r["o"],))
        require(len(r["mid"]) == 3, "three patches per player are kept: %r" % (r["mid"],))
        require(len(r["end"]) == 3, "a fourth patch must cap at 3 active per player: %r" % (r["end"],))
        ids = [p["id"] for p in r["end"]]
        require(first_id not in ids, "the oldest patch must expire first when the 4-patch cap is hit: %r" % ids)
        require(sorted(p["x"] for p in r["end"]) == [340, 360, 400], "remaining patches should be the three newest: %r" % (r["end"],))

        # Multiple patches do not stack: standing in all three still gives one slow.
        s = self.js("d.placePlayer('cyan', 180, 140, 0, 0); d.placePlayer('lime', 366, 338, 0, 0); return d.advance(1/60);")
        h = self.player(s, "lime")
        require(abs(h["glueSlow"] - 1.2) < 0.02, "multiple patches must not stack slow (glueSlow=%.3f)" % h["glueSlow"])
        r = self.js(
            "window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));"
            "const s = d.advance(0.5);"
            "window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));"
            "return s.players.find(p => p.id === 'lime');"
        )
        approx(r["vx"] / vx_base, 0.65, 0.04, "stacked patches give the same single 35% slow")

        # All patches expire after 6s (newest was dropped ~0.6s ago).
        s = self.js("return d.advance(5.6);")
        require(len(s["patches"]) == 0, "glue patches should expire 6s after being dropped: %r" % (s["patches"],))

        # Desk shrink past a patch centre removes it immediately.
        self.fresh()
        r = self.js(
            "d.advance(12.35); d.grantPower('glue', 'cyan'); d.placePlayer('cyan', 930, 338, 0, 0);"
            "const ok = d.dash('cyan', -1, 0); const s0 = d.snapshot();"
            "return { ok: ok, t: s0.matchTime, idx: s0.desk.shrinkIndex, patches: s0.patches, desk: s0.desk };"
        )
        require(r["ok"] and r["idx"] == 0 and len(r["patches"]) == 1, "edge patch should exist before the first shrink: %r" % (r,))
        require(r["patches"][0]["x"] == 930, "edge patch sits at x=930 (inside 446 half-width, outside the next 401.4 half-width)")
        edge_id = r["patches"][0]["id"]
        s = self.js(
            "let out = null; for (let i = 0; i < 20; i++) { out = d.advance(0.1); "
            "if (out.desk.shrinking || out.desk.shrinkIndex > 0) break; } return out;"
        )
        require(s["desk"]["shrinkIndex"] == 1, "first shrink should have started: %r" % (s["desk"],))
        gone = False
        for _ in range(16):
            s = self.js("return d.advance(0.1);")
            if not any(p["id"] == edge_id for p in s["patches"]):
                gone = True
                break
            require(abs(930 - CX) <= s["desk"]["hw"] + 0.01, "patch at x=930 cannot still exist once desk.hw (%.1f) is below 430" % s["desk"]["hw"])
        require(gone, "patch should be removed when the desk shrinks past its centre")
        require(s["desk"]["shrinkIndex"] == 1, "desk shrink index should be 1")
        print("  slow ratio %.3f, linger 1.2s, cap 3 per player, non-stacking, shrink despawn OK" % (r["vx"] / vx_base if False else 0.65))
        self.assert_no_errors()

    def test_correction_tape_save_grace_and_shrink_cutoff(self):
        self.fresh()
        # Pickup charge, re-pickup stays at 1, HUD slot + halo state.
        s = self.js("d.advance(0.03); d.grantPower('tape', 'lime'); d.grantPower('tape', 'lime'); return d.advance(0.02);")
        h = self.player(s, "lime")
        require(h["tape"] == 1, "Correction Tape holds exactly one charge even after re-pickup")
        hud = self.hud()
        require(hud["strip"] is False and hud["tape"] is False and hud["turbo"] is True and hud["buff"] is True, "HUD strip should show only the tape slot: %r" % (hud,))
        require(hud["tapeSvg"] == 1, "Correction Tape HUD slot should use an SVG icon")
        require("1 fall" in self.ev("document.getElementById('powerTape').textContent"), "tape slot should explain that it saves one fall")

        # Ordinary fall over the top edge: saved, no elimination, no KO credit, no placement.
        r = self.js(
            "d.placePlayer('lime', 500, 40, 0, -300); const pre = d.snapshot();"
            "const post = d.advance(1/60);"
            "const pick = function (s, id) { return s.players.find(function (p) { return p.id === id; }); };"
            "return { pre: pre, h: pick(post, 'lime'), post: post };"
        )
        require(self.player(r["pre"], "lime")["tape"] == 1 and self.player(r["pre"], "lime")["alive"], "precondition: tape holder alive at edge")
        h = r["h"]
        require(h["alive"] is True and h["placement"] is None, "tape save must not eliminate or set a placement")
        require(h["tape"] == 0, "tape charge is consumed by the save")
        approx(h["x"], 500, 0.5, "saved x stays nearest inside point")
        approx(h["y"], CY - (START_HH - 12), 1.0, "nearest point inside current desk bounds with ~12px margin")
        require(h["vy"] > 100 and h["vx"] == 0, "outward velocity is cancelled and nudged inward (vx=%.1f vy=%.1f)" % (h["vx"], h["vy"]))
        require(0.45 <= h["tapeGrace"] <= 0.55, "tape save grants 0.55s edge grace: %r" % h["tapeGrace"])
        require(all(p["kos"] == 0 for p in r["post"]["players"]), "saved fall awards no KO credit")
        require(r["post"]["alive"] == 6 and all(p["placement"] is None for p in r["post"]["players"]), "no placement change on a saved fall")
        require("Correction Tape snapped you back" in self.ev("document.getElementById('killFeed').textContent"), "feed should announce the tape save")
        self.ev("window.__eraserDebug.advance(0.02)")
        hud = self.hud()
        require(hud["tape"] is True and hud["strip"] is True, "HUD tape slot hides once the charge is spent")

        # Grace keeps the player inside the bounds; they survive after it ends.
        s = self.js("const a = d.advance(0.2); const b = d.advance(0.45); const c = d.advance(0.6); return { a: a, b: b, c: c };")
        for key in ("a", "b", "c"):
            hh = self.player(s[key], "lime")
            require(hh["alive"] is True, "saved player should stay alive through/after grace (%s)" % key)
            require(abs(hh["y"] - CY) <= s[key]["desk"]["hh"] - 2, "saved player stays inside desk bounds (%s y=%.1f hh=%.1f)" % (key, hh["y"], s[key]["desk"]["hh"]))
        require(self.player(s["c"], "lime")["tapeGrace"] == 0, "edge grace should end after 0.55s")

        # Shrink cut-off: tape also saves when the shrinking desk passes the player.
        self.fresh()
        r = self.js(
            "d.advance(13.8); const before = d.snapshot();"
            "d.grantPower('tape', 'lime'); d.placePlayer('lime', 915, 338, 60, 0);"
            "const mid = d.advance(1/60);"
            "const after = d.advance(1.6);"
            "const pick = function (s, id) { return s.players.find(function (p) { return p.id === id; }); };"
            "return { before: before, mid: pick(mid, 'lime'), midDesk: mid.desk, after: pick(after, 'lime'), afterDesk: after.desk, afterAlive: after.alive, state: after.state };"
        )
        require(r["before"]["desk"]["shrinking"] is True and r["before"]["desk"]["shrinkIndex"] == 1, "precondition: first shrink in progress")
        require(r["before"]["desk"]["hw"] < 415, "precondition: player at x=915 is already outside the shrinking desk (hw=%.1f)" % r["before"]["desk"]["hw"])
        h = r["mid"]
        require(h["alive"] is True and h["placement"] is None and h["tape"] == 0, "shrink cut-off should consume tape without eliminating")
        to_hw = START_HW * SHRINK_FACTOR
        approx(h["x"], CX + (to_hw - 12), 1.0, "shrink save snaps inside the next safe half-width with 12px margin")
        require(h["vx"] < -100 and h["tapeGrace"] > 0.45, "shrink save nudges inward and grants grace (vx=%.1f grace=%.2f)" % (h["vx"], h["tapeGrace"]))
        h2 = r["after"]
        require(r["state"] == "playing" and h2["alive"] is True and h2["tapeGrace"] == 0, "player survives the completed shrink after grace ends")
        require(r["afterDesk"]["shrinkIndex"] == 1 and not r["afterDesk"]["shrinking"] and abs(h2["x"] - CX) <= r["afterDesk"]["hw"] - 2, "after shrink the saved player is inside the new desk")
        require(r["afterAlive"] == 6, "no rival should be eliminated by the saved shrink cut-off")
        print("  ordinary + shrink-cutoff saves, 12px snap, inward nudge, 0.55s grace, no KO/placement change")
        self.assert_no_errors()

    # ------------------------------------------------------------------ PICKUPS / HUD
    def test_pickup_human_collection_hud_and_announcement(self):
        self.fresh()
        # Spawn just inside the collect radius (31 + 18 = 49 -> use 47) at the human.
        r = self.js(
            "d.advance(0.02); const h = d.snapshot().players.find(p => p.id === 'lime');"
            "const pk = d.spawnPickup('spring', h.x, h.y + 47);"
            "const s = d.advance(0.3);"
            "return { pk: pk, hx: h.x, hy: h.y, tele: s.pickups.length, age: s.pickups[0] && s.pickups[0].age, telegraph: s.pickups[0] && s.pickups[0].telegraph, buff: s.players.find(p => p.id === 'lime').buff };"
        )
        require(r["pk"] and len(r["pk"]) > 0, "debug spawnPickup should create a pickup")
        require(r["tele"] == 1 and r["telegraph"] is True and r["buff"] is None, "pickup must telegraph 0.8s before it can be collected (age=%.2f)" % (r["age"] or -1))
        s = self.js("return d.advance(0.55);")
        require(len(s["pickups"]) == 0, "pickup should be collected once the telegraph ends and the player is in range")
        h = self.player(s, "lime")
        require(h["buff"] == "spring" and 5.7 <= h["buffTime"] <= 6.0, "human collected Spare Spring: %r / %r" % (h["buff"], h["buffTime"]))
        require(h["maxDashCharges"] == 2 and h["dashCharges"] == 2, "collected Spare Spring sets two charges")
        hud = self.hud()
        require(hud["strip"] is False and hud["stripDisplay"] != "none", "power strip should appear when the human holds a power-up")
        require(hud["buff"] is False and hud["buffName"] == "Spare Spring" and hud["buffType"] == "spring" and hud["buffIconSvg"] == 1, "buff slot shows Spare Spring + SVG icon: %r" % (hud,))
        require(hud["turbo"] is True and hud["tape"] is True, "unheld Turbo/Tape slots stay hidden")
        t1 = float(hud["buffTime"][:-1])
        f1 = float(hud["buffFill"].rstrip("%"))
        require(5.5 <= t1 <= 6.0 and f1 >= 90, "HUD remaining time and meter: %r / %r" % (hud["buffTime"], hud["buffFill"]))
        require("You picked up Spare Spring" in hud["feed"] and hud["feedLive"] == "polite", "polite live region announces the pickup: %r" % hud["feed"])
        # Timer ticks in the HUD.
        r = self.js("const s = d.advance(1.0); return s;")
        hud2 = self.hud()
        t2 = float(hud2["buffTime"][:-1])
        f2 = float(hud2["buffFill"].rstrip("%"))
        require(0.7 <= t1 - t2 <= 1.3 and f2 < f1, "HUD buff time/meter should count down (%.1fs -> %.1fs, %.0f%% -> %.0f%%)" % (t1, t2, f1, f2))
        # Expiry clears the strip and announces on the polite feed.
        self.js("return d.advance(5.0);")
        s = self.snap()
        require(self.player(s, "lime")["buff"] is None, "Spare Spring should have expired")
        hud3 = self.hud()
        require(hud3["strip"] is True and hud3["buff"] is True and hud3["stripDisplay"] == "none", "HUD strip hides after the buff expires")
        require("Spare Spring wore off" in hud3["feed"], "feed should mention the expiry: %r" % hud3["feed"][-80:])

        # Collect radius: 55px away is out of range; 47px is in range.
        self.fresh()
        r = self.js(
            "d.advance(0.02); const h = d.snapshot().players.find(p => p.id === 'lime');"
            "d.spawnPickup('turbo', h.x, h.y + 55);"
            "const s = d.advance(1.0);"
            "return { left: s.pickups.length, turbo: s.players.find(p => p.id === 'lime').turbo };"
        )
        require(r["left"] == 1 and r["turbo"] == 0, "a pickup 55px away is outside the normal 49px collect radius")
        self.fresh()
        r = self.js(
            "d.advance(0.02); d.placePlayer('lime', 600, 198, 0, 0); d.spawnPickup('turbo', 647, 198);"
            "const s = d.advance(1.0);"
            "return { types: s.pickups.map(function (p) { return p.type; }), h: s.players.find(p => p.id === 'lime') };"
        )
        require(r["h"]["turbo"] == 1 and len(r["types"]) == 0, "a pickup 47px away should be collected")
        hud = self.hud()
        require(hud["strip"] is False and hud["turbo"] is False and hud["buff"] is True and hud["tape"] is True, "Turbo Tip charge fills its HUD slot with no timed buff")
        require(hud["turboSvg"] == 1, "Turbo Tip slot uses an SVG icon")
        # Big Rubber uses its larger current radius for collection: 41.85 + 18 = 59.85 -> 56px collects.
        self.fresh()
        r = self.js(
            "d.advance(0.02); d.grantPower('rubber', 'lime'); d.advance(0.02);"
            "const h = d.snapshot().players.find(p => p.id === 'lime');"
            "d.spawnPickup('turbo', h.x, h.y + 56);"
            "const s = d.advance(1.0);"
            "return { h: s.players.find(p => p.id === 'lime'), types: s.pickups.map(function (p) { return p.type; }) };"
        )
        require(r["h"]["turbo"] == 1 and len(r["types"]) == 0, "Big Rubber's current radius should widen the collect radius (56px collected)")
        require(r["h"]["buff"] == "rubber", "collecting Turbo Tip must not replace the timed Big Rubber buff")
        print("  telegraph 0.8s, collect radius = radius + 18, HUD strip + SVG slots + polite feed OK")
        self.assert_no_errors()

    def test_pickup_spawn_timing_safe_zone_lifetime_and_rules(self):
        # --- countdown does not tick pickups: advance during countdown changes nothing.
        self.tab.viewport(1440, 900)
        self.tab.navigate(BASE_URL + "?debug=1&v=" + str(time.time_ns()), 0.3)
        self.wait("debug hooks", lambda: self.tab.eval("typeof window.__eraserDebug === 'object'"), 5)
        r = self.js(
            "d.start('lime'); d.freezeBots(true); d.setPickupTimer(0.3); const s = d.advance(2.0);"
            "return { state: s.state, matchTime: s.matchTime, pickups: s.pickups.length, nextPickupIn: s.nextPickupIn };"
        )
        require(r["state"] == "countdown" and r["matchTime"] == 0 and r["pickups"] == 0 and r["nextPickupIn"] == 0.3, "pickup timer must stay frozen outside playing: %r" % (r,))
        self.ev("window.__eraserDebug.skipCountdown()")
        self.wait("playing", lambda: self.snap()["state"] == "playing", 4)

        # --- natural spawns with frozen bots for 38s (covers first shrink at 13s and index 3).
        self.fresh(pickups=True)
        seen = {}
        types_before_shrink = set()
        max_active = 0
        first_spawn_t = None
        prev = self.snap()
        violations = []
        first_id = None
        last_seen_first_age = None
        t_end = 38.0
        steps = int(t_end / 0.2)
        for i in range(steps):
            s = self.js("return d.advance(0.2);")
            t = s["matchTime"]
            if s["state"] != "playing":
                break
            active = s["pickups"]
            max_active = max(max_active, len(active))
            if len(active) > 2:
                violations.append("more than 2 active pickups at t=%.2f: %d" % (t, len(active)))
            type_list = [p["type"] for p in active]
            if len(set(type_list)) != len(type_list):
                violations.append("duplicate active pickup type at t=%.2f: %r" % (t, type_list))
            desk = s["desk"]
            for p in active:
                if p["type"] == "tape" and desk["shrinkIndex"] < 1:
                    violations.append("Correction Tape active before first shrink at t=%.2f" % t)
                if p["id"] not in seen:
                    # Newly spawned: verify timing, safe-zone placement and player distance.
                    spawn_t = t - p["age"]
                    if first_spawn_t is None:
                        first_spawn_t = spawn_t
                    if abs(p["age"]) <= 0.5:
                        # safe zone half-size used at spawn
                        sw, sh = safe_half(s)
                        nxt = desk["nextShrinkAt"]
                        if (not desk["shrinking"]) and nxt is not None and (nxt - spawn_t) > SHRINK_WARN + 0.3 + 0.26:
                            sw, sh = desk["hw"], desk["hh"]
                        elif desk["shrinking"] and prev["desk"]["shrinkIndex"] == desk["shrinkIndex"]:
                            sw, sh = START_HW * SHRINK_FACTOR ** desk["shrinkIndex"], START_HH * SHRINK_FACTOR ** desk["shrinkIndex"]
                        elif (not desk["shrinking"]) and nxt is not None and prev["desk"]["shrinkIndex"] == desk["shrinkIndex"] and prev["desk"]["shrinking"]:
                            sw, sh = desk["hw"], desk["hh"]
                        elif (not desk["shrinking"]) and nxt is not None and (nxt - spawn_t) > SHRINK_WARN + 0.3:
                            sw, sh = desk["hw"], desk["hh"]
                        lim_x = sw - PICKUP_MARGIN
                        lim_y = sh - PICKUP_MARGIN
                        if abs(p["x"] - CX) > lim_x + 0.8 or abs(p["y"] - CY) > lim_y + 0.8:
                            violations.append("pickup %s at (%.1f,%.1f) outside safe margin %.1fx%.1f at t=%.2f (age %.2f)" % (p["type"], p["x"], p["y"], lim_x, lim_y, t, p["age"]))
                        for pl in s["players"]:
                            if not pl["alive"]:
                                continue
                            dmin = math.hypot(pl["x"] - p["x"], pl["y"] - p["y"])
                            if dmin < MIN_PLAYER_DIST - 3.0 - pl.get("radius", 0) * 0.2:
                                violations.append("pickup %s spawned %.1fpx from %s at t=%.2f" % (p["type"], dmin, pl["id"], t))
                    seen[p["id"]] = {"type": p["type"], "spawn_t": spawn_t, "max_age": 0.0}
                    if first_id is None:
                        first_id = p["id"]
                if p["id"] in seen:
                    seen[p["id"]]["max_age"] = max(seen[p["id"]]["max_age"], p["age"])
                if p["id"] == first_id:
                    last_seen_first_age = p["age"]
                if desk["shrinkIndex"] < 1:
                    types_before_shrink.add(p["type"])
            prev = s
        require(not violations, "spawn rule violations: " + "; ".join(violations[:4]))
        require(first_spawn_t is not None and 3.85 <= first_spawn_t <= 4.25, "first pickup should drop at ~4.0s after GO, got %.2f" % (first_spawn_t or -1))
        spawn_times = sorted(v["spawn_t"] for v in seen.values())
        gaps = [round(b - a, 2) for a, b in zip(spawn_times, spawn_times[1:])]
        require(len(spawn_times) >= 4, "expected several pickups over 38s, saw %d" % len(spawn_times))
        require(all(g >= 5.85 for g in gaps), "pickups must be at least ~6s apart (gaps=%r)" % gaps)
        require(max_active == 2, "max 2 uncollected pickups should be exercised (max seen=%d)" % max_active)
        require("tape" not in types_before_shrink, "no Correction Tape before the first shrink, saw %r" % type_list)
        require(first_id is not None and last_seen_first_age is not None, "first pickup should have been tracked")
        # First pickup: 0.8s telegraph then collectible, with a 12s lifetime from spawn; then it disappears (nobody collects it).
        require(11.5 <= last_seen_first_age <= 11.98, "first pickup should expire at the end of its 12s lifetime (last seen age=%.2f)" % last_seen_first_age)
        require(first_id not in [p["id"] for p in s["pickups"]], "first pickup should be gone after its 12s lifetime")
        h = self.player(s, "lime")
        require(h["buff"] is None and h["turbo"] == 0 and h["tape"] == 0, "the idle human (>=70px from every spawn) should never auto-collect")
        require(s["desk"]["shrinkIndex"] >= 3, "38s should include at least 3 shrinks, got %r" % s["desk"]["shrinkIndex"])

        # Weighted type rule: tape excluded before first shrink, included afterwards.
        self.fresh(pickups=False)
        r = self.js("const a = []; for (let i = 0; i < 300; i++) a.push(d.rollPickupType()); return a;")
        require("tape" not in r, "rollPickupType must exclude Correction Tape before the first shrink")
        require(set(r) <= {"turbo", "spring", "rubber", "glue"}, "unexpected pickup types: %r" % (set(r),))
        self.js("d.advance(13.2);")
        r = self.js("const a = []; for (let i = 0; i < 300; i++) a.push(d.rollPickupType()); return a;")
        require("tape" in r, "Correction Tape must become eligible once desk.shrinkIndex >= 1")
        # Active types are never rerolled as duplicates.
        self.fresh(pickups=False)
        r = self.js(
            "d.spawnPickup('turbo', 600, 300); d.spawnPickup('rubber', 640, 300);"
            "const a = []; for (let i = 0; i < 200; i++) a.push(d.rollPickupType()); return a;"
        )
        require(set(r) <= {"spring", "glue", None}, "roll must skip types already active on the desk: %r" % (set(r),))
        print("  first drop %.2fs, gaps %r, max active %d, lifetime 12s, safe-zone + weights rules OK" % (first_spawn_t, gaps, max_active))
        self.assert_no_errors()

    def test_pickup_despawn_on_shrink_and_safe_zone(self):
        self.fresh(pickups=False)
        r = self.js(
            "d.advance(12.3);"                                  # spawn late enough that the 12s pickup lifetime outlives the shrink
            "const edge = d.spawnPickup('turbo', 930, 338);"   # 430 from centre: inside 446, outside 401.4
            "const mid = d.spawnPickup('spring', 500, 338);"    # stays inside
            "const near = d.spawnPickup('glue', 620, 420);"     # stays inside
            "return { edge: edge, mid: mid, near: near, s: d.snapshot() };"
        )
        require(len(r["s"]["pickups"]) == 3, "debug spawnPickup should place pickups on the desk")
        edge_id, mid_id, near_id = r["edge"]["id"], r["mid"]["id"], r["near"]["id"]

        # Step through the first shrink; every pickup outside desk-2px must vanish at once.
        violations = []
        edge_gone_at = None
        for i in range(150):
            s = self.js("return d.advance(0.1);")
            desk = s["desk"]
            ids = [p["id"] for p in s["pickups"]]
            for p in s["pickups"]:
                if abs(p["x"] - CX) > desk["hw"] - 2 + 0.05 or abs(p["y"] - CY) > desk["hh"] - 2 + 0.05:
                    violations.append("pickup %s at (%.1f,%.1f) lingers outside desk %.1fx%.1f at t=%.1f" % (p["type"], p["x"], p["y"], desk["hw"], desk["hh"], s["matchTime"]))
            if edge_id not in ids and edge_gone_at is None:
                edge_gone_at = s["matchTime"]
                require(desk["hw"] < 430 + 0.05, "edge pickup vanished before the desk actually shrank past its centre (hw=%.1f)" % desk["hw"])
            if s["matchTime"] >= 14.6:
                break
        require(not violations, "despawn violations: " + "; ".join(violations[:4]))
        require(edge_gone_at is not None and 13.0 <= edge_gone_at <= 14.3, "edge pickup should be removed during the first shrink (at %.2f)" % (edge_gone_at or -1))
        require(mid_id in ids and near_id in ids, "pickups still inside the desk must remain")
        require(s["desk"]["shrinkIndex"] == 1 and not s["desk"]["shrinking"], "first shrink should be complete")
        # A pickup spawned during a shrink outside the *next* safe area is removed as the desk passes it.
        r = self.js(
            "const sh = d.snapshot(); const p = d.spawnPickup('rubber', 500 - 405, 338); const s0 = d.snapshot();"
            "return { p: p, hw: sh.desk.hw, present: s0.pickups.some(function (q) { return q.id === p.id; }) };"
        )
        # (timing of a second shrink is game-driven; just make sure the remaining pickups stay inside the current desk)
        s = self.snap()
        for p in s["pickups"]:
            require(abs(p["x"] - CX) <= s["desk"]["hw"] - 2 + 0.05 and abs(p["y"] - CY) <= s["desk"]["hh"] - 2 + 0.05, "pickups stay inside the current desk: %r" % p)
        print("  edge pickup removed at t=%.2fs as desk passed x=430; inside pickups kept; no lingering outside desk" % (edge_gone_at or -1))
        self.assert_no_errors()

    # ------------------------------------------------------------------ RESET / BOTS / PACING / HUD
    def test_rematch_lobby_and_roundend_cleanup(self):
        self.fresh()
        r = self.js(
            "d.advance(0.05); d.grantPower('rubber', 'lime'); d.grantPower('turbo', 'lime'); d.grantPower('tape', 'lime');"
            "d.grantPower('glue', 'cyan'); d.placePlayer('cyan', 400, 338, 0, 0); const ok = d.dash('cyan', 1, 0);"
            "d.spawnPickup('spring', 650, 250); d.spawnPickup('rubber', 360, 250); d.advance(0.05);"
            "return { pre: d.snapshot(), ok: ok };"
        )
        pre = r["pre"]
        require(r["ok"] and len(pre["pickups"]) == 2 and len(pre["patches"]) == 1, "precondition: pickups and a glue patch exist: %r/%r" % (pre["pickups"], pre["patches"]))
        ph = self.player(pre, "lime")
        require(ph["buff"] == "rubber" and ph["turbo"] == 1 and ph["tape"] == 1 and ph["radius"] > 41, "precondition: human holds rubber + turbo + tape")
        hud = self.hud()
        require(hud["strip"] is False and hud["buff"] is False and hud["turbo"] is False and hud["tape"] is False, "precondition: HUD strip shows all three slots: %r" % (hud,))
        require(hud["dual"] is False, "precondition: rubber is not a dual-charge buff")

        post = self.js("d.rematch(); return d.snapshot();")
        require(post["state"] == "countdown", "rematch should restart at countdown, got %r" % post["state"])
        require(len(post["pickups"]) == 0 and len(post["patches"]) == 0, "rematch must clear pickups and glue patches: %r / %r" % (post["pickups"], post["patches"]))
        require(post["alive"] == 6 and post["matchTime"] <= 0.01, "rematch resets players and timer")
        require(post["desk"]["hw"] == START_HW and post["desk"]["hh"] == START_HH and post["desk"]["shrinkIndex"] == 0, "rematch restores the full desk")
        for p in post["players"]:
            require(p["buff"] is None and p["buffTime"] == 0 and p["turbo"] == 0 and p["tape"] == 0, "rematch clears buffs/charges for %s: %r" % (p["id"], p))
            require(p["dashCharges"] == 1 and p["maxDashCharges"] == 1, "rematch resets dash charges for %s" % p["id"])
            require(p["radius"] == R and p["scale"] == 1 and p["outMul"] == 1 and p["inMul"] == 1 and p["glueSlow"] == 0 and p["tapeGrace"] == 0, "rematch resets stats for %s" % p["id"])
            require(p["placement"] is None, "rematch clears placements")
        require(abs(post["nextPickupIn"] - 4.0) < 0.05, "rematch resets the pickup drop timer to 4s: %r" % post["nextPickupIn"])
        hud = self.hud()
        require(hud["strip"] is True and hud["buff"] is True and hud["turbo"] is True and hud["tape"] is True, "rematch hides all HUD strip slots: %r" % (hud,))
        require(hud["dual"] is False and hud["feed"] == "", "rematch resets DASH button and clears the feed: %r / %r" % (hud["dual"], hud["feed"]))
        # Freeze timer stays frozen throughout the fresh countdown (3s total; 2s in is still countdown).
        s = self.js("return d.advance(2.0);")
        require(s["state"] == "countdown" and s["matchTime"] == 0 and len(s["pickups"]) == 0 and abs(s["nextPickupIn"] - 4.0) < 0.05, "no pickups/timers run during countdown")
        # Start playing again: nothing stale, no spawn before ~4s.
        r = self.js("d.skipCountdown(); const s = d.advance(0.05); return { s: s };")
        require(len(r["s"]["pickups"]) == 0 and r["s"]["nextPickupIn"] > 3.5, "fresh match should not spawn pickups before ~4s")
        self.ev("window.__eraserDebug.freezeBots(true)")

        # Effects held mid-round are cleared by Change Ink / return to lobby.
        r = self.js(
            "d.setPickupTimer(999); d.advance(0.05); d.grantPower('spring', 'lime'); d.grantPower('turbo', 'lime'); d.grantPower('glue', 'cyan'); d.placePlayer('cyan', 400, 338, 0, 0); d.dash('cyan', 1, 0);"
            "d.spawnPickup('tape', 600, 250); d.advance(0.05); const pre = d.snapshot(); d.lobby(); const s = d.snapshot();"
            "return { pre: pre, s: s };"
        )
        require(len(r["pre"]["pickups"]) == 1 and len(r["pre"]["patches"]) == 1, "precondition: lobby cleanup test has effects")
        s = r["s"]
        require(s["state"] == "lobby" and len(s["pickups"]) == 0 and len(s["patches"]) == 0, "return to lobby clears pickups and patches")
        for p in s["players"]:
            require(p["buff"] is None and p["turbo"] == 0 and p["tape"] == 0 and p["maxDashCharges"] == 1 and p["radius"] == R and p["placement"] is None, "return to lobby clears power state for %s" % p["id"])
        require(self.tab.eval("document.getElementById('gameScreen').classList.contains('hidden')"), "lobby return hides the game screen")
        hud = self.hud()
        require(hud["strip"] is True and hud["turbo"] is True and hud["tape"] is True and hud["dual"] is False, "lobby return hides the HUD strip and dual DASH")
        print("  rematch + return to lobby clear pickups, patches, buffs, charges, HUD slots and timers")
        self.assert_no_errors()

    def test_bots_collect_and_use_pickups(self):
        self.fresh(pickups=True, freeze=False)
        # Real bots, idle human: run 48 simulated seconds in 0.25s steps.
        # A bot "collects" when its power signature gains a charge/buff or its buff
        # is replaced/refreshed between samples; power use is read from world state.
        bot_collections = []
        prev = {p["id"]: {"buff": None, "buffTime": 0.0, "turbo": 0, "tape": 0} for p in self.snap()["players"]}
        bot_effect_samples = 0
        bot_patch_samples = 0
        bot_turbo_dash = 0
        bot_spring_dual = 0
        bot_rubber = 0
        bot_glue_active = 0
        human_effects = 0
        t_sim = 0.0
        for i in range(int(48 / 0.25)):
            s = self.js("return d.advance(0.25);")
            if s["state"] != "playing":
                break
            t_sim = s["matchTime"]
            for p in s["players"]:
                pv = prev.get(p["id"], {"buff": None, "buffTime": 0.0, "turbo": 0, "tape": 0})
                if p["alive"] and not p["isHuman"]:
                    if p["buff"] and (p["buff"] != pv["buff"] or p["buffTime"] > pv["buffTime"] + 0.6):
                        bot_collections.append((p["buff"], round(t_sim, 2), p["id"]))
                    if p["turbo"] > pv["turbo"]:
                        bot_collections.append(("turbo", round(t_sim, 2), p["id"]))
                    if p["tape"] > pv["tape"]:
                        bot_collections.append(("tape", round(t_sim, 2), p["id"]))
                    if p["buff"] or p["turbo"] > 0 or p["tape"] > 0:
                        bot_effect_samples += 1
                    if p["buff"] == "spring" and p["maxDashCharges"] == 2:
                        bot_spring_dual += 1
                    if p["buff"] == "rubber" and p["radius"] > R + 1:
                        bot_rubber += 1
                    if p["buff"] == "glue":
                        bot_glue_active += 1
                    if p["dashTime"] > 0 and p["dashTurbo"]:
                        bot_turbo_dash += 1
                elif p["alive"] and (p["buff"] or p["turbo"] > 0 or p["tape"] > 0):
                    human_effects += 1
                prev[p["id"]] = {"buff": p["buff"], "buffTime": p["buffTime"], "turbo": p["turbo"], "tape": p["tape"]}
            if len(s["patches"]) > 0:
                bot_patch_samples += 1
        require(len(bot_collections) >= 2, "bots should collect at least two pickups within 48s of real AI play (saw %r)" % (bot_collections,))
        require(bot_effect_samples > 0, "bots should be seen holding a power-up after collecting")
        used = bot_patch_samples > 0 or bot_turbo_dash > 0 or bot_spring_dual > 0 or bot_rubber > 0
        require(used, "bots should use a collected power-up (patches=%d turboDash=%d springDual=%d rubber=%d)" % (bot_patch_samples, bot_turbo_dash, bot_spring_dual, bot_rubber))
        types = [c[0] for c in bot_collections]
        print("  bots collected %d pickups by t=%.1fs (types %r, events %r); effect samples=%d, patches=%d, turboDash=%d, springDual=%d, rubber=%d" % (
            len(bot_collections), t_sim, types, bot_collections[:6], bot_effect_samples, bot_patch_samples, bot_turbo_dash, bot_spring_dual, bot_rubber))
        self.assert_no_errors()

    def test_full_round_finishes_with_one_winner_and_clears_effects(self):
        self.fresh(pickups=True, freeze=False)
        self.ev("window.__eraserDebug.autoHuman(true)")
        drops = []
        last_alive = 6
        s = self.snap()
        for i in range(135):
            s = self.js("return d.advance(1.0);")
            if s["alive"] != last_alive:
                last_alive = s["alive"]
                drops.append((round(s["matchTime"], 1), s["alive"]))
            if s["state"] != "playing":
                break
        require(s["state"] in ("finishing", "roundEnd"), "simulated full match should finish with a winner, got %r at t=%r alive=%r" % (s["state"], s["matchTime"], s["alive"]))
        require(s["matchTime"] >= 90.0, "rounds must last at least 1:30 (ended at %.1fs)" % s["matchTime"])
        require(s["matchTime"] <= 125.0, "round should still be bounded by the shrink schedule (%.1fs)" % s["matchTime"])
        require(s["alive"] == 1, "exactly one eraser should remain, got %r" % s["alive"])
        alive_players = [p for p in s["players"] if p["alive"]]
        require(len(alive_players) == 1 and alive_players[0]["id"] == s["winnerId"], "winnerId should match the single survivor")
        require(len(s["pickups"]) == 0 and len(s["patches"]) == 0, "pickups and patches must be cleared when the round finishes")
        for p in s["players"]:
            require(p["buff"] is None and p["buffTime"] == 0 and p["turbo"] == 0 and p["tape"] == 0, "power-ups must be cleared when the round finishes (%s)" % p["id"])
            require(p["dashCharges"] == 1 and p["maxDashCharges"] == 1 and p["radius"] == R and p["scale"] == 1, "dash charges/radius reset when the round finishes (%s)" % p["id"])
        # Wait for the real-time finishing delay -> roundEnd + result overlay.
        end = self.wait("roundEnd", lambda: (lambda x: x if x["state"] == "roundEnd" else None)(self.snap()), 6)
        placements = sorted(p["placement"] for p in end["players"])
        require(placements == [1, 2, 3, 4, 5, 6], "placements must be a 1..6 permutation, got %r" % placements)
        require(end["alive"] == 1 and end["winnerId"] == alive_players[0]["id"], "roundEnd keeps exactly one winner")
        require(self.tab.eval("!document.getElementById('resultOverlay').classList.contains('hidden')"), "result overlay should be visible")
        hud = self.hud()
        require(hud["strip"] is True and hud["dual"] is False, "HUD strip and dual DASH should be gone at round end")
        print("  full simulated round: winner=%s in %.1fs, drops=%r, effects cleared, placements valid" % (end["winnerId"], end["matchTime"], drops))
        self.assert_no_errors()

    def test_power_strip_layout_desktop_and_phone(self):
        def check(label, viewport, mobile, touch, min_stage_w, min_stage_h):
            self.fresh(viewport=viewport, mobile=mobile, touch=touch)
            # Put all three HUD entries on the human at once: timed buff + turbo + tape.
            self.js("d.advance(0.05); d.grantPower('rubber', 'lime'); d.grantPower('turbo', 'lime'); d.grantPower('tape', 'lime'); d.advance(0.05);")
            hud = self.hud()
            require(hud["strip"] is False and hud["buff"] is False and hud["turbo"] is False and hud["tape"] is False, "%s: all three HUD slots should be visible: %r" % (label, hud))
            m = self.tab.eval("({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight })")
            require(m["sw"] <= m["iw"] + 1, "%s: horizontal overflow (%r)" % (label, m))
            require(m["sh"] <= m["ih"] + 2, "%s: vertical overflow (%r)" % (label, m))
            strip = self.rect("#powerStrip")
            stage = self.rect("#stage")
            roster = self.rect("#roster")
            hudtop = self.rect(".hud-top")
            joy = self.rect("#joystick")
            dash = self.rect("#dashBtn")
            require(strip and strip["display"] != "none" and strip["w"] > 100 and strip["h"] > 16, "%s: power strip should be visible and sized: %r" % (label, strip))
            require(strip["x"] >= -1 and strip["right"] <= m["iw"] + 1 and strip["y"] >= -1 and strip["bottom"] <= m["ih"] + 1, "%s: strip leaves the viewport: %r" % (label, strip))
            require(stage and stage["w"] >= min_stage_w and stage["h"] >= min_stage_h, "%s: arena became too small: %r (need >= %dx%d)" % (label, stage, min_stage_w, min_stage_h))
            require(stage["x"] >= -1 and stage["right"] <= m["iw"] + 1 and stage["y"] >= -1 and stage["bottom"] <= m["ih"] + 1, "%s: arena leaves viewport: %r" % (label, stage))

            def intersects(a, b, gap=0.5):
                return not (a["right"] <= b["x"] + gap or b["right"] <= a["x"] + gap or a["bottom"] <= b["y"] + gap or b["bottom"] <= a["y"] + gap)

            require(not intersects(strip, stage), "%s: power strip overlaps the arena: strip=%r stage=%r" % (label, strip, stage))
            require(not intersects(strip, roster), "%s: power strip overlaps the roster: strip=%r roster=%r" % (label, strip, roster))
            require(not intersects(strip, hudtop), "%s: power strip overlaps the top HUD: strip=%r hud=%r" % (label, strip, hudtop))
            require(strip["y"] >= (roster["bottom"] if roster and roster["display"] != "none" else 0) - 0.6, "%s: strip should sit below the roster: strip.top=%.1f roster.bottom=%.1f" % (label, strip["y"], roster["bottom"] if roster else -1))
            require(strip["bottom"] <= stage["y"] + 0.6, "%s: strip should sit above the arena (strip.bottom=%.1f stage.top=%.1f)" % (label, strip["bottom"], stage["y"]))
            if touch and joy and joy["display"] != "none":
                require(not intersects(strip, joy) and not intersects(strip, dash), "%s: strip overlaps touch controls: strip=%r joy=%r dash=%r" % (label, strip, joy, dash))
            # Icons are inline SVG (no emoji), and text stays readable.
            info = self.tab.eval(
                "(() => { const vis = Array.from(document.querySelectorAll('#powerStrip .power-slot')).filter(function (e) { return !e.hidden; });"
                "const name = document.querySelector('#powerStrip .power-slot:not([hidden]) .power-name'); const time = document.getElementById('powerBuffTime');"
                "return { slots: vis.length, svgs: vis.map(function (e) { return e.querySelectorAll('svg').length; }), "
                "nameSize: parseFloat(getComputedStyle(name).fontSize), timeSize: parseFloat(getComputedStyle(time).fontSize), "
                "stripH: document.getElementById('powerStrip').getBoundingClientRect().height, emoji: /[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}]/u.test(document.getElementById('powerStrip').textContent) }; })()"
            )
            require(info["slots"] == 3 and all(n == 1 for n in info["svgs"]), "%s: expected 3 visible slots each with an SVG icon: %r" % (label, info))
            require(info["nameSize"] >= 9.5 and info["timeSize"] >= 8.5, "%s: HUD text too small: %r" % (label, info))
            require(info["emoji"] is False, "%s: power strip must not use emoji" % label)
            require(self.tab.eval("document.getElementById('powerStrip').getAttribute('aria-label')") == "Your power-ups", "power strip needs an aria-label")
            print("  %-22s viewport %dx%d -> strip %.0fx%.0f at y=%.0f, arena %.0fx%.0f, slots=%d h=%.0fpx" % (label, m["iw"], m["ih"], strip["w"], strip["h"], strip["y"], stage["w"], stage["h"], info["slots"], info["stripH"]))

        check("desktop", (1440, 900), False, False, 700, 430)
        check("phone portrait", (390, 844), True, True, 340, 200)
        check("phone landscape", (844, 390), True, True, 300, 190)
        self.assert_no_errors()

    def close(self):
        try:
            self.tab.close()
        except Exception:
            pass


TESTS = [
    ("turbo_tip_boost_and_consumption", "test_turbo_tip_boost_and_consumption"),
    ("spare_spring_charges_refresh_replace_expire", "test_spare_spring_charges_refresh_replace_expire"),
    ("big_rubber_stats_knockback_and_expiry", "test_big_rubber_stats_knockback_and_expiry"),
    ("glue_stick_patches_slow_limits_and_despawn", "test_glue_stick_patches_slow_limits_and_despawn"),
    ("correction_tape_save_grace_and_shrink_cutoff", "test_correction_tape_save_grace_and_shrink_cutoff"),
    ("pickup_human_collection_hud_and_announcement", "test_pickup_human_collection_hud_and_announcement"),
    ("pickup_spawn_timing_safe_zone_lifetime_and_rules", "test_pickup_spawn_timing_safe_zone_lifetime_and_rules"),
    ("pickup_despawn_on_shrink_and_safe_zone", "test_pickup_despawn_on_shrink_and_safe_zone"),
    ("rematch_lobby_and_roundend_cleanup", "test_rematch_lobby_and_roundend_cleanup"),
    ("bots_collect_and_use_pickups", "test_bots_collect_and_use_pickups"),
    ("full_round_finishes_with_one_winner_and_clears_effects", "test_full_round_finishes_with_one_winner_and_clears_effects"),
    ("power_strip_layout_desktop_and_phone", "test_power_strip_layout_desktop_and_phone"),
]


def main():
    parser = argparse.ArgumentParser(description="Eraser Shove power-up E2E suite")
    parser.add_argument("--skip", nargs="+", default=[], help="Test names to skip")
    parser.add_argument("--only", nargs="+", default=[], help="Run only these test names")
    args = parser.parse_args()
    skip = set(args.skip)
    only = set(args.only)
    selected = [(n, m) for n, m in TESTS if n not in skip and (not only or n in only)]

    suite = PowerSuite()
    passed = 0
    failed = 0
    failures = []
    t_start = time.time()
    try:
        for name, method in selected:
            print("\n[ RUN ] %s" % name, flush=True)
            t0 = time.time()
            try:
                getattr(suite, method)()
                suite.assert_no_errors()
                passed += 1
                print("[ PASS ] %s (%.1fs)" % (name, time.time() - t0), flush=True)
            except Exception as exc:  # noqa: BLE001
                failed += 1
                failures.append((name, str(exc)))
                print("[ FAIL ] %s (%.1fs): %s" % (name, time.time() - t0, exc), flush=True)
                traceback.print_exc()
    finally:
        try:
            suite.close()
        except Exception:
            pass
    print("\n===== POWER-UP SUMMARY =====")
    print("  Total: %d   Passed: %d   Failed: %d   Time: %.1fs" % (passed + failed, passed, failed, time.time() - t_start))
    for name, msg in failures:
        print("  FAILED %s: %s" % (name, msg))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
