#!/usr/bin/env python3
"""Eraser Shove — additive lobby background words + unchanged background checks.

Standalone Chrome DevTools Protocol runner (not pytest). Needs the static server
and Chrome remote debugging like the other suites.

Run:
    python tests/decor_e2e.py
"""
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
POLL = 0.1


def require(cond, msg):
    if not cond:
        raise AssertionError(msg)


class DecorSuite:
    def __init__(self):
        self.tab = Tab()
        self.tab.timeout = 30
        self.tab.bring_to_front()

    def fresh(self, viewport=(1440, 900), mobile=False, touch=False):
        w, h = viewport
        self.tab.viewport(w, h, mobile=mobile, touch=touch)
        self.tab.bring_to_front()
        self.tab.navigate(BASE_URL + "?v=clear" + str(time.time_ns()), 0.12)
        self.tab.eval("try { localStorage.clear(); } catch (e) {}")
        self.tab.events.clear()
        self.tab.navigate(BASE_URL + "?debug=1&v=" + str(time.time_ns()), 0.35)
        if touch:
            self.tab.eval("document.body.classList.add('touch')")
        self.wait("debug hooks", lambda: self.tab.eval("typeof window.__eraserDebug === 'object'"), 5)

    def wait(self, desc, fn, timeout=6.0):
        end = time.time() + timeout
        last = None
        while time.time() < end:
            try:
                val = fn()
                if val:
                    return val
            except Exception as exc:  # noqa: BLE001 - polled checks may race navigation
                last = exc
            time.sleep(POLL)
        raise AssertionError("Timed out waiting for %s%s" % (desc, (" (" + str(last) + ")") if last else ""))

    def eval(self, expr):
        return self.tab.eval(expr)

    def snapshot(self):
        return self.eval("window.__eraserDebug.snapshot()")

    def words_info(self):
        return self.eval("""(() => {
          const layer = document.querySelector('#lobby .lobby-words');
          const words = Array.from(document.querySelectorAll('#lobby .lobby-words .lobby-word'));
          const styles = words.map((w) => {
            const cs = getComputedStyle(w);
            const layerCs = getComputedStyle(layer);
            const rect = w.getBoundingClientRect();
            const centerEl = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, rect.left + rect.width / 2)), Math.min(innerHeight - 1, Math.max(0, rect.top + rect.height / 2)));
            return {
              text: w.textContent,
              color: cs.color,
              opacity: parseFloat(cs.opacity),
              pointerEvents: cs.pointerEvents,
              userSelect: cs.userSelect || cs.webkitUserSelect,
              animationName: cs.animationName,
              display: cs.display,
              fontSize: parseFloat(cs.fontSize),
              tabIndex: w.tabIndex,
              rect: { x: rect.left, y: rect.top, w: rect.width, h: rect.height, right: rect.right, bottom: rect.bottom },
              centerTag: centerEl ? centerEl.tagName : null,
              centerClosestInteractive: !!(centerEl && centerEl.closest && centerEl.closest('button, a, input, .char-card, .friends-card, .match-stats, .site-url, .picker, .seat-card, .how-tip, .credits-page')),
              insideGameScreen: !!w.closest('#gameScreen'),
              insideLobby: !!w.closest('#lobby')
            };
          });
          return {
            layerExists: !!layer,
            layerCount: document.querySelectorAll('.lobby-words').length,
            layerAriaHidden: layer ? layer.getAttribute('aria-hidden') : null,
            layerPointerEvents: layer ? getComputedStyle(layer).pointerEvents : null,
            layerZIndex: layer ? getComputedStyle(layer).zIndex : null,
            layerPosition: layer ? getComputedStyle(layer).position : null,
            layerOverflow: layer ? getComputedStyle(layer).overflow : null,
            layerBgColor: layer ? getComputedStyle(layer).backgroundColor : null,
            layerBgImage: layer ? getComputedStyle(layer).backgroundImage : null,
            layerUserSelect: layer ? (getComputedStyle(layer).userSelect || getComputedStyle(layer).webkitUserSelect) : null,
            words: styles, count: styles.length
          };
        })()""")

    # ------------------------------------------------------------------ tests
    def test_only_two_white_words_in_lobby_layer(self):
        self.fresh()
        info = self.words_info()
        require(info["layerCount"] == 1 and info["layerExists"], "exactly one decorative lobby layer expected: %r" % (info["layerCount"],))
        require(info["count"] == 2, "exactly two decorative words expected, got %r" % (info["count"],))
        texts = [w["text"] for w in info["words"]]
        require(texts.count("AnuragR3k") == 1, "AnuragR3k must appear exactly once: %r" % (texts,))
        require(texts.count("RRGZO") == 1, "RRGZO must appear exactly once: %r" % (texts,))
        require(set(texts) == {"AnuragR3k", "RRGZO"}, "unexpected word texts: %r" % (texts,))
        require(info["layerAriaHidden"] == "true", "decorative layer must be aria-hidden")
        require(info["layerPointerEvents"] == "none", "decorative layer must be pointer-events:none")
        require(info["layerUserSelect"] == "none", "decorative layer must be user-select:none")
        require(info["layerPosition"] == "absolute", "decorative layer should be absolutely positioned")
        require(info["layerOverflow"] == "hidden", "decorative layer should clip")
        require(info["layerZIndex"] == "0", "decorative layer should sit above bg layers, behind content (z-index 0): %r" % info["layerZIndex"])
        require(info["layerBgColor"] in ("rgba(0, 0, 0, 0)", "transparent"), "layer must not add a background: %r" % info["layerBgColor"])
        require(info["layerBgImage"] == "none", "layer must not add a background image: %r" % info["layerBgImage"])
        for w in info["words"]:
            require(w["color"] == "rgb(255, 255, 255)", "word color must be #fff: %r" % w["color"])
            require(0.14 <= w["opacity"] <= 0.28, "word opacity must stay subtle (0.14-0.28): %r" % w["opacity"])
            require(w["pointerEvents"] == "none", "words must be non-interactive")
            require(w["userSelect"] == "none", "words must not be selectable")
            require(w["animationName"] == "none", "words must not animate")
            require(w["tabIndex"] == -1, "words must not be focusable")
            require(w["display"] != "none" and w["rect"]["w"] > 10 and w["rect"]["h"] > 6, "word should render: %r" % w)
            require(w["fontSize"] >= 10, "word font too small: %r" % w["fontSize"])
            require(w["insideLobby"] and not w["insideGameScreen"], "words belong to the lobby only: %r" % w)
        # The words are not on top of any interactive UI.
        for w in info["words"]:
            require(not w["centerClosestInteractive"], "word sits over interactive UI: %r" % w["centerClosestInteractive"])
        # Exactly one occurrence of each word in the page-1 menu text. (The credits
        # page is a separate section and intentionally credits RRGZO / Anurag.)
        counts = self.eval("""(() => { const t = document.getElementById('lobby').innerText; return { a: (t.match(/AnuragR3k/g) || []).length, b: (t.match(/RRGZO/g) || []).length }; })()""")
        require(counts["a"] == 1 and counts["b"] == 1, "each word must appear exactly once in the lobby text: %r" % (counts,))
        print("  2 words in one aria-hidden layer; #fff at opacity %.2f/%.2f, non-interactive, no animation" % (
            info["words"][0]["opacity"], info["words"][1]["opacity"]))
        self.assert_no_errors()

    def test_word_placement_overflow_and_unchanged_background(self):
        for viewport, mobile, touch, label in [((1440, 900), False, False, "desktop"), ((390, 844), True, True, "phone")]:
            self.fresh(viewport=viewport, mobile=mobile, touch=touch)
            info = self.words_info()
            require(info["count"] == 2, "%s: two words expected" % label)
            a, b = info["words"]
            # Different positions, no overlap with each other.
            overlap = not (a["rect"]["right"] <= b["rect"]["x"] or b["rect"]["right"] <= a["rect"]["x"] or
                           a["rect"]["bottom"] <= b["rect"]["y"] or b["rect"]["bottom"] <= a["rect"]["y"])
            require(not overlap, "%s: the two words must not overlap: %r / %r" % (label, a["rect"], b["rect"]))
            require(abs(a["rect"]["x"] - b["rect"]["x"]) + abs(a["rect"]["y"] - b["rect"]["y"]) > 20, "%s: words should use different positions" % label)
            # Mostly inside the lobby's horizontal bounds and viewport.
            m = self.eval("({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight, lobby: (() => { const r = document.getElementById('lobby').getBoundingClientRect(); return { x: r.left, right: r.right, y: r.top, bottom: r.bottom }; })() })")
            require(m["sw"] <= m["iw"] + 1, "%s: no horizontal overflow (scrollWidth=%s, innerWidth=%s)" % (label, m["sw"], m["iw"]))
            # The document itself never scrolls; page 1 -> page 2 scrolling happens inside #menuScroll.
            require(m["sh"] <= m["ih"] + 2, "%s: lobby/word layer must not create page scrolling (scrollHeight=%s)" % (label, m["sh"]))
            for w in (a, b):
                require(w["rect"]["x"] >= m["lobby"]["x"] - 2 and w["rect"]["right"] <= m["lobby"]["right"] + 2, "%s: word clipped outside lobby: %r" % (label, w["rect"]))
                require(w["rect"]["x"] >= -1 and w["rect"]["right"] <= m["iw"] + 1, "%s: word outside viewport horizontally: %r" % (label, w["rect"]))
            # The existing background layers are unchanged; only an additive layer exists.
            bg = self.eval("""(() => {
              const lobby = document.getElementById('lobby');
              const before = getComputedStyle(lobby, '::before');
              const after = getComputedStyle(lobby, '::after');
              return {
                bodyBg: getComputedStyle(document.body).backgroundColor,
                lobbyBg: getComputedStyle(lobby).backgroundColor,
                beforeImage: before.backgroundImage,
                beforeZ: before.zIndex,
                beforeSize: before.backgroundSize,
                afterImage: after.backgroundImage,
                afterZ: after.zIndex,
                afterOpacity: after.opacity,
                afterWidth: after.width,
                isolation: getComputedStyle(lobby).isolation
              };
            })()""")
            require(bg["bodyBg"] == "rgb(243, 238, 223)", "%s: body background changed: %r" % (label, bg["bodyBg"]))
            require("linear-gradient" in bg["beforeImage"] and bg["beforeZ"] == "-2", "%s: existing lobby grid layer changed: %r" % (label, bg))
            require("radial-gradient" in bg["afterImage"] and bg["afterZ"] == "-1", "%s: existing lobby lime layer changed: %r" % (label, bg))
            require(bg["beforeSize"] == "34px 34px", "%s: grid size changed: %r" % (label, bg["beforeSize"]))
            require(bg["isolation"] == "isolate", "%s: lobby isolation changed" % label)
            print("  %-7s words at (%d,%d) and (%d,%d); no overlap, no overflow; background layers intact" % (
                label, a["rect"]["x"], a["rect"]["y"], b["rect"]["x"], b["rect"]["y"]))
        self.assert_no_errors()

    def test_words_not_visible_during_play_or_in_game_screen(self):
        self.fresh()
        require(self.eval("Array.from(document.querySelectorAll('#gameScreen .lobby-word')).length") == 0, "words must not be inside the game screen")
        self.eval("window.__eraserDebug.start('lime')")
        self.wait("playing", lambda: self.snapshot()["state"] in ("countdown", "playing"), 4)
        state = self.eval("""(() => {
          const lobby = document.getElementById('lobby');
          const layer = document.querySelector('.lobby-words');
          const screen = document.getElementById('gameScreen');
          return {
            lobbyHidden: lobby.classList.contains('hidden') || getComputedStyle(lobby).display === 'none',
            layerRects: layer ? layer.getClientRects().length : 0,
            layerVisible: !!(layer && layer.offsetParent),
            gameVisible: !screen.classList.contains('hidden'),
            gameText: screen.textContent,
            canvasAria: document.getElementById('gameCanvas').getAttribute('aria-label'),
            wordsInCanvasLayer: document.querySelectorAll('#gameScreen .lobby-word, #stage .lobby-word').length
          };
        })()""")
        require(state["lobbyHidden"], "lobby should be hidden in game")
        require(state["layerRects"] == 0 and not state["layerVisible"], "decorative layer must not render during play")
        require(state["gameVisible"], "game screen should be visible")
        require("AnuragR3k" not in state["gameText"] and "RRGZO" not in state["gameText"], "words must not appear in the in-match screen")
        require(state["wordsInCanvasLayer"] == 0, "words must not be inside the stage/canvas area")
        self.assert_no_errors()
        print("  lobby layer hidden during play; no word text in the in-match screen")

    def assert_no_errors(self):
        errs = self.tab.errors()
        require(not errs, "Console/runtime errors: " + " | ".join(errs[:5]))

    def close(self):
        try:
            self.tab.close()
        except Exception:
            pass


TESTS = [
    ("decor_only_two_white_words_in_lobby_layer", "test_only_two_white_words_in_lobby_layer"),
    ("decor_word_placement_overflow_and_unchanged_background", "test_word_placement_overflow_and_unchanged_background"),
    ("decor_words_not_visible_during_play", "test_words_not_visible_during_play_or_in_game_screen"),
]


def main():
    import argparse
    parser = argparse.ArgumentParser(description="Eraser Shove lobby decor E2E checks")
    parser.add_argument("--only", nargs="+", default=[])
    parser.add_argument("--skip", nargs="+", default=[])
    args = parser.parse_args()
    selected = [(n, m) for n, m in TESTS if n not in set(args.skip) and (not args.only or n in set(args.only))]
    suite = DecorSuite()
    passed = failed = 0
    failures = []
    t0 = time.time()
    try:
        for name, method in selected:
            print("\n[ RUN ] %s" % name, flush=True)
            try:
                getattr(suite, method)()
                passed += 1
                print("[ PASS ] %s" % name, flush=True)
            except Exception as exc:  # noqa: BLE001
                failed += 1
                failures.append((name, str(exc)))
                print("[ FAIL ] %s: %s" % (name, exc), flush=True)
                traceback.print_exc()
    finally:
        suite.close()
    print("\n===== DECOR SUMMARY =====")
    print("  Total: %d   Passed: %d   Failed: %d   Time: %.1fs" % (passed + failed, passed, failed, time.time() - t0))
    for name, msg in failures:
        print("  FAILED %s: %s" % (name, msg))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
