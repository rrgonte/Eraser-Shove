"""Minimal, self-contained Chrome DevTools Protocol client for the Eraser Shove E2E tests.

Only depends on `requests` and `websocket-client` (plus a Chrome instance started with
`--remote-debugging-port=9222`).  Logic is vendored/adapted from the team helper so the
tests folder does not depend on anything outside the repository.
"""
import base64
import json
import time
import urllib.parse

import requests
import websocket

CDP_HTTP = "http://127.0.0.1:9222"


class CDPError(RuntimeError):
    """Raised when Chrome returns a protocol error or the evaluated JS throws."""


class Tab:
    def __init__(self, url="about:blank", cdp_http=CDP_HTTP, cache_disabled=True, timeout=40):
        self.cdp_http = cdp_http.rstrip("/")
        self.timeout = timeout
        r = requests.put(self.cdp_http + "/json/new?" + urllib.parse.urlencode({"url": url}), timeout=10)
        r.raise_for_status()
        self.info = r.json()
        self.ws = websocket.create_connection(
            self.info["webSocketDebuggerUrl"], timeout=timeout, suppress_origin=True, max_size=None
        )
        self.id = 0
        self.events = []
        for domain in ("Page", "Runtime", "Log", "Network"):
            self.send(domain + ".enable")
        if cache_disabled:
            self.send("Network.setCacheDisabled", {"cacheDisabled": True})

    # -- low level ---------------------------------------------------------
    def send(self, method, params=None, timeout=None):
        self.id += 1
        mid = self.id
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params or {}}))
        end = time.time() + (timeout or self.timeout)
        while time.time() < end:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg:
                    raise CDPError("%s: %s" % (method, msg["error"]))
                return msg.get("result", {})
            self.events.append(msg)
        raise TimeoutError(method)

    def drain(self, seconds=0.0):
        """Read whatever events are already queued (or arrive within `seconds`)."""
        old = self.ws.gettimeout()
        self.ws.settimeout(max(0.01, seconds))
        end = time.time() + max(0.0, seconds)
        while True:
            try:
                self.events.append(json.loads(self.ws.recv()))
            except Exception:
                break
            if time.time() >= end:
                # keep draining anything instantly available
                self.ws.settimeout(0.01)
        self.ws.settimeout(old)

    # Backwards-compatible alias for the team helper name.
    pump = drain

    def eval(self, expr, await_promise=True):
        r = self.send(
            "Runtime.evaluate",
            {
                "expression": expr,
                "returnByValue": True,
                "awaitPromise": await_promise,
                "userGesture": True,
                "replMode": False,
            },
        )
        if "exceptionDetails" in r:
            ed = r["exceptionDetails"]
            desc = ed.get("exception", {}).get("description") or ed.get("text") or "evaluation failed"
            raise CDPError("JS exception: " + str(desc))
        res = r.get("result", {})
        if res.get("subtype") == "error":
            raise CDPError("JS error: " + str(res.get("description")))
        return res.get("value")

    def navigate(self, url, wait=0.35, timeout=20.0):
        self.send("Page.navigate", {"url": url})
        end = time.time() + timeout
        while time.time() < end:
            try:
                if self.eval("document.readyState") == "complete":
                    break
            except Exception:
                pass
            time.sleep(0.08)
        time.sleep(wait)
        self.drain(0.02)

    # -- emulation ---------------------------------------------------------
    def viewport(self, w, h, mobile=False, dsf=1, touch=False, max_touch_points=5):
        self.send(
            "Emulation.setDeviceMetricsOverride",
            {"width": w, "height": h, "deviceScaleFactor": dsf, "mobile": mobile},
        )
        self.send(
            "Emulation.setTouchEmulationEnabled",
            {"enabled": bool(touch), "maxTouchPoints": max_touch_points if touch else 1},
        )
        time.sleep(0.2)

    def set_reduced_motion(self, value="no-preference"):
        self.send(
            "Emulation.setEmulatedMedia",
            {"features": [{"name": "prefers-reduced-motion", "value": value}]},
        )

    def add_init_script(self, source):
        r = self.send("Page.addScriptToEvaluateOnNewDocument", {"source": source})
        return r.get("identifier")

    def remove_init_script(self, identifier):
        if identifier:
            try:
                self.send("Page.removeScriptToEvaluateOnNewDocument", {"identifier": identifier})
            except Exception:
                pass

    def bring_to_front(self):
        try:
            self.send("Page.bringToFront")
        except Exception:
            pass

    # -- input -------------------------------------------------------------
    def click(self, x, y, button="left", click_count=1, hover=True):
        if hover:
            self.send(
                "Input.dispatchMouseEvent",
                {"type": "mouseMoved", "x": x, "y": y, "button": "none", "buttons": 0},
            )
        self.send(
            "Input.dispatchMouseEvent",
            {"type": "mousePressed", "x": x, "y": y, "button": button, "buttons": 1, "clickCount": click_count},
        )
        self.send(
            "Input.dispatchMouseEvent",
            {"type": "mouseReleased", "x": x, "y": y, "button": button, "buttons": 0, "clickCount": click_count},
        )

    def key(self, type_, key, code, vk=None, text=None):
        p = {
            "type": type_,
            "key": key,
            "code": code,
            "windowsVirtualKeyCode": vk if vk is not None else 0,
            "nativeVirtualKeyCode": vk if vk is not None else 0,
        }
        if text is not None:
            p["text"] = text
        self.send("Input.dispatchKeyEvent", p)

    def touch(self, type_, points):
        """points: list of (x, y) or (x, y, id).  touchEnd ignores the list contents."""
        tp = []
        for i, p in enumerate(points):
            x, y = p[0], p[1]
            pid = p[2] if len(p) > 2 else i
            tp.append({"x": x, "y": y, "id": pid, "radiusX": 6, "radiusY": 6, "force": 1})
        self.send("Input.dispatchTouchEvent", {"type": type_, "touchPoints": tp if type_ != "touchEnd" else []})

    def touch_tap(self, x, y, hold=0.04):
        self.touch("touchStart", [(x, y, 1)])
        time.sleep(hold)
        self.touch("touchEnd", [])

    # -- diagnostics -------------------------------------------------------
    def errors(self):
        errs = []
        for e in self.events:
            m = e.get("method")
            if m == "Runtime.exceptionThrown":
                d = e["params"]["exceptionDetails"]
                desc = (
                    d.get("exception", {}).get("description")
                    or d.get("text")
                    or json.dumps(d)[:300]
                )
                errs.append("EXCEPTION: " + str(desc).splitlines()[0])
            elif m == "Log.entryAdded" and e["params"]["entry"].get("level") == "error":
                en = e["params"]["entry"]
                errs.append("LOG: " + en.get("text", "") + (" @ " + en.get("url", "") if en.get("url") else ""))
            elif m == "Runtime.consoleAPICalled" and e["params"].get("type") == "error":
                args = e["params"].get("args", [])
                errs.append(
                    "CONSOLE: "
                    + " ".join(str(a.get("value", a.get("description", ""))) for a in args)
                )
        return errs

    def screenshot(self, path, full=False):
        params = {"format": "png", "captureBeyondViewport": full}
        data = self.send("Page.captureScreenshot", params, timeout=30)["data"]
        with open(path, "wb") as fh:
            fh.write(base64.b64decode(data))

    def close(self):
        try:
            requests.get(self.cdp_http + "/json/close/" + self.info["id"], timeout=5)
        except Exception:
            pass
        try:
            self.ws.close()
        except Exception:
            pass
