#!/usr/bin/env python3
"""Eraser Shove — online Desks browser E2E suite (two independent CDP tabs).

Requires:
  * the project's Node server on :8000 — `ERASER_TEST=1 npm start` for the fast
    deterministic `advance` / `skip` test hooks used below (never enabled in
    normal production),
  * Chrome with --remote-debugging-port=9222.

Run:
    python tests/multiplayer_e2e.py
"""
import argparse
import json
import math
import re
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
CODE_RE = re.compile(r"^[A-HJ-NP-Z2-9]{4}$")
POLL = 0.1


def require(cond, msg):
    if not cond:
        raise AssertionError(msg)


def approx(a, b, tol, msg):
    if abs(a - b) > tol:
        raise AssertionError("%s (%.2f vs %.2f, tol %.2f)" % (msg, a, b, tol))


class Client:
    def __init__(self, label):
        self.label = label
        self.tab = Tab()
        self.tab.timeout = 30
        self.tab.bring_to_front()

    def fresh(self, viewport=(1440, 900), mobile=False, touch=False, url=None):
        w, h = viewport
        self.tab.viewport(w, h, mobile=mobile, touch=touch)
        self.tab.bring_to_front()
        if url is None:
            self.tab.navigate(BASE_URL + "?v=clear" + str(time.time_ns()), 0.1)
            self.tab.eval("try { localStorage.clear(); } catch (e) {}")
            self.tab.events.clear()
            self.tab.navigate(BASE_URL + "?debug=1&v=" + str(time.time_ns()), 0.35)
        else:
            self.tab.navigate(url, 0.35)
        if touch:
            self.tab.eval("document.body.classList.add('touch')")
        self.wait("debug hooks", lambda: self.tab.eval("typeof window.__eraserDebug === 'object'"), 5)

    def eval(self, expr):
        return self.tab.eval(expr)

    def snap(self):
        return self.tab.eval("window.__eraserDebug.snapshot()")

    def net(self):
        return self.tab.eval("window.__eraserDebug.net()")

    def click(self, selector, wait=0.08):
        self.tab.bring_to_front()
        info = self.tab.eval("""(() => { const el = document.querySelector(%s); if (!el) return null; el.scrollIntoView({block:'center', inline:'center'}); const r = el.getBoundingClientRect(); return {x: r.left + r.width/2, y: r.top + r.height/2, w: r.width, h: r.height}; })()""" % json.dumps(selector))
        require(info and info["w"] > 0 and info["h"] > 0, "%s: element not clickable: %s" % (self.label, selector))
        self.tab.click(info["x"], info["y"])
        time.sleep(wait)

    def fill(self, selector, text):
        self.tab.eval("(() => { const el = document.querySelector(%s); el.focus(); el.value = %s; el.dispatchEvent(new Event('input', {bubbles:true})); })()" % (json.dumps(selector), json.dumps(text)))

    def key_hold(self, key, code, vk, seconds):
        self.tab.bring_to_front()
        self.tab.key("keyDown", key, code, vk)
        time.sleep(seconds)
        self.tab.key("keyUp", key, code, vk)

    def wait(self, desc, fn, timeout=6.0):
        end = time.time() + timeout
        last = None
        while time.time() < end:
            try:
                val = fn()
                if val:
                    return val
            except Exception as exc:  # noqa: BLE001 - tab may be mid-navigation/closed
                last = exc
            time.sleep(POLL)
        raise AssertionError("%s: timed out waiting for %s%s" % (self.label, desc, (" (" + str(last) + ")") if last else ""))

    def wait_snapshot(self, pred, desc, timeout=8.0):
        return self.wait(desc, lambda: (lambda s: s if pred(s) else None)(self.snap()), timeout)

    def select_ink(self, ink):
        self.click(".char-card[data-id='%s']" % ink)
        self.wait("selected %s" % ink, lambda: self.snap()["selectedId"] == ink, 2)

    def assert_no_errors(self, allow_expected_ws_log=False):
        errs = self.tab.errors()
        if allow_expected_ws_log:
            errs = [e for e in errs if not e.startswith("LOG: WebSocket connection to")]
        require(not errs, "%s console/runtime errors: %s" % (self.label, " | ".join(errs[:4])))

    def close(self):
        try:
            self.tab.close()
        except Exception:
            pass


def players_by_id(snap):
    return {p["id"]: p for p in snap.get("players", [])}


def shared_state(snap):
    """Server-authoritative snapshot minus per-client identity/debug fields."""
    copy = json.loads(json.dumps(snap))
    copy.pop("selectedId", None)
    copy.pop("humanId", None)
    for p in copy.get("players", []):
        p.pop("isHuman", None)
    return json.dumps(copy, sort_keys=True)


def create_desk(c, ink=None):
    if ink:
        c.select_ink(ink)
    c.click("#createDeskBtn")
    c.wait("desk created", lambda: c.net().get("code"), 6)
    return c.net()["code"]


def join_desk(c, code, ink=None):
    if ink:
        c.select_ink(ink)
    c.fill("#deskCodeInput", code.lower())
    c.click("#joinDeskBtn")
    c.wait("joined desk", lambda: c.net().get("code") == code, 6)


def wait_room_players(c, n, timeout=6):
    return c.wait("room players=%d" % n, lambda: (lambda net: net if net.get("players") == n else None)(c.net()), timeout)


def wait_shared_state(c1, c2, timeout=5.0):
    """Wait until both tabs hold the same server snapshot (same seq + same shared state)."""
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            n1 = c1.net()
            s1 = c1.snap()
            n2 = c2.net()
            s2 = c2.snap()
            last = (n1.get("seq"), n2.get("seq"))
            if n1.get("seq") == n2.get("seq") and shared_state(s1) == shared_state(s2):
                return s1
        except Exception as exc:  # noqa: BLE001 - keep polling
            last = str(exc)
        time.sleep(0.04)
    raise AssertionError("timed out waiting for a shared authoritative snapshot (%r)" % (last,))


class MultiplayerSuite:
    def __init__(self):
        self.clients = []

    def pair(self):
        a = Client("host")
        b = Client("guest")
        self.clients.extend([a, b])
        a.fresh()
        b.fresh()
        return a, b

    def start_match(self, host, clients, skip=True):
        host.tab.bring_to_front()
        host.click("#startDeskBtn")
        for c in clients:
            c.wait_snapshot(lambda s: s["state"] in ("countdown", "playing"), "countdown", 6)
        if skip:
            host.eval("window.__eraserDebug.test('skip', {})")
        for c in clients:
            c.wait_snapshot(lambda s: s["state"] == "playing", "playing", 8)

    def skip_and_wait_playing(self, host, clients):
        host.tab.bring_to_front()
        host.eval("window.__eraserDebug.test('skip', {})")
        for c in clients:
            c.wait_snapshot(lambda s: s["state"] == "playing", "playing after skip", 8)

    def finish_match(self, any_client, clients):
        any_client.tab.bring_to_front()
        require(any_client.eval("window.__eraserDebug.test('advance', {seconds: 130})"), "test advance hook should send")
        snaps = []
        for c in clients:
            snaps.append(c.wait_snapshot(lambda s: s["state"] == "roundEnd", "roundEnd", 10))
        return snaps

    def cleanup(self):
        for c in reversed(self.clients):
            c.close()
        self.clients = []

    # ------------------------------------------------------------------ tests
    def test_create_join_seats_copy_url_and_errors(self):
        c1, c2 = self.pair()
        try:
            code = create_desk(c1, "cyan")
            require(CODE_RE.match(code), "desk code format: %r" % code)
            net = c1.net()
            require(net["isHost"] and net["youInk"] == "cyan" and net["phase"] == "lobby", "creator should host as Cyan: %r" % net)
            dom = c1.eval("""(() => ({
              deskLobbyVisible: !document.getElementById('deskLobby').classList.contains('hidden'),
              lobbyHidden: document.getElementById('lobby').classList.contains('hidden'),
              seats: document.querySelectorAll('#deskSeats .seat-card').length,
              localTags: Array.from(document.querySelectorAll('#deskSeats .seat-card.you .seat-tag')).map(e => e.textContent),
              startDisabled: document.getElementById('startDeskBtn').disabled,
              status: document.getElementById('deskLobbyStatus').textContent,
              codeText: document.getElementById('deskRoomCode').textContent,
              url: location.search,
              share: document.getElementById('deskShareUrl').textContent
            }))()""")
            require(dom["deskLobbyVisible"] and dom["lobbyHidden"], "create should open the Desk Lobby view")
            require(dom["seats"] == 6, "six seats expected, got %r" % dom["seats"])
            require(dom["localTags"] == ["YOU", "HOST"], "local seat should be YOU + HOST: %r" % dom["localTags"])
            require(not dom["startDisabled"], "host Start Match should be enabled")
            require("host" in dom["status"] and "bots" in dom["status"], "host status should explain empty seats become bots: %r" % dom["status"])
            require(dom["codeText"] == code, "large code display: %r" % dom["codeText"])
            require(("desk=" + code) in dom["url"], "room URL should carry ?desk=CODE: %r" % dom["url"])
            require(code in dom["share"], "share link should contain the code: %r" % dom["share"])
            c1.wait("start focused", lambda: c1.eval("document.activeElement && document.activeElement.id") == "startDeskBtn", 2)

            join_desk(c2, code, "orange")
            wait_room_players(c1, 2)
            c2.wait("guest room 2", lambda: c2.net().get("players") == 2, 4)
            g = c2.eval("""(() => ({
              status: document.getElementById('deskLobbyStatus').textContent,
              startDisabled: document.getElementById('startDeskBtn').disabled,
              you: Array.from(document.querySelectorAll('#deskSeats .seat-card.you')).map(e => e.dataset.ink),
              hostSeatDisabled: document.querySelector('#deskSeats .seat-card[data-ink="cyan"]').disabled,
              hostTags: document.querySelector('#deskSeats .seat-card[data-ink="cyan"] .seat-tags').textContent,
              localTags: Array.from(document.querySelectorAll('#deskSeats .seat-card.you .seat-tag')).map(e => e.textContent)
            }))()""")
            require(g["status"].strip() == "Waiting for host to start…", "non-host waiting text: %r" % g["status"])
            require(g["startDisabled"], "non-host Start Match must be disabled")
            require(g["you"] == ["orange"], "guest local seat: %r" % g["you"])
            require(g["hostSeatDisabled"], "taken Ink must be disabled for other clients")
            require("HOST" in g["hostTags"], "host seat should be labelled HOST: %r" % g["hostTags"])
            require(g["localTags"] == ["YOU"], "guest tags: %r" % g["localTags"])
            require(c1.eval("document.querySelector('#deskSeats .seat-card[data-ink=\"orange\"] .seat-tags').textContent").find("PLAYER") >= 0, "host should see the guest as PLAYER")

            # Switch the guest to a free Ink; the old seat frees up and uniqueness holds.
            c2.click("#deskSeats .seat-card[data-ink='pink']")
            c2.wait("pink selected", lambda: c2.net().get("youInk") == "pink", 4)
            c1.wait("host sees pink", lambda: c1.eval("document.querySelector('#deskSeats .seat-card[data-ink=\"pink\"] .seat-tags').textContent").find("PLAYER") >= 0, 4)
            require(c1.eval("document.querySelector('#deskSeats .seat-card[data-ink=\"orange\"] .seat-tags').textContent").find("OPEN") >= 0, "vacated Ink should return to OPEN/BOT")
            require(c1.eval("document.querySelector('#deskSeats .seat-card[data-ink=\"pink\"]').disabled"), "the host sees the guest's Ink as taken")
            require(c2.eval("document.querySelector('#deskSeats .seat-card[data-ink=\"cyan\"]').disabled"), "host Ink stays disabled for the guest")

            # Seat switching is keyboard operable (focus + Enter on a free Ink).
            c2.eval("document.querySelector('#deskSeats .seat-card[data-ink=\"violet\"]').focus()")
            require(c2.eval("document.activeElement && document.activeElement.dataset.ink") == "violet", "free seat should be focusable")
            c2.tab.bring_to_front()
            c2.tab.key("rawKeyDown", " ", "Space", 32, text=" ")
            c2.tab.key("keyUp", " ", "Space", 32)
            c2.wait("keyboard seat switch", lambda: c2.net().get("youInk") == "violet", 4)
            require(c2.eval("document.activeElement && document.activeElement.dataset.ink") in ("violet", None), "focus should stay on the seat/grid after keyboard switch")
            c1.wait("host sees violet", lambda: c1.eval("document.querySelector('#deskSeats .seat-card[data-ink=\"violet\"] .seat-tags').textContent").find("PLAYER") >= 0, 4)

            # Copy Code live-region feedback.
            c1.click("#copyCodeBtn")
            c1.wait("copy feedback", lambda: code in c1.eval("document.getElementById('copyCodeStatus').textContent"), 3)
            require(c1.eval("document.getElementById('copyCodeStatus').getAttribute('role')") == "status", "copy status should be a live status region")

            # A shareable ?desk=CODE URL pre-fills the code and invites Join Desk.
            c3 = Client("invite")
            self.clients.append(c3)
            c3.fresh(url=BASE_URL + "?debug=1&desk=" + code)
            require(c3.eval("document.getElementById('deskCodeInput').value") == code, "?desk=CODE should prefill the input")
            require(code in c3.eval("document.getElementById('deskMainMsg').textContent"), "prefilled URL should prompt Join Desk")

            # Wrong format and unknown codes are handled inline.
            c3.fill("#deskCodeInput", "AB")
            c3.click("#joinDeskBtn")
            c3.wait("bad format", lambda: "4 letters or numbers" in c3.eval("document.getElementById('deskMainMsg').textContent"), 3)
            require(c3.eval("document.activeElement && document.activeElement.id") == "deskCodeInput", "format error should focus the code input")
            unknown = "ZZZZ" if code != "ZZZZ" else "YYYY"
            c3.fill("#deskCodeInput", unknown)
            c3.click("#joinDeskBtn")
            c3.wait("unknown code", lambda: "No room found" in c3.eval("document.getElementById('deskMainMsg').textContent"), 4)
            require(c3.eval("document.getElementById('deskLobby').classList.contains('hidden')"), "unknown code must not open a desk lobby")

            # Join from the prefilled/shared URL actually works.
            c3.fill("#deskCodeInput", code)
            c3.click("#joinDeskBtn")
            wait_room_players(c1, 3)
            require(c3.net()["youInk"] == c3.snap()["selectedId"], "the invite should get its selected Ink when free: %r vs %r" % (c3.net()["youInk"], c3.snap()["selectedId"]))
            occupied = {s["ink"] for s in c3.net()["seats"] if s["occupied"]}
            require(len(occupied) == 3, "three unique occupied Inks: %r" % occupied)
            require(c3.net()["youInk"] in occupied, "invite seat occupied")

            for c in (c1, c2, c3):
                c.assert_no_errors()
            print("  code %s, host Cyan, guest Orange→Pink, invite joined as %s; copy URL/format/unknown handled" % (code, c3.net()["youInk"]))
        finally:
            self.cleanup()

    def test_start_sync_movement_results_rematch_and_desk_lobby(self):
        c1, c2 = self.pair()
        try:
            code = create_desk(c1, "cyan")
            join_desk(c2, code, "pink")
            wait_room_players(c1, 2)
            self.start_match(c1, [c1, c2], skip=False)
            s1 = c1.snap()
            s2 = c2.snap()
            require(s1["state"] == "playing" and s2["state"] == "playing", "both clients should be playing")
            for c in (c1, c2):
                require(c.eval("!document.getElementById('gameScreen').classList.contains('hidden')"), "%s should be on the game screen" % c.label)
                require(c.eval("document.getElementById('deskLobby').classList.contains('hidden')"), "%s desk lobby should be hidden" % c.label)
                require(c.eval("document.getElementById('countdown').textContent.trim()") in ("GO!", ""), "GO overlay: %r" % c.eval("document.getElementById('countdown').textContent"))
            p1 = players_by_id(s1)
            require(set(p1.keys()) == {"lime", "cyan", "orange", "pink", "violet", "yellow"}, "six Inks online")
            require(p1["cyan"]["controller"] == "human" and p1["pink"]["controller"] == "human", "both humans seated")
            require(sum(1 for p in s1["players"] if p["controller"] == "bot") == 4, "four empty seats become bots")
            for c in (c1, c2):
                net = c.net()
                require(net["youInk"] == c.eval("window.__eraserDebug.snapshot().humanId"), "%s local humanId should match its seat" % c.label)
                require(c.eval("document.querySelector('.roster-chip.you').dataset.id") == net["youInk"], "%s roster YOU marker" % c.label)
                require(c.eval("document.querySelectorAll('.roster-chip').length") == 6, "%s roster shows six Inks" % c.label)
                require(c.eval("document.getElementById('powerStrip').hidden") is True, "%s starts with no power strip" % c.label)

            # Both clients converge on the same authoritative snapshot.
            shared = wait_shared_state(c1, c2)
            require(shared["alive"] == 6, "alive sync")
            require(players_by_id(shared)["cyan"]["controller"] == "human", "shared snapshot keeps human seats")
            require(s1["state"] == s2["state"] == "playing", "state sync at start")

            # Each human controls only their own Ink and both clients see it.
            start = players_by_id(c1.snap())
            c1.key_hold("ArrowRight", "ArrowRight", 39, 0.45)
            c2.key_hold("ArrowLeft", "ArrowLeft", 37, 0.45)
            time.sleep(0.25)
            shared = wait_shared_state(c1, c2)
            pa = players_by_id(shared)
            require(pa["cyan"]["x"] > start["cyan"]["x"] + 10, "host moved Cyan right (%.1f -> %.1f)" % (start["cyan"]["x"], pa["cyan"]["x"]))
            require(pa["pink"]["x"] < start["pink"]["x"] - 8, "guest moved Pink left (%.1f -> %.1f)" % (start["pink"]["x"], pa["pink"]["x"]))

            # Dash input is authoritative for both clients.
            c1.tab.bring_to_front()
            c1.tab.key("keyDown", " ", "Space", 32, text=" ")
            c1.tab.key("keyUp", " ", "Space", 32)
            time.sleep(0.2)
            for c in (c1, c2):
                pl = players_by_id(c.snap())["cyan"]
                require(pl["dashCharges"] == 0 or pl["dashCooldown"] > 0.2, "%s should see Cyan's dash on cooldown: %r" % (c.label, pl))

            snaps = self.finish_match(c1, [c1, c2])
            s1, s2 = snaps
            require(s1["state"] == "roundEnd" and s2["state"] == "roundEnd", "both reached roundEnd")
            require(s1["alive"] == 1 and s2["alive"] == 1, "exactly one survivor on both clients")
            require(s1["winnerId"] == s2["winnerId"], "same winner everywhere")
            placements = sorted(p["placement"] for p in s1["players"])
            require(placements == [1, 2, 3, 4, 5, 6], "1..6 placements online: %r" % placements)
            require(shared_state(s1) == shared_state(s2), "roundEnd authoritative state should be identical on every client")
            winner = players_by_id(s1)[s1["winnerId"]]
            for c in (c1, c2):
                res = c.eval("""(() => ({
                  overlay: !document.getElementById('resultOverlay').classList.contains('hidden'),
                  title: document.getElementById('resultTitle').textContent,
                  sub: document.getElementById('resultSub').textContent,
                  rematch: document.getElementById('rematchBtn').textContent,
                  rematchDisabled: document.getElementById('rematchBtn').disabled,
                  change: document.getElementById('changeBtn').textContent,
                  youRows: document.querySelectorAll('#placementList .placement-item.you').length
                }))()""")
                require(res["overlay"], "%s result overlay visible" % c.label)
                expected = "You win!" if s1["winnerId"] == c.net()["youInk"] else winner["name"] + " wins!"
                require(res["title"] == expected, "%s result title %r != %r" % (c.label, res["title"], expected))
                require(res["youRows"] == 1, "%s should highlight exactly one local placement row" % c.label)
                if c is c1:
                    require("Rematch" in res["rematch"] and not res["rematchDisabled"], "host Rematch enabled: %r" % res)
                    require(res["change"] == "Back to Room Lobby", "host secondary action: %r" % res["change"])
                else:
                    require("Waiting for host" in res["rematch"] and res["rematchDisabled"], "guest waits for host: %r" % res)
                    require(res["change"] == "Leave Room", "guest secondary action: %r" % res["change"])

            # Host rematch starts a new synchronized match for both clients.
            epoch0 = c1.net()["epoch"]
            c1.click("#rematchBtn")
            for c in (c1, c2):
                c.wait_snapshot(lambda s: s["state"] == "countdown" and s["alive"] == 6, "rematch countdown", 6)
                require(c.eval("document.getElementById('resultOverlay').classList.contains('hidden')"), "%s overlay hidden on rematch" % c.label)
                require(c.net()["epoch"] > epoch0, "%s epoch advanced" % c.label)
            self.skip_and_wait_playing(c1, [c1, c2])
            self.finish_match(c1, [c1, c2])

            # Host returns everyone to the Desk Lobby.
            c1.click("#changeBtn")
            for c in (c1, c2):
                c.wait("desk lobby phase", lambda: (lambda n: n if n["phase"] == "lobby" and n["screen"] == "deskLobby" else None)(c.net()), 6)
                require(c.eval("!document.getElementById('deskLobby').classList.contains('hidden')"), "%s desk lobby visible" % c.label)
            require(c1.eval("document.getElementById('deskLobbyStatus').textContent").find("host") >= 0, "host note restored")
            require(c2.eval("document.getElementById('deskLobbyStatus').textContent").strip() == "Waiting for host to start…", "guest waiting restored")
            require(not c1.eval("document.getElementById('startDeskBtn').disabled"), "host can start again")
            require(c2.eval("document.getElementById('startDeskBtn').disabled"), "guest start remains disabled")

            # Guest leaves the desk and lands back in the main lobby.
            c2.click("#leaveDeskBtn")
            c2.wait("guest left", lambda: c2.net()["connected"] is False, 4)
            require(c2.eval("!document.getElementById('lobby').classList.contains('hidden')"), "guest back in main lobby")
            require(c2.eval("!document.getElementById('menuScroll').classList.contains('hidden')"), "menu scroller visible in main lobby")
            # Two finished online rounds (initial + rematch) were counted as friends matches.
            stats = c2.eval("fetch('/api/stats', { cache: 'no-store' }).then(r => r.json())")
            require(stats.get("ok") and stats["friends"] >= 2, "online rounds should count as friends matches: %r" % stats)
            c2.wait("friends counter shown on menu", lambda: c2.eval("document.getElementById('statFriends').textContent") == "{:,}".format(stats["friends"]), 4)
            require(c1.wait("host sees 1 player", lambda: c1.net()["players"] == 1, 4), "host room shrinks")
            c1.click("#leaveDeskBtn")
            c1.wait("host left", lambda: c1.net()["connected"] is False, 4)
            require("desk=" not in c1.eval("location.search"), "leaving clears the ?desk share code")
            c1.assert_no_errors()
            c2.assert_no_errors()
            print("  started as Cyan/Pink + 4 bots, moves/dash synced, roundEnd identical (%s), rematch + desk lobby + leave OK" % s1["winnerId"])
        finally:
            self.cleanup()

    def test_host_disconnect_migrates_controls_and_bot_seat(self):
        c1, c2 = self.pair()
        try:
            code = create_desk(c1, "cyan")
            join_desk(c2, code, "yellow")
            wait_room_players(c1, 2)
            self.start_match(c1, [c1, c2], skip=True)
            require(players_by_id(c2.snap())["cyan"]["controller"] == "human", "precondition: Cyan is a human seat")
            host_tab = c1.tab
            host_tab.close()
            c2.wait("host migrated", lambda: c2.net()["isHost"] is True, 5)
            c2.wait("cyan seat becomes bot", lambda: players_by_id(c2.snap())["cyan"]["controller"] == "bot", 5)
            s = c2.snap()
            require(len(s["players"]) == 6, "six erasers stay in the match")
            require(s["players"] and all(p["alive"] or p["placement"] for p in s["players"]), "match still valid after disconnect")
            require(c2.eval("document.getElementById('deskLobbyStatus').textContent") is not None, "desk status exists")
            self.finish_match(c2, [c2])
            res = c2.eval("({rematch: document.getElementById('rematchBtn').textContent, disabled: document.getElementById('rematchBtn').disabled, change: document.getElementById('changeBtn').textContent})")
            require("Rematch" in res["rematch"] and not res["disabled"], "new host gets Rematch controls: %r" % res)
            require(res["change"] == "Back to Room Lobby", "new host gets Back to Desk Lobby: %r" % res)
            c2.click("#rematchBtn")
            c2.wait_snapshot(lambda s: s["state"] == "countdown" and s["alive"] == 6, "migrated rematch countdown", 6)
            self.skip_and_wait_playing(c2, [c2])
            self.finish_match(c2, [c2])
            c2.click("#changeBtn")
            c2.wait("back to desk lobby", lambda: c2.net()["phase"] == "lobby", 6)
            c2.click("#leaveDeskBtn")
            c2.wait("left", lambda: c2.net()["connected"] is False, 4)
            require(c2.eval("!document.getElementById('lobby').classList.contains('hidden')"), "migrated host can leave to the main lobby")
            c2.assert_no_errors()
            print("  host disconnect: Cyan seat → bot, guest promoted, rematch/lobby/leave controls all work")
        finally:
            self.cleanup()

    def test_offline_and_invalid_code_errors_keep_solo_playable(self):
        c = Client("offline")
        self.clients.append(c)
        try:
            c.fresh()
            c.fill("#deskCodeInput", "AB")
            c.click("#joinDeskBtn")
            c.wait("format error", lambda: "4 letters or numbers" in c.eval("document.getElementById('deskMainMsg').textContent"), 3)
            require(c.eval("document.getElementById('deskMainMsg').getAttribute('role')") == "alert", "desk errors should be role=alert")
            unknown = "ZZZZ"
            c.fill("#deskCodeInput", unknown)
            c.click("#joinDeskBtn")
            c.wait("not found", lambda: "No room found" in c.eval("document.getElementById('deskMainMsg').textContent"), 4)
            c.assert_no_errors()

            # Fresh page (no open socket) then go offline: the handled failure must be friendly.
            c.fresh()
            c.tab.send("Network.emulateNetworkConditions", {"offline": True, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1})
            time.sleep(0.3)
            offline = c.eval("navigator.onLine === false")
            c.click("#createDeskBtn")
            c.wait("offline error", lambda: "reach the room server" in c.eval("document.getElementById('deskMainMsg').textContent"), 8)
            require("Solo play still works" in c.eval("document.getElementById('deskMainMsg').textContent"), "offline copy should point at solo play")
            require(c.eval("document.getElementById('createDeskBtn').disabled") is False, "create button should recover after the offline error")
            c.assert_no_errors(allow_expected_ws_log=True)

            # Solo still works offline.
            c.click("#playBtn")
            c.wait_snapshot(lambda s: s["state"] in ("countdown", "playing"), "offline solo started", 4)
            require(c.eval("!document.getElementById('gameScreen').classList.contains('hidden')"), "solo game screen shows offline")
            c.tab.send("Network.emulateNetworkConditions", {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1})
            time.sleep(0.2)
            c.assert_no_errors(allow_expected_ws_log=True)
            print("  inline format/not-found alerts; offline shows “Can't reach the room server. Solo play still works.” and solo starts")
        finally:
            self.cleanup()

    def test_connection_lost_returns_to_main_lobby(self):
        c = Client("lost")
        self.clients.append(c)
        try:
            c.fresh()
            create_desk(c, "violet")
            require(c.eval("window.__eraserDebug.dropConnection()") is True, "debug disconnect should close the socket path")
            c.wait("disconnected", lambda: c.net()["connected"] is False, 4)
            c.wait("main lobby", lambda: c.eval("!document.getElementById('lobby').classList.contains('hidden')"), 4)
            msg = c.eval("document.getElementById('deskMainMsg').textContent")
            require("Connection lost" in msg, "connection-lost alert should be visible: %r" % msg)
            require(c.eval("document.getElementById('deskLobby').classList.contains('hidden')"), "desk lobby should be hidden after a lost connection")
            require(c.eval("document.getElementById('resultOverlay').classList.contains('hidden')"), "result overlay should be hidden after a lost connection")
            require("desk=" not in c.eval("location.search"), "the desk code should be cleared from the URL")
            require(c.eval("document.activeElement && document.activeElement.id") == "playBtn", "focus should land on Play after connection loss")
            # Solo remains fully usable.
            c.click("#playBtn")
            c.wait_snapshot(lambda s: s["state"] in ("countdown", "playing"), "solo after lost connection", 4)
            c.assert_no_errors()
            print("  unexpected disconnect → Connection lost alert + main lobby + solo still playable")
        finally:
            self.cleanup()

    def test_desk_lobby_layout_desktop_and_phone(self):
        c = Client("layout")
        self.clients.append(c)
        try:
            c.fresh(viewport=(1440, 900))
            create_desk(c, "lime")
            results = []
            for viewport, mobile, touch, label, want_cols in [((1440, 900), False, False, "desktop", 6), ((390, 844), True, True, "portrait", 2), ((844, 390), True, True, "landscape", 6)]:
                c.tab.viewport(viewport[0], viewport[1], mobile=mobile, touch=touch)
                c.tab.bring_to_front()
                if touch:
                    c.tab.eval("document.body.classList.add('touch')")
                time.sleep(0.35)
                m = c.eval("""(() => {
                  const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return {x: b.left, y: b.top, w: b.width, h: b.height, right: b.right, bottom: b.bottom}; };
                  const seats = Array.from(document.querySelectorAll('#deskSeats .seat-card')).map((e) => { const b = e.getBoundingClientRect(); return {ink: e.dataset.ink, x: b.left, y: b.top, w: b.width, h: b.height, right: b.right, bottom: b.bottom}; });
                  return {
                    sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight,
                    cols: getComputedStyle(document.getElementById('deskSeats')).gridTemplateColumns.split(' ').length,
                    seats: seats, start: r('#startDeskBtn'), status: r('#deskLobbyStatus'), footer: r('.desk-lobby-foot'), topbar: r('.topbar'),
                    deskLobby: r('#deskLobby'),
                    touchVisible: !!document.getElementById('joystick').offsetParent && !!document.getElementById('dashBtn').offsetParent
                  };
                })()""")
                require(m["sw"] <= m["iw"] + 1, "%s: no horizontal overflow (%s/%s)" % (label, m["sw"], m["iw"]))
                require(m["sh"] <= m["ih"] + 2, "%s: desk lobby should fit without vertical scroll (sh=%s ih=%s)" % (label, m["sh"], m["ih"]))
                require(len(m["seats"]) == 6, "%s: six seats usable" % label)
                require(m["cols"] == want_cols, "%s: expected %d seat columns, got %r" % (label, want_cols, m["cols"]))
                for seat in m["seats"]:
                    require(seat["w"] > 40 and seat["h"] > 40, "%s: seat %r too small" % (label, seat))
                    require(seat["x"] >= -1 and seat["right"] <= m["iw"] + 1, "%s: seat %r outside horizontally" % (label, seat))
                require(m["start"] and m["start"]["w"] > 80 and m["start"]["h"] >= 30, "%s: Start control usable: %r" % (label, m["start"]))
                require(m["start"]["x"] >= -1 and m["start"]["right"] <= m["iw"] + 1, "%s: Start inside width: %r" % (label, m["start"]))
                require(m["deskLobby"]["x"] >= -1 and m["deskLobby"]["right"] <= m["iw"] + 1, "%s: desk lobby fits width" % label)
                require(not m["touchVisible"], "%s: touch joystick/DASH must not be shown in the desk lobby" % label)
                results.append((label, m["cols"], m["seats"][0]["w"], m["seats"][0]["h"], m["start"]["h"]))
            c.assert_no_errors()
            print("  " + "; ".join("%s: %d cols, seat %.0fx%.0f, start h=%.0f" % r for r in results))
        finally:
            self.cleanup()


TESTS = [
    ("mp_create_join_seats_copy_url_and_errors", "test_create_join_seats_copy_url_and_errors"),
    ("mp_start_sync_movement_results_rematch_and_desk_lobby", "test_start_sync_movement_results_rematch_and_desk_lobby"),
    ("mp_host_disconnect_migrates_controls_and_bot_seat", "test_host_disconnect_migrates_controls_and_bot_seat"),
    ("mp_offline_and_invalid_code_errors_keep_solo_playable", "test_offline_and_invalid_code_errors_keep_solo_playable"),
    ("mp_connection_lost_returns_to_main_lobby", "test_connection_lost_returns_to_main_lobby"),
    ("mp_desk_lobby_layout_desktop_and_phone", "test_desk_lobby_layout_desktop_and_phone"),
]


def main():
    parser = argparse.ArgumentParser(description="Eraser Shove multiplayer browser E2E suite")
    parser.add_argument("--only", nargs="+", default=[])
    parser.add_argument("--skip", nargs="+", default=[])
    args = parser.parse_args()
    selected = [(n, m) for n, m in TESTS if n not in set(args.skip) and (not args.only or n in set(args.only))]
    suite = MultiplayerSuite()
    passed = failed = 0
    failures = []
    t0 = time.time()
    try:
        for name, method in selected:
            print("\n[ RUN ] %s" % name, flush=True)
            t_start = time.time()
            try:
                getattr(suite, method)()
                passed += 1
                print("[ PASS ] %s (%.1fs)" % (name, time.time() - t_start), flush=True)
            except Exception as exc:  # noqa: BLE001
                failed += 1
                failures.append((name, str(exc)))
                print("[ FAIL ] %s (%.1fs): %s" % (name, time.time() - t_start, exc), flush=True)
                traceback.print_exc()
                suite.cleanup()
    finally:
        suite.cleanup()
    print("\n===== MULTIPLAYER SUMMARY =====")
    print("  Total: %d   Passed: %d   Failed: %d   Time: %.1fs" % (passed + failed, passed, failed, time.time() - t0))
    for name, msg in failures:
        print("  FAILED %s: %s" % (name, msg))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
