#!/usr/bin/env python3
"""Eraser Shove - focused end-to-end smoke suite (Chrome DevTools Protocol).

Standalone runner (not pytest). Uses tests/cdp_client.py, a static server on
http://127.0.0.1:8000/ and Chrome with --remote-debugging-port=9222.

Run:
    python tests/e2e_cdp.py
    python tests/e2e_cdp.py --skip round_end_auto_match_and_rematch round_end_human_out_bot_win_change_ink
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
CHARS = {
    "lime": "Lime", "cyan": "Cyan", "orange": "Orange",
    "pink": "Pink", "violet": "Violet", "yellow": "Yellow",
}
ORDINAL = {1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 5: "5th", 6: "6th"}
ROUND_TIMEOUT = 150.0
POLL = 0.15


def require(cond, msg):
    if not cond:
        raise AssertionError(msg)


def fmt_time(seconds):
    s = int(math.floor(max(0, seconds)))
    return "%d:%02d" % (s // 60, s % 60)


class Suite:
    def __init__(self):
        self.tab = Tab()
        self.tab.timeout = 30
        self.tab.bring_to_front()

    # ------------------------------------------------------------------ infra
    def fresh(self, debug=True, viewport=(1440, 900), mobile=False, touch=False, add_touch_class=False):
        """Load a clean lobby (cleared localStorage, cache-busted URL)."""
        w, h = viewport
        self.tab.viewport(w, h, mobile=mobile, touch=touch)
        self.tab.bring_to_front()
        # Visit the origin once so localStorage can be cleared, then load clean.
        self.tab.navigate(BASE_URL + "?v=clear" + str(time.time_ns()), 0.15)
        self.tab.eval("try { localStorage.clear(); } catch (e) {}")
        self.tab.events.clear()
        qs = ("debug=1&" if debug else "") + "v=" + str(time.time_ns())
        self.tab.navigate(BASE_URL + "?" + qs, 0.35)
        self.tab.bring_to_front()
        if add_touch_class:
            self.tab.eval("document.body.classList.add('touch')")
        self.wait("six cards", lambda: self.tab.eval("document.querySelectorAll('.char-card').length") == 6, 6)
        self.wait(
            "card images",
            lambda: self.tab.eval(
                "Array.from(document.querySelectorAll('.char-card img')).every(function (i) { return i.complete && i.naturalWidth > 0; })"
            ),
            6,
        )
        if debug:
            self.wait("debug hooks", lambda: self.tab.eval("typeof window.__eraserDebug === 'object' && !!window.__eraserDebug"), 5)

    def wait(self, desc, fn, timeout=8.0, interval=POLL):
        deadline = time.time() + timeout
        last_exc = None
        while time.time() < deadline:
            try:
                val = fn()
                if val:
                    return val
            except Exception as exc:  # noqa: BLE001 - polled checks can throw while navigating
                last_exc = exc
            time.sleep(interval)
        if last_exc:
            raise AssertionError("Timed out waiting for %s (last error: %s)" % (desc, last_exc))
        raise AssertionError("Timed out waiting for %s" % desc)

    def snap(self):
        return self.tab.eval("window.__eraserDebug.snapshot()")

    def wait_state(self, states, timeout=8.0):
        if isinstance(states, str):
            states = [states]
        return self.wait("state in %s" % (states,), lambda: (lambda s: s if s["state"] in states else None)(self.snap()), timeout)

    def click_sel(self, selector, wait=0.12):
        expr = """(() => {
            const el = document.querySelector(%s);
            if (!el) return null;
            el.scrollIntoView({ block: 'center', inline: 'center' });
            const r = el.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
        })()""" % json.dumps(selector)
        info = self.tab.eval(expr)
        require(info and info["w"] > 0 and info["h"] > 0, "Element not clickable/visible: %s (%r)" % (selector, info))
        self.tab.click(info["x"], info["y"])
        time.sleep(wait)
        return info

    def rect(self, selector):
        return self.tab.eval(
            "(() => { const el = document.querySelector(%s); if (!el) return null; const r = el.getBoundingClientRect(); "
            "return { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom, "
            "display: getComputedStyle(el).display, visibility: getComputedStyle(el).visibility }; })()" % json.dumps(selector)
        )

    def left(self, selector):
        val = self.tab.eval("(() => { const r = document.querySelector(%s).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()" % json.dumps(selector))
        return val

    def key_hold(self, key, code, vk, seconds):
        self.tab.key("keyDown", key, code, vk)
        time.sleep(seconds)
        self.tab.key("keyUp", key, code, vk)

    def press_space(self):
        # rawKeyDown with text lets native buttons activate on key-up when the
        # page does not preventDefault. The game only preventDefaults Space
        # while a round is live; on the result overlay it stays a normal button key.
        self.tab.key("rawKeyDown", " ", "Space", 32, text=" ")
        self.tab.key("keyUp", " ", "Space", 32)

    def human(self, snap=None):
        snap = snap or self.snap()
        return next((p for p in snap["players"] if p.get("isHuman")), None)

    def start_playing(self, real_click=True, auto_human=False):
        if real_click:
            self.click_sel("#playBtn")
        else:
            self.tab.eval("window.__eraserDebug.start('lime')")
        self.wait_state("countdown", 3)
        if auto_human:
            self.tab.eval("window.__eraserDebug.autoHuman(true)")
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        snap = self.wait_state("playing", 4)
        self.wait("GO overlay hidden", lambda: self.tab.eval("document.getElementById('countdown').classList.contains('hidden')"), 3)
        return self.snap() if snap is None else snap

    def assert_no_errors(self):
        errs = self.tab.errors()
        require(not errs, "Console/runtime errors: " + " | ".join(errs[:5]))

    def assert_valid_round(self, snap, require_bot_winner=False):
        require(snap["state"] == "roundEnd", "expected roundEnd, got %r" % snap["state"])
        players = snap["players"]
        require(snap["alive"] == 1, "expected exactly 1 alive player, got %r" % snap["alive"])
        placements = sorted([(p.get("placement") if p.get("placement") is not None else 0) for p in players])
        require(placements == [1, 2, 3, 4, 5, 6], "placements must be a 1..6 permutation, got %r" % placements)
        alive = [p for p in players if p.get("alive")]
        require(len(alive) == 1, "exactly one player should be alive, got %d" % len(alive))
        winner = alive[0]
        require(winner["id"] == snap["winnerId"], "winnerId %r does not match the surviving player %r" % (snap["winnerId"], winner["id"]))
        require(winner["placement"] == 1, "winner placement should be 1, got %r" % winner["placement"])
        if require_bot_winner:
            require(not winner.get("isHuman"), "expected a bot winner, but the human survived")
        return winner

    def wheel(self, delta_y, x=720, y=480):
        self.tab.send("Input.dispatchMouseEvent", {
            "type": "mouseWheel", "x": x, "y": y, "deltaX": 0, "deltaY": delta_y,
        })

    def menu_scroll_top(self):
        return self.tab.eval("document.getElementById('menuScroll').scrollTop")

    def assert_no_overflow(self, msg=""):
        m = self.tab.eval(
            "({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight })"
        )
        require(m["sw"] <= m["iw"], "horizontal overflow%s: scrollWidth=%s innerWidth=%s" % (msg, m["sw"], m["iw"]))
        return m

    # ------------------------------------------------------------------ LOBBY
    def test_lobby_loads_and_cards(self):
        self.fresh()
        require(self.tab.eval("document.title") == "Eraser Shove", "tab title should be exactly 'Eraser Shove' (no Final Bell)")
        menu = self.tab.eval("""(() => {
          const t = (id) => (document.getElementById(id) || {}).textContent || '';
          const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, bottom: b.bottom }; };
          const lobbyText = document.getElementById('lobby').innerText;
          return {
            brand: document.querySelector('.brand-title').textContent.trim(),
            hasKicker: !!document.querySelector('#lobby .kicker'),
            coachCard: !!document.querySelector('.coach-card'),
            video: !!document.querySelector('#lobby video'),
            lobbyText: lobbyText,
            siteText: (document.querySelector('.site-url') || {}).textContent || '',
            siteHref: (document.querySelector('.site-url') || {}).getAttribute ? document.querySelector('.site-url').getAttribute('href') : '',
            site: r('.site-url'), title: r('#lobby .hero-title'), stats: r('#matchStats'),
            picker: r('.hero-actions .picker'), start: r('#playBtn'), friends: r('#deskSection'),
            statsLabel: (document.querySelector('.stats-label') || {}).textContent || '',
            total: t('statTotal'), solo: t('statSolo'), friendsCount: t('statFriends'),
            sectionTitle: t('deskSectionTitle'), badge: (document.querySelector('.friends-badge') || {}).textContent || '',
            createText: t('createDeskBtn'), joinText: t('joinDeskBtn'),
            codeHint: (document.querySelector('.code-hint') || {}).textContent || '',
            hint: t('creditsJumpBtn'),
            lobbyVisible: !document.getElementById('lobby').classList.contains('hidden'),
            menuVisible: !document.getElementById('menuScroll').classList.contains('hidden'),
            creditsVisible: !!document.getElementById('creditsPage') && document.getElementById('creditsPage').getBoundingClientRect().height > 100
          };
        })()""")
        require(menu["brand"] == "Eraser Shove", "header brand should be just 'Eraser Shove': %r" % menu["brand"])
        require(not menu["hasKicker"], "Final Bell / Stage 1 kicker must be removed from the lobby")
        require(not menu["coachCard"] and not menu["video"], "Meet Coach Ink section/video must be removed from the lobby")
        for banned in ("Final Bell", "Meet Coach Ink", "Coach Ink", "Join Desk or Create Desk", "Create Desk", "Join Desk", "Stage 1"):
            require(banned not in menu["lobbyText"], "old copy still present in the lobby: %r" % banned)
        require("eraser-shove.onrender.com" in menu["siteText"], "site URL pill missing: %r" % menu["siteText"])
        require(menu["siteHref"].startswith("https://eraser-shove.onrender.com"), "site URL should link to the live site: %r" % menu["siteHref"])
        require(menu["site"] and menu["title"] and menu["site"]["bottom"] <= menu["title"]["y"] + 1, "site URL should sit above the big Eraser Shove title")
        require(menu["site"]["h"] < menu["title"]["h"], "site URL should stay smaller than the main logo")
        require(menu["stats"] is not None, "Total matches played card missing")
        require("total matches played" in menu["statsLabel"].lower(), "stats label mismatch: %r" % menu["statsLabel"])
        for key in ("total", "solo", "friendsCount"):
            require(menu[key].strip().isdigit(), "stat %s should be a number, got %r" % (key, menu[key]))
        require(menu["sectionTitle"].strip() == "Play with Friends", "friends section title mismatch: %r" % menu["sectionTitle"])
        require("up to 6" in menu["badge"].lower(), "friends badge should mention up to 6 players: %r" % menu["badge"])
        require(menu["createText"].strip().startswith("Create Room"), "create button should read Create Room: %r" % menu["createText"])
        require(menu["joinText"].strip() == "Join Room", "join button should read Join Room: %r" % menu["joinText"])
        require("4 characters" in menu["codeHint"] and "0, O, 1 or I" in menu["codeHint"], "room-code hint missing: %r" % menu["codeHint"])
        require(menu["picker"] and menu["start"] and menu["friends"], "right-column blocks missing")
        require(menu["picker"]["bottom"] <= menu["start"]["y"] + 1, "Pick your Ink must sit above Start match")
        require(menu["start"]["bottom"] <= menu["friends"]["y"] + 1, "Start match must sit above Play with Friends")
        require(menu["site"]["x"] < menu["picker"]["x"], "info column should be on the left, actions on the right (desktop)")
        require("scroll down" in menu["hint"].lower() and "feedback" in menu["hint"].lower(), "scroll-down hint missing: %r" % menu["hint"])
        require(menu["lobbyVisible"] and menu["menuVisible"] and menu["creditsVisible"], "main menu / credits page should both be in the menu scroller")
        cards = self.tab.eval("document.querySelectorAll('.char-card').length")
        require(cards == 6, "expected 6 character cards, got %d" % cards)
        selected = self.tab.eval(
            "Array.from(document.querySelectorAll('.char-card')).filter(function (c) { return c.getAttribute('aria-checked') === 'true'; }).map(function (c) { return c.dataset.id; })"
        )
        require(len(selected) == 1, "expected exactly one selected card, got %r" % selected)
        snap = self.snap()
        require(snap["state"] == "lobby", "expected lobby state, got %r" % snap["state"])
        require(snap["selectedId"] == selected[0], "selectedId and selected card disagree")
        require(self.tab.eval("document.getElementById('chosenName').textContent") == CHARS[selected[0]], "chosenName label mismatch")
        require(self.tab.eval("document.getElementById('lobby').classList.contains('hidden')") is False, "lobby should be visible")
        require(self.tab.eval("document.getElementById('gameScreen').classList.contains('hidden')") is True, "game screen should be hidden")
        print("  selected Ink:", selected[0])

    def test_lobby_selection_click_and_keyboard(self):
        self.fresh()
        start = self.snap()["selectedId"]
        target = "pink" if start != "pink" else "cyan"
        self.click_sel(".char-card[data-id='%s']" % target)
        self.wait("selected Ink %s" % target, lambda: self.snap()["selectedId"] == target, 2)
        require(self.tab.eval("document.getElementById('chosenName').textContent") == CHARS[target], "CTA label should update")
        require(self.tab.eval("document.querySelectorAll('.char-card[aria-checked=\"true\"]').length") == 1, "only one card may be checked")
        require(self.tab.eval("document.querySelector('.char-card[data-id=\"%s\"]').getAttribute('aria-checked')" % target) == "true", "clicked card aria-checked")
        # Keyboard radio navigation.
        self.tab.eval("document.querySelector('.char-card.selected').focus()")
        self.tab.key("keyDown", "ArrowRight", "ArrowRight", 39)
        self.tab.key("keyUp", "ArrowRight", "ArrowRight", 39)
        time.sleep(0.1)
        after = self.snap()["selectedId"]
        require(after != target, "ArrowRight should move selection (still %s)" % after)
        require(self.tab.eval("document.activeElement && document.activeElement.dataset.id") == after, "focus should follow selection")
        require(self.tab.eval("document.querySelectorAll('.char-card[aria-checked=\"true\"]').length") == 1, "still exactly one checked card")
        print("  click -> %s, ArrowRight -> %s" % (target, after))

    def test_lobby_how_modal(self):
        self.fresh()
        self.click_sel("#howBtn")
        require(self.tab.eval("document.getElementById('howModal').classList.contains('hidden')") is False, "How to Play should open")
        require(self.tab.eval("document.activeElement && document.activeElement.id") == "howClose", "focus should move to the close button")
        self.tab.key("keyDown", "Escape", "Escape", 27)
        self.tab.key("keyUp", "Escape", "Escape", 27)
        self.wait("modal closed via Escape", lambda: self.tab.eval("document.getElementById('howModal').classList.contains('hidden')"), 2)
        require(self.tab.eval("document.activeElement && document.activeElement.id") == "howBtn", "focus should return to How to Play")
        self.click_sel("#howBtn")
        self.click_sel("#howOk")
        require(self.tab.eval("document.getElementById('howModal').classList.contains('hidden')"), "Got it should close the modal")
        self.click_sel("#howBtn")
        self.tab.click(5, 5)
        time.sleep(0.15)
        require(self.tab.eval("document.getElementById('howModal').classList.contains('hidden')"), "backdrop click should close the modal")
        require(self.snap()["state"] == "lobby", "modal should not change game state")

    def test_lobby_sound_toggle(self):
        self.fresh()
        label0 = self.tab.eval("document.getElementById('soundBtn').getAttribute('aria-label')")
        muted0 = self.tab.eval("document.getElementById('soundBtn').classList.contains('muted')")
        self.click_sel("#soundBtn")
        self.wait("mute toggled", lambda: self.tab.eval("document.getElementById('soundBtn').classList.contains('muted')") != muted0, 2)
        label1 = self.tab.eval("document.getElementById('soundBtn').getAttribute('aria-label')")
        require(label1 != label0, "aria-label should update when muting")
        self.click_sel("#soundBtn")
        self.wait("mute restored", lambda: self.tab.eval("document.getElementById('soundBtn').classList.contains('muted')") == muted0, 2)
        require(self.tab.eval("document.getElementById('soundBtn').getAttribute('aria-label')") == label0, "aria-label should restore")
        print("  labels:", label0, "->", label1)

    def test_lobby_brand_link(self):
        self.fresh()
        self.click_sel("#brandLink")
        time.sleep(0.15)
        require(self.snap()["state"] == "lobby", "brand link should not leave the lobby")
        require(self.tab.eval("document.getElementById('howModal').classList.contains('hidden')"), "brand link should not open modals")

    def test_lobby_resources_fonts_and_no_errors(self):
        self.fresh()
        events = self.tab.events
        reqs = [e["params"]["request"]["url"] for e in events if e.get("method") == "Network.requestWillBeSent"]
        external = [u for u in reqs if u.startswith("http") and not u.startswith(BASE_URL)]
        require(not external, "external network requests found: %r" % external[:3])
        bad = []
        for e in events:
            if e.get("method") == "Network.responseReceived":
                status = e["params"]["response"].get("status", 0)
                url = e["params"]["response"].get("url", "")
                if status >= 400 or (url.startswith("http") and not url.startswith(BASE_URL)):
                    bad.append((status, url))
        require(not bad, "bad resource responses: %r" % bad[:3])
        required = [
            "styles.css", "game.js", "assets/fonts/bowlby-one-latin.woff2", "assets/fonts/dm-sans-latin.woff2",
        ] + ["assets/characters/%s.png" % cid for cid in CHARS]
        missing = [p for p in required if not any(p in u for u in reqs)]
        require(not missing, "resources never requested: %r" % missing)
        # The Coach Ink turnaround video was removed with the old lobby card.
        require(not any("ink-turnaround" in u for u in reqs), "Coach Ink video assets must no longer be requested")
        require(self.tab.eval("!document.querySelector('video')"), "no <video> should remain in the page")
        self.tab.eval("document.fonts.ready")
        require(self.tab.eval("document.fonts.check('16px \"Bowlby One\"')"), "Bowlby One should be loaded")
        require(self.tab.eval("document.fonts.check('16px \"DM Sans\"')"), "DM Sans should be loaded")
        self.assert_no_errors()
        print("  requests: %d, all local; fonts OK; no Coach Ink video" % len(reqs))

    def test_lobby_a11y_basics(self):
        self.fresh()
        require(self.tab.eval("document.querySelectorAll('h1').length") == 1, "lobby should have exactly one h1")
        dupes = self.tab.eval(
            "Array.from(document.querySelectorAll('[id]')).map(function (e) { return e.id; }).filter(function (id, i, a) { return a.indexOf(id) !== i; })"
        )
        require(not dupes, "duplicate ids: %r" % dupes)
        nameless = self.tab.eval(
            "Array.from(document.querySelectorAll('button')).filter(function (b) { return b.offsetParent !== null; })"
            ".filter(function (b) { return ((b.getAttribute('aria-label') || b.textContent || '').trim()) === ''; }).length"
        )
        require(nameless == 0, "%d visible buttons lack accessible names" % nameless)
        require(self.tab.eval("document.getElementById('characterGrid').getAttribute('role')") == "radiogroup", "character grid should be a radiogroup")
        require(self.tab.eval("Array.from(document.querySelectorAll('.char-card')).every(function (c) { return c.getAttribute('role') === 'radio'; })"), "cards should be role=radio")
        require(self.tab.eval("document.getElementById('gameCanvas').getAttribute('aria-label')").strip() != "", "canvas needs an aria-label")
        require(self.tab.eval("document.getElementById('countdown').getAttribute('aria-live')") == "assertive", "countdown should be assertive live region")
        require(self.tab.eval("document.getElementById('killFeed').getAttribute('aria-live')") == "polite", "kill feed should be a polite live region")
        for dialog_id, title_id in (("howModal", "howTitle"), ("resultOverlay", "resultTitle")):
            require(self.tab.eval("document.getElementById('%s').getAttribute('role')" % dialog_id) == "dialog", "%s needs role=dialog" % dialog_id)
            require(self.tab.eval("document.getElementById('%s').getAttribute('aria-modal')" % dialog_id) == "true", "%s needs aria-modal" % dialog_id)
            require(self.tab.eval("document.getElementById('%s').getAttribute('aria-labelledby')" % dialog_id) == title_id, "%s needs aria-labelledby=%s" % (dialog_id, title_id))
            require(self.tab.eval("!!document.getElementById('%s')" % title_id), "missing dialog label target #%s" % title_id)

    def test_lobby_no_debug_normal_flow(self):
        self.fresh(debug=False)
        require(self.tab.eval("typeof window.__eraserDebug") == "undefined", "debug object must not exist without ?debug=1")
        self.click_sel("#playBtn")
        self.wait("game screen shown", lambda: self.tab.eval("!document.getElementById('gameScreen').classList.contains('hidden') && document.getElementById('lobby').classList.contains('hidden')"), 2)
        require(self.tab.eval("!document.getElementById('countdown').classList.contains('hidden')"), "countdown should be visible after Play")
        self.wait("countdown hidden", lambda: self.tab.eval("document.getElementById('countdown').classList.contains('hidden')"), 6)
        self.wait("timer started", lambda: self.tab.eval("document.getElementById('timeValue').textContent") != "0:00", 3)
        require(self.tab.eval("document.getElementById('aliveValue').textContent") == "6", "alive count should be 6 during play")
        self.assert_no_errors()

    def test_layout_desktop_fit_and_arena(self):
        for w, h in ((1440, 900), (1366, 768), (1280, 720)):
            self.fresh(viewport=(w, h))
            m = self.assert_no_overflow(" at %dx%d" % (w, h))
            require(m["sh"] <= h + 1, "lobby should fit %dx%d without page scroll (scrollHeight=%s)" % (w, h, m["sh"]))
            out = self.tab.eval(
                "Array.from(document.querySelectorAll('.char-card')).filter(function (c) { const r = c.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1; }).length"
            )
            require(out == 0, "%d character cards fall outside the %dx%d viewport" % (out, w, h))
            # Everything on page 1 must fit inside the snap viewport, and the
            # scroller must be snappable so one wheel/swipe moves a whole page.
            fit = self.tab.eval("""(() => {
              const ms = document.getElementById('menuScroll');
              const bad = [];
              for (const sel of ['.site-url', '#lobby .hero-title', '#matchStats', '#playBtn', '#deskSection', '#creditsJumpBtn']) {
                const e = document.querySelector(sel); if (!e) { bad.push(sel + ':missing'); continue; }
                const r = e.getBoundingClientRect();
                if (r.top < 0 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) bad.push(sel + ':' + Math.round(r.top) + '-' + Math.round(r.bottom));
              }
              return { bad: bad, cls: ms.className, sh: ms.scrollHeight, ch: ms.clientHeight, lobbySh: document.getElementById('lobby').scrollHeight };
            })()""")
            require(not fit["bad"], "menu items outside %dx%d viewport: %r" % (w, h, fit["bad"]))
            require("is-snappable" in fit["cls"], "menu should be scroll-snappable at %dx%d: %r" % (w, h, fit["cls"]))
            require(fit["lobbySh"] <= fit["ch"] + 2, "page 1 content should fit its page at %dx%d: %r" % (w, h, fit))
        # Game screen fit at 1366x768.
        self.fresh(viewport=(1366, 768))
        self.start_playing()
        m = self.assert_no_overflow(" in game at 1366x768")
        require(m["sh"] <= 768 + 1, "game screen should fit 1366x768 (scrollHeight=%s)" % m["sh"])
        stage = self.rect("#stage")
        require(stage["w"] >= 700 and stage["h"] >= 430, "arena too small at 1366x768: %r" % stage)
        require(stage["x"] >= -1 and stage["right"] <= 1367 and stage["y"] >= 0 and stage["bottom"] <= 769, "arena leaves viewport: %r" % stage)
        print("  lobby fits 1440x900, 1366x768, 1280x720; arena %.0fx%.0f at 1366x768" % (stage["w"], stage["h"]))

    def credits_info(self):
        return self.tab.eval("""(() => {
          const links = Array.from(document.querySelectorAll('#creditsPage a')).map(a => ({
            text: a.textContent.replace(/\\s+/g, ' ').replace(/↗/g, '').trim(), href: a.getAttribute('href'),
            target: a.getAttribute('target'), rel: a.getAttribute('rel') || ''
          }));
          const cs = (sel) => getComputedStyle(document.querySelector(sel));
          const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, right: b.right, bottom: b.bottom }; };
          return {
            links: links,
            leftBg: cs('.credits-left').backgroundColor,
            rightBg: cs('.credits-right').backgroundColor,
            nameFont: cs('.credit-name').fontFamily,
            names: Array.from(document.querySelectorAll('.credit-name')).map(e => e.textContent.trim()),
            nameSizes: Array.from(document.querySelectorAll('.credit-name')).map(e => parseFloat(getComputedStyle(e).fontSize)),
            thanks: (document.querySelector('.thanks-label') || {}).textContent.trim(),
            page: r('#creditsPage'), left: r('.credits-left'), right: r('.credits-right'),
            btns: Array.from(document.querySelectorAll('.fb-btn')).map(e => { const b = e.getBoundingClientRect(); return { y: b.top, bottom: b.bottom, left: b.left, right: b.right }; }),
            creditBlocks: Array.from(document.querySelectorAll('.credit-block, .thanks-label')).map(e => { const b = e.getBoundingClientRect(); return { y: b.top, bottom: b.bottom, left: b.left, right: b.right }; }),
            splitDir: cs('.credits-page').gridTemplateColumns.split(' ').length,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1
          };
        })()""")

    def test_lobby_credits_page_and_single_scroll(self):
        self.fresh(viewport=(1440, 900))
        info = self.credits_info()
        expected = {
            "Add your ideas in game": "https://www.rrr.com",
            "Report Bug": "https://www.sss.com",
            "Review / Feedback": "https://www.ggg.com",
            "@rrgzo": "https://www.instagram.com/rrgzo",
            "anuragr3k.vercel.app": "https://anuragr3k.vercel.app",
        }
        by_text = {}
        for link in info["links"]:
            by_text[link["text"]] = link
            require(link["target"] == "_blank", "credit/feedback links should open in a new tab: %r" % link)
            require("noopener" in link["rel"], "external links need rel=noopener: %r" % link)
        for text, href in expected.items():
            require(text in by_text, "missing credits/feedback link %r in %r" % (text, list(by_text)))
            require(by_text[text]["href"] == href, "link %r should point to %s, got %r" % (text, href, by_text[text]["href"]))
        require(info["leftBg"] == "rgb(204, 255, 0)", "feedback half should be game lime: %r" % info["leftBg"])
        require(info["rightBg"] == "rgb(15, 33, 29)", "credits half should be the dark board color: %r" % info["rightBg"])
        require("Bowlby One" in info["nameFont"], "credit names should use the game display font: %r" % info["nameFont"])
        require(info["names"] == ["RRGZO", "Anurag"], "credit names mismatch: %r" % info["names"])
        require(abs(info["nameSizes"][0] - info["nameSizes"][1]) < 0.5, "RRGZO and Anurag should share the same display size: %r" % info["nameSizes"])
        require("special thanks to" in info["thanks"].lower(), "Special thanks label missing: %r" % info["thanks"])
        require(info["splitDir"] == 2, "credits page should be split into two halves on desktop")
        require(info["left"]["w"] > 0 and abs(info["left"]["w"] - info["right"]["w"]) <= 2, "credits halves should be equal width: %r / %r" % (info["left"], info["right"]))
        for i in range(len(info["btns"]) - 1):
            require(info["btns"][i]["bottom"] <= info["btns"][i + 1]["y"] + 1, "feedback buttons should be stacked: %r" % info["btns"])

        # Page 2 sits below page 1 inside the snap scroller.
        require(info["page"]["y"] >= 900 - 2, "credits page should start below the first viewport: %r" % info["page"])
        ch = self.tab.eval("document.getElementById('menuScroll').clientHeight")
        require(ch == 834, "menu scroller height should be viewport minus topbar, got %r" % ch)

        # One wheel-down scrolls the whole page at once; one wheel-up comes back.
        self.wheel(120)
        self.wait("wheel down reaches credits page", lambda: self.menu_scroll_top() >= ch - 2, 2.5)
        pos = self.tab.eval("(() => { const r = document.getElementById('creditsPage').getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })()")
        require(abs(pos["top"] - 66) <= 2 and abs(pos["bottom"] - 900) <= 2, "credits page should fill the viewport under the topbar after one scroll: %r" % pos)
        self.wheel(120)
        time.sleep(0.5)
        require(self.menu_scroll_top() <= ch + 1, "extra wheel down must not scroll past the credits page")
        self.wheel(-120)
        self.wait("wheel up returns to menu", lambda: self.menu_scroll_top() <= 1, 2.5)

        # The scroll-down hint button is keyboard/click accessible and does the same jump.
        self.click_sel("#creditsJumpBtn")
        self.wait("hint click reaches credits page", lambda: self.menu_scroll_top() >= ch - 2, 2.5)

        # Phones: credits stack as two halves and still fit the screen.
        self.fresh(viewport=(390, 844), mobile=True, touch=True, add_touch_class=True)
        mob = self.tab.eval("document.getElementById('menuScroll').clientHeight")
        require(mob == 786, "mobile menu scroller height should be viewport minus topbar, got %r" % mob)
        self.tab.eval("document.getElementById('menuScroll').scrollTop = %d" % mob)
        time.sleep(0.5)
        minfo = self.credits_info()
        require(minfo["leftBg"] == "rgb(204, 255, 0)" and minfo["rightBg"] == "rgb(15, 33, 29)", "mobile credits colors changed: %r / %r" % (minfo["leftBg"], minfo["rightBg"]))
        require(minfo["left"]["y"] >= 56 and minfo["left"]["bottom"] <= 453, "mobile feedback half should fill the top half: %r" % minfo["left"])
        require(minfo["right"]["y"] >= 449 and minfo["right"]["bottom"] <= 846, "mobile credits half should fill the bottom half: %r" % minfo["right"])
        require(abs(minfo["left"]["h"] - minfo["right"]["h"]) <= 2, "mobile halves should be equal height: %r / %r" % (minfo["left"], minfo["right"]))
        for b in minfo["btns"]:
            require(b["y"] >= minfo["left"]["y"] and b["bottom"] <= minfo["left"]["bottom"] and b["left"] >= -1 and b["right"] <= 391, "mobile feedback button outside the lime half: %r" % b)
        for b in minfo["creditBlocks"]:
            require(b["y"] >= minfo["right"]["y"] and b["bottom"] <= minfo["right"]["bottom"], "mobile credit block outside the dark half: %r" % b)
        require(not minfo["overflowX"], "credits page should not overflow horizontally on mobile")
        self.assert_no_errors()
        print("  credits: 5 links verified, split colors, Bowlby names; 1 wheel down/up flips pages; mobile stacks and fits")

    def test_menu_stats_counter_updates_after_solo_match(self):
        self.fresh(viewport=(1440, 900))
        base = self.tab.eval("fetch('/api/stats', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)")
        if not base or not base.get("ok"):
            print("  skipped: /api/stats unavailable (static-only server)")
            return
        # The menu shows the server numbers.
        self.wait("menu shows server stats", lambda: self.tab.eval("document.getElementById('statTotal').textContent") == "{:,}".format(base["total"]), 3)
        require(self.tab.eval("document.getElementById('statSolo').textContent") == "{:,}".format(base["solo"]), "solo stat mismatch before match")
        require(self.tab.eval("document.getElementById('statFriends').textContent") == "{:,}".format(base["friends"]), "friends stat mismatch before match")

        # Fast-forward a complete solo round (advance stops at 'finishing'; the
        # real-time finishing beat then reaches roundEnd and shows the result).
        self.tab.eval("window.__eraserDebug.start('lime')")
        self.wait_state("countdown", 3)
        self.tab.eval("window.__eraserDebug.autoHuman(true)")
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        self.wait_state("playing", 4)
        self.tab.eval("window.__eraserDebug.advance(140)")
        self.wait_state("roundEnd", 10)
        self.wait("result overlay visible", lambda: not self.tab.eval("document.getElementById('resultOverlay').classList.contains('hidden')"), 3)
        self.wait("solo counter incremented", lambda: self.tab.eval("window.__eraserDebug.stats().solo") == base["solo"] + 1, 4)
        time.sleep(0.4)
        stats = self.tab.eval("window.__eraserDebug.stats()")
        require(stats["solo"] == base["solo"] + 1 and stats["friends"] == base["friends"] and stats["total"] == base["total"] + 1,
                "solo round should increment solo+total exactly once: before=%r after=%r" % (base, stats))
        require(self.tab.eval("document.getElementById('statSolo').textContent") == "{:,}".format(base["solo"] + 1), "solo stat label should update after the round")
        server = self.tab.eval("fetch('/api/stats', { cache: 'no-store' }).then(r => r.json())")
        require(server["solo"] == base["solo"] + 1 and server["friends"] == base["friends"] and server["total"] == base["total"] + 1,
                "server counters mismatch after solo round: %r" % server)

        # Back to the lobby: the total on the menu reflects the new count.
        self.click_sel("#changeBtn")
        self.wait_state("lobby", 4)
        self.wait("lobby total updated", lambda: self.tab.eval("document.getElementById('statTotal').textContent") == "{:,}".format(base["total"] + 1), 4)
        require("is-snappable" in self.tab.eval("document.getElementById('menuScroll').className"), "menu should be snappable again after returning to the lobby")
        require(self.menu_scroll_top() <= 1, "returning to the lobby should reset to page 1")
        self.assert_no_errors()
        print("  solo round counted once: total %d -> %d, solo %d -> %d, friends unchanged" % (base["total"], stats["total"], base["solo"], stats["solo"]))

    # ------------------------------------------------------------------ MATCH FLOW
    def test_match_countdown_flow(self):
        self.fresh()
        self.click_sel("#playBtn")
        snap = self.wait_state("countdown", 2)
        require(self.tab.eval("!document.getElementById('countdown').classList.contains('hidden')"), "countdown overlay should be visible")
        require(self.tab.eval("document.getElementById('gameScreen').classList.contains('hidden')") is False, "game screen should be visible")
        require(self.tab.eval("document.getElementById('lobby').classList.contains('hidden')") is True, "lobby should be hidden")
        text = self.tab.eval("document.getElementById('countdown').textContent.trim()")
        require(text in ("3", "2", "1"), "countdown should show a number, got %r" % text)
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        self.wait_state("playing", 3)
        require(self.tab.eval("document.getElementById('countdown').textContent.trim()") == "GO!", "GO! should be shown when play begins")
        self.wait("GO hidden", lambda: self.tab.eval("document.getElementById('countdown').classList.contains('hidden')"), 2)
        self.wait("timer ticking", lambda: self.tab.eval("document.getElementById('timeValue').textContent") != "0:00", 3)

    def test_match_keyboard_movement(self):
        self.fresh()
        self.start_playing()
        h0 = self.human()
        self.key_hold("ArrowRight", "ArrowRight", 39, 0.45)
        time.sleep(0.15)
        h1 = self.human()
        require(h1["alive"], "human should still be alive")
        require(h1["x"] - h0["x"] > 25, "ArrowRight should move the human right (dx=%.1f)" % (h1["x"] - h0["x"]))
        self.key_hold("ArrowDown", "ArrowDown", 40, 0.45)
        time.sleep(0.15)
        h2 = self.human()
        require(h2["y"] - h1["y"] > 25, "ArrowDown should move the human down (dy=%.1f)" % (h2["y"] - h1["y"]))
        self.key_hold("a", "KeyA", 65, 0.35)
        time.sleep(0.15)
        h3 = self.human()
        require(h3["x"] - h2["x"] < -15, "A should move the human left (dx=%.1f)" % (h3["x"] - h2["x"]))
        print("  dx right=%.1f, dy down=%.1f, dx left=%.1f" % (h1["x"] - h0["x"], h2["y"] - h1["y"], h3["x"] - h2["x"]))
        self.assert_no_errors()

    def test_match_dash_and_cooldown(self):
        self.fresh()
        self.start_playing()
        time.sleep(0.1)
        h0 = self.human()
        require(h0["dashCooldown"] <= 0.01, "dash should start ready (cooldown=%r)" % h0["dashCooldown"])
        self.press_space()
        time.sleep(0.08)
        h1 = self.human()
        speed1 = math.hypot(h1["vx"], h1["vy"])
        require(h1["dashCooldown"] > 0.4, "dash should start cooldown (got %r)" % h1["dashCooldown"])
        require(speed1 > 250, "dash should produce a velocity burst (speed=%.1f)" % speed1)
        self.wait("cooldown recovered", lambda: self.human()["dashCooldown"] <= 0.01 or not self.human()["alive"], 3)
        h2 = self.human()
        require(h2["alive"], "human should still be alive")
        self.press_space()
        time.sleep(0.08)
        h3 = self.human()
        require(h3["dashCooldown"] > 0.4, "second dash should work after cooldown (got %r)" % h3["dashCooldown"])
        print("  burst speed=%.1f, cooldown after first dash=%.2f" % (speed1, h1["dashCooldown"]))
        self.assert_no_errors()

    def test_match_hud_roster_and_shrink_states(self):
        self.fresh()
        self.start_playing()
        time.sleep(0.15)
        require(self.tab.eval("document.querySelectorAll('.roster-chip').length") == 6, "roster should show 6 chips")
        require(self.tab.eval("document.querySelectorAll('.roster-chip.you').length") == 1, "roster should mark exactly one YOU chip")
        require(self.tab.eval("document.querySelector('.roster-chip.you').dataset.id") == self.snap()["humanId"], "YOU chip should be the human's Ink")
        require(self.tab.eval("document.querySelector('.roster-chip.you').textContent").find("YOU") >= 0, "YOU chip should say YOU")
        require(self.tab.eval("document.getElementById('aliveValue').textContent") == "6", "alive should start at 6")
        require(self.tab.eval("document.getElementById('shrinkLabel').textContent").strip() == "Desk holds", "initial shrink label should be Desk holds")
        fill0 = float(self.tab.eval("parseFloat(document.getElementById('shrinkFill').style.width)"))
        time.sleep(1.35)
        fill1 = float(self.tab.eval("parseFloat(document.getElementById('shrinkFill').style.width)"))
        require(fill1 < fill0, "shrink bar should drain over time (%.1f%% -> %.1f%%)" % (fill0, fill1))
        snap_now = self.snap()
        hud_time = self.tab.eval("document.getElementById('timeValue').textContent")
        require(hud_time != "0:00", "timer should have advanced after ~1.5s")
        require(hud_time in (fmt_time(snap_now["matchTime"]), fmt_time(snap_now["matchTime"] + 1)), "HUD timer %r should match matchTime %.2f" % (hud_time, snap_now["matchTime"]))
        # Pacing note: the first shrink lands at 13s, with its warning 2.4s earlier.
        self.wait("shrink warning", lambda: self.tab.eval("document.getElementById('shrinkBox').classList.contains('warning')"), 14)
        require(self.tab.eval("document.getElementById('shrinkLabel').textContent").strip() == "Shrink in", "warning label should be Shrink in")
        self.wait("desk shrinking", lambda: self.snap()["desk"]["shrinking"] is True, 4)
        require(self.tab.eval("document.getElementById('shrinkBox').classList.contains('danger')"), "shrinking state should use danger style")
        require(self.tab.eval("document.getElementById('shrinkLabel').textContent").strip() == "Desk shrinking", "shrinking label should be Desk shrinking")
        require(self.tab.eval("document.getElementById('shrinkFill').style.width") == "100%", "shrink bar should be full while shrinking")
        print("  bar %.0f%% -> %.0f%%, warning + shrink states OK" % (fill0, fill1))
        self.assert_no_errors()

    def test_match_character_selection_applies(self):
        self.fresh()
        self.click_sel(".char-card[data-id='cyan']")
        self.wait("cyan selected", lambda: self.snap()["selectedId"] == "cyan", 2)
        self.click_sel("#playBtn")
        self.wait_state("countdown", 2)
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        self.wait_state("playing", 3)
        snap = self.snap()
        require(snap["humanId"] == "cyan", "humanId should be cyan, got %r" % snap["humanId"])
        human = self.human(snap)
        require(human["isHuman"] and human["id"] == "cyan", "the cyan player should be the human")
        require(sum(1 for p in snap["players"] if p.get("isHuman")) == 1, "exactly one human player")
        require(self.tab.eval("document.querySelector('.roster-chip.you').dataset.id") == "cyan", "YOU chip should be cyan")

    # ------------------------------------------------------------------ ROUND END
    def test_round_end_auto_match_and_rematch(self):
        self.fresh()
        self.click_sel("#playBtn")
        self.wait_state("countdown", 2)
        self.tab.eval("window.__eraserDebug.autoHuman(true)")
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        self.wait_state("playing", 3)
        t0 = time.time()
        snap = self.wait_state("roundEnd", ROUND_TIMEOUT)
        real_duration = time.time() - t0
        print("  autoHuman match ended in %.1fs real (matchTime=%.2fs)" % (real_duration, snap["matchTime"]))
        # Pacing: bigger desk + slower shrink => normal rounds run ~1:45-1:50;
        # the schedule guarantees at least 1:30 before the forced collapse.
        require(90 <= snap["matchTime"] <= 130, "matchTime outside sane bounds: %.2f" % snap["matchTime"])
        require(real_duration <= ROUND_TIMEOUT, "round-end took too long: %.1fs" % real_duration)
        winner = self.assert_valid_round(snap)
        human = self.human(snap)
        require(self.tab.eval("document.getElementById('resultOverlay').classList.contains('hidden')") is False, "result overlay should be visible")
        title = self.tab.eval("document.getElementById('resultTitle').textContent").strip()
        sub = self.tab.eval("document.getElementById('resultSub').textContent").strip()
        if winner.get("isHuman"):
            require(title == "You win!", "human win title should be 'You win!', got %r" % title)
            require("kept your eraser" in sub, "human win subtitle mismatch: %r" % sub)
        else:
            require(winner["id"].capitalize() in title and "wins" in title, "bot win title should name winner, got %r" % title)
            require(ORDINAL[human["placement"]] in sub, "bot win subtitle should mention human placement %s: %r" % (ORDINAL[human["placement"]], sub))
        require(self.tab.eval("document.getElementById('statPlace').textContent").strip() == ORDINAL[human["placement"]], "statPlace should show human placement")
        require(self.tab.eval("document.getElementById('statKos').textContent").strip().isdigit(), "statKos should be numeric")
        stat_time = self.tab.eval("document.getElementById('statTime').textContent").strip()
        allowed_times = {fmt_time(snap["matchTime"]), fmt_time(snap["matchTime"] + 0.5)}
        require(stat_time in allowed_times, "statTime %r does not match matchTime %.2f" % (stat_time, snap["matchTime"]))
        rows = self.tab.eval(
            "Array.from(document.querySelectorAll('#placementList .placement-item')).map(function (li) { "
            "return { rank: li.querySelector('.placement-rank').textContent.trim(), text: li.textContent.trim(), first: li.classList.contains('first'), "
            "img: li.querySelector('img') ? li.querySelector('img').naturalWidth : 0 }; })"
        )
        require(len(rows) == 6, "expected 6 standings rows, got %d" % len(rows))
        require([r["rank"] for r in rows] == ["1", "2", "3", "4", "5", "6"], "standings should be ordered 1..6, got %r" % [r["rank"] for r in rows])
        require(rows[0]["first"], "first standings row should have .first")
        require(winner["id"].capitalize() in rows[0]["text"], "first standings row should name the winner: %r" % rows[0]["text"])
        require(all(r["img"] > 0 for r in rows), "all standings thumbnails should load")
        require(self.tab.eval("document.getElementById('championImg').naturalWidth") > 0, "champion image should load")
        require(self.tab.eval("document.querySelectorAll('#confetti span').length") > 0, "confetti spans should exist")
        # Keyboard activation of the focused Rematch button via Space.
        self.wait("rematch focused", lambda: self.tab.eval("document.activeElement && document.activeElement.id") == "rematchBtn", 2)
        self.press_space()
        after = self.wait_state("countdown", 3)
        require(after["alive"] == 6, "rematch should reset alive to 6, got %r" % after["alive"])
        require(all(p["placement"] is None for p in after["players"]), "rematch should clear placements")
        require(after["matchTime"] <= 0.5, "rematch should reset matchTime, got %r" % after["matchTime"])
        require(after["humanId"] == snap["humanId"], "rematch should keep the same Ink")
        require(self.tab.eval("document.getElementById('resultOverlay').classList.contains('hidden')"), "overlay should hide after rematch")
        require(self.tab.eval("!document.getElementById('countdown').classList.contains('hidden')"), "countdown should restart after rematch")
        print("  winner=%s, human placement=%s, title=%r" % (winner["id"], ORDINAL[human["placement"]], title))
        self.assert_no_errors()

    def test_round_end_human_out_bot_win_change_ink(self):
        self.fresh()
        self.start_playing()
        # Drive the human straight off the top edge.
        self.tab.key("keyDown", "ArrowUp", "ArrowUp", 38)
        time.sleep(1.05)
        self.tab.key("keyUp", "ArrowUp", "ArrowUp", 38)
        self.wait("human eliminated", lambda: (lambda h: (not h["alive"]) and h["placement"] == 6)(self.human()), 3)
        feed = self.tab.eval("document.getElementById('killFeed').textContent")
        require("out" in feed.lower(), "kill feed should mention the human is out: %r" % feed)
        t0 = time.time()
        snap = self.wait_state("roundEnd", ROUND_TIMEOUT)
        print("  bot match ended in %.1fs real (matchTime=%.2fs)" % (time.time() - t0, snap["matchTime"]))
        winner = self.assert_valid_round(snap, require_bot_winner=True)
        human = self.human(snap)
        require(human["placement"] == 6, "self-eliminated human should finish 6th, got %r" % human["placement"])
        title = self.tab.eval("document.getElementById('resultTitle').textContent").strip()
        require(title == "%s wins!" % CHARS[winner["id"]], "bot win title mismatch: %r" % title)
        sub = self.tab.eval("document.getElementById('resultSub').textContent").strip()
        require("6th" in sub, "bot win subtitle should mention 6th: %r" % sub)
        require(self.tab.eval("document.getElementById('statPlace').textContent").strip() == "6th", "statPlace should show 6th")
        # Change Ink (real click) returns to the lobby and keeps working.
        self.click_sel("#changeBtn")
        self.wait_state("lobby", 3)
        require(self.tab.eval("document.getElementById('resultOverlay').classList.contains('hidden')"), "overlay should hide in lobby")
        require(self.tab.eval("document.getElementById('gameScreen').classList.contains('hidden')"), "game screen should hide in lobby")
        require(self.tab.eval("document.getElementById('lobby').classList.contains('hidden')") is False, "lobby should be visible")
        self.click_sel(".char-card[data-id='pink']")
        self.wait("pink selected", lambda: self.snap()["selectedId"] == "pink", 2)
        self.click_sel("#playBtn")
        self.wait_state("countdown", 2)
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        self.wait_state("playing", 3)
        snap2 = self.snap()
        require(snap2["humanId"] == "pink", "next match should use Pink, got %r" % snap2["humanId"])
        require(snap2["alive"] == 6, "new match should start with 6 alive")
        self.assert_no_errors()

    def test_resilience_double_click_and_blur(self):
        self.fresh()
        info = self.left("#playBtn")
        cx, cy = info["x"] + info["w"] / 2, info["y"] + info["h"] / 2
        self.tab.click(cx, cy)
        self.tab.click(cx, cy)
        self.wait_state("countdown", 2)
        time.sleep(0.25)
        snap = self.snap()
        require(snap["state"] == "countdown" and snap["alive"] == 6, "double-click should still leave one clean countdown, got %r/%r" % (snap["state"], snap["alive"]))
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        self.wait_state("playing", 3)
        self.tab.eval("window.dispatchEvent(new Event('blur'))")
        time.sleep(0.15)
        require(self.snap()["state"] == "playing", "blur must not break the match")
        self.assert_no_errors()
        # Escape without an open modal must not change state.
        self.tab.key("keyDown", "Escape", "Escape", 27)
        self.tab.key("keyUp", "Escape", "Escape", 27)
        time.sleep(0.1)
        require(self.snap()["state"] == "playing", "Escape during play should not pause/break the match")

    # ------------------------------------------------------------------ MOBILE
    def test_mobile_portrait_and_touch_controls(self):
        self.fresh(viewport=(390, 844), mobile=True, touch=True, add_touch_class=True)
        m = self.assert_no_overflow(" on mobile lobby")
        require(m["sh"] <= 844 + 2, "mobile lobby should fit without page scroll (scrollHeight=%s)" % m["sh"])
        mob = self.tab.eval("""(() => {
          const ms = document.getElementById('menuScroll');
          const bad = [];
          for (const sel of ['.site-url', '#lobby .hero-title', '#matchStats', '#playBtn', '#deskSection', '#creditsJumpBtn']) {
            const e = document.querySelector(sel); if (!e) { bad.push(sel + ':missing'); continue; }
            const r = e.getBoundingClientRect();
            if (r.top < 0 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) bad.push(sel + ':' + Math.round(r.top) + '-' + Math.round(r.bottom));
          }
          const cards = Array.from(document.querySelectorAll('.char-card')).map(c => c.getBoundingClientRect());
          const cols = new Set(cards.map(r => Math.round(r.left))).size;
          return { bad: bad, cls: ms.className, cols: cols, cardsIn: cards.every(r => r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1) };
        })()""")
        require(not mob["bad"], "mobile menu items outside viewport: %r" % mob["bad"])
        require("is-snappable" in mob["cls"], "mobile menu should be scroll-snappable: %r" % mob["cls"])
        require(mob["cols"] == 6 and mob["cardsIn"], "mobile Pick your Ink should show 6 cards in a row inside the viewport: %r" % mob)
        self.click_sel("#playBtn")
        self.wait_state("countdown", 2)
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        self.wait_state("playing", 3)
        m = self.assert_no_overflow(" on mobile game")
        require(m["sh"] <= 844 + 2, "mobile game screen should fit without vertical scroll (scrollHeight=%s)" % m["sh"])
        require(self.tab.eval("getComputedStyle(document.querySelector('.topbar')).display") == "none", "topbar should be hidden in touch play")
        joy = self.rect("#joystick")
        dash = self.rect("#dashBtn")
        require(joy and joy["display"] != "none" and joy["w"] >= 44 and joy["h"] >= 44, "joystick should be visible and >=44px: %r" % joy)
        require(joy["x"] >= -1 and joy["x"] + joy["w"] <= 391 and joy["y"] + joy["h"] <= 845, "joystick should be inside the viewport: %r" % joy)
        require(dash and dash["display"] != "none" and dash["w"] >= 44 and dash["h"] >= 44, "DASH button should be visible and >=44px: %r" % dash)
        require(dash["x"] >= -1 and dash["x"] + dash["w"] <= 391 and dash["y"] + dash["h"] <= 845, "DASH button should be inside the viewport: %r" % dash)
        stage = self.rect("#stage")
        require(stage and stage["w"] >= 300 and stage["h"] >= 180, "arena should be visible on mobile: %r" % stage)
        # Real touch on the DASH button triggers a dash.
        h0 = self.human()
        require(h0["dashCooldown"] <= 0.01, "dash should be ready before touch")
        self.tab.touch_tap(dash["x"] + dash["w"] / 2, dash["y"] + dash["h"] / 2, hold=0.06)
        self.wait("touch dash", lambda: self.human()["dashCooldown"] > 0.3 or not self.human()["alive"], 1.5)
        h1 = self.human()
        require(h1["dashCooldown"] > 0.3, "touch DASH should start cooldown, got %r" % h1["dashCooldown"])
        print("  joystick %.0fpx, DASH %.0fpx, arena %.0fx%.0f, touch dash cooldown=%.2f" % (joy["w"], dash["w"], stage["w"], stage["h"], h1["dashCooldown"]))
        self.assert_no_errors()

    def test_mobile_landscape_fit(self):
        self.fresh(viewport=(844, 390), mobile=True, touch=True, add_touch_class=True)
        self.tab.eval("window.__eraserDebug.start('lime')")
        self.wait_state("countdown", 2)
        self.tab.eval("window.__eraserDebug.skipCountdown()")
        self.wait_state("playing", 3)
        m = self.assert_no_overflow(" on mobile landscape game")
        require(m["sh"] <= 390 + 2, "landscape game should fit without vertical scroll (scrollHeight=%s)" % m["sh"])
        stage = self.rect("#stage")
        require(stage["w"] >= 300 and stage["h"] >= 190, "arena should stay usable in landscape: %r" % stage)
        require(stage["x"] >= -1 and stage["x"] + stage["w"] <= 845 and stage["y"] + stage["h"] <= 391, "arena should fit in landscape viewport: %r" % stage)
        dash = self.rect("#dashBtn")
        require(dash and dash["w"] >= 44 and dash["h"] >= 44, "DASH button should be touch-sized in landscape: %r" % dash)
        print("  landscape arena %.0fx%.0f" % (stage["w"], stage["h"]))
        self.assert_no_errors()

    def close(self):
        self.tab.close()


TESTS = [
    # Lobby
    ("lobby_loads_and_cards", "test_lobby_loads_and_cards"),
    ("lobby_selection_click_and_keyboard", "test_lobby_selection_click_and_keyboard"),
    ("lobby_how_modal", "test_lobby_how_modal"),
    ("lobby_sound_toggle", "test_lobby_sound_toggle"),
    ("lobby_brand_link", "test_lobby_brand_link"),
    ("lobby_resources_fonts_and_no_errors", "test_lobby_resources_fonts_and_no_errors"),
    ("lobby_a11y_basics", "test_lobby_a11y_basics"),
    ("lobby_no_debug_normal_flow", "test_lobby_no_debug_normal_flow"),
    ("layout_desktop_fit_and_arena", "test_layout_desktop_fit_and_arena"),
    ("lobby_credits_page_and_single_scroll", "test_lobby_credits_page_and_single_scroll"),
    ("menu_stats_counter_updates_after_solo_match", "test_menu_stats_counter_updates_after_solo_match"),
    # Match flow
    ("match_countdown_flow", "test_match_countdown_flow"),
    ("match_keyboard_movement", "test_match_keyboard_movement"),
    ("match_dash_and_cooldown", "test_match_dash_and_cooldown"),
    ("match_hud_roster_and_shrink_states", "test_match_hud_roster_and_shrink_states"),
    ("match_character_selection_applies", "test_match_character_selection_applies"),
    # Round end (real-time, slow)
    ("round_end_auto_match_and_rematch", "test_round_end_auto_match_and_rematch"),
    ("round_end_human_out_bot_win_change_ink", "test_round_end_human_out_bot_win_change_ink"),
    # Resilience
    ("resilience_double_click_and_blur", "test_resilience_double_click_and_blur"),
    # Mobile
    ("mobile_portrait_and_touch_controls", "test_mobile_portrait_and_touch_controls"),
    ("mobile_landscape_fit", "test_mobile_landscape_fit"),
]


def main():
    parser = argparse.ArgumentParser(description="Eraser Shove E2E smoke suite")
    parser.add_argument("--skip", nargs="+", default=[], help="Test names to skip")
    parser.add_argument("--only", nargs="+", default=[], help="Run only these test names")
    args = parser.parse_args()
    skip = set(args.skip)
    only = set(args.only)
    selected = [(n, m) for n, m in TESTS if n not in skip and (not only or n in only)]

    suite = Suite()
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
    print("\n===== SUMMARY =====")
    print("  Total: %d   Passed: %d   Failed: %d   Time: %.1fs" % (passed + failed, passed, failed, time.time() - t_start))
    for name, msg in failures:
        print("  FAILED %s: %s" % (name, msg))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
