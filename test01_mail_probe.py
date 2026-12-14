"""Temporary TEST01 measurement. Never activates any notification sender."""
from contextvars import ContextVar
import smtplib
import sys
import urllib.request

from juog_common import _smtp_send


_observed = ContextVar("test01_mail_boundary", default=None)
_events = ("smtplib.connect", "smtplib.send", "urllib.Request",
           "socket.getaddrinfo", "socket.connect")


class _BlockedOutbound(RuntimeError):
    pass


def _observe(event, _args):
    counts = _observed.get()
    if counts is not None and event in counts:
        counts[event] += 1
        raise _BlockedOutbound(event)


sys.addaudithook(_observe)


def _measure():
    controls = dict.fromkeys(_events, 0)
    token = _observed.set(controls)
    try:
        # Establish that blocking is active before exercising transport clients.
        for event, invoke in (
            ("socket.connect", lambda: sys.audit("socket.connect")),
            ("smtplib.connect", lambda: smtplib.SMTP_SSL("test01.invalid", 465, timeout=1)),
            ("urllib.Request", lambda: urllib.request.urlopen("https://test01.invalid/", timeout=1)),
        ):
            try:
                invoke()
            except _BlockedOutbound as error:
                if str(error) == event:
                    continue
                raise
            raise RuntimeError("BOUNDARY_CONTROL_MISSED")
    finally:
        _observed.reset(token)
    counts = dict.fromkeys(_events, 0)
    token = _observed.set(counts)
    try:
        result = _smtp_send("TEST01 boundary only", "fictional", ["test01@example.invalid"])
    finally:
        _observed.reset(token)
    if result != (False, "UAT_EMAIL_DISABLED") or any(counts.values()):
        raise RuntimeError("NOTIFICATION_GATE_NOT_CONFIRMED")
    return {"environment": "TEST01", "target": "deployed Python notification gate",
            "gate": result[1], "blockedPositiveControls": controls,
            "notificationOutboundCalls": counts, "clinicalWritesExecuted": False}


def render(st):
    try:
        st.json(_measure())
    except Exception:
        st.error("通知境界計測が安全条件を満たしません。結果は未確定です。")


_startup_measured = False


def log_once():
    global _startup_measured
    if _startup_measured:
        return
    _startup_measured = True
    import json
    try:
        data = _measure()
    except Exception:
        data = {"environment": "TEST01", "status": "NOT_CONFIRMED"}
    print("TEST01_MAIL_BOUNDARY " + json.dumps(data, sort_keys=True), flush=True)
