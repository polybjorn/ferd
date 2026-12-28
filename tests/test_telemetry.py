"""Tests for the optional error reporting in tools/ferd_api/telemetry.py.

sentry_sdk is not a dependency, so a stand-in module plays its part.

Run with: python3 -m unittest discover -s tests
"""

import sys
import types
import unittest
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

from ferd_api import telemetry
from ferd_api.server import ThreadingHTTPServer


def _full_event():
  return {
    "message": "boom",
    "exception": {"values": [{"type": "RuntimeError", "value": "boom"}]},
    "user": {"id": "7", "username": "alice", "ip_address": "203.0.113.9"},
    "request": {
      "url": "https://ferd.example/api/places",
      "method": "POST",
      "cookies": {"ferd_session": "secret"},
      "data": {"password": "hunter2"},
      "query_string": "q=home",
      "headers": {
        "Cookie": "ferd_session=secret",
        "Authorization": "Bearer abc",
        "X-Forwarded-For": "203.0.113.9",
        "X-Real-IP": "203.0.113.9",
        "User-Agent": "test",
      },
    },
  }


class FakeSdk(types.ModuleType):
  def __init__(self):
    super().__init__("sentry_sdk")
    self.init_kwargs = None
    self.captured = []

  def init(self, **kwargs):
    self.init_kwargs = kwargs

  def capture_exception(self, exc=None):
    self.captured.append(exc if exc is not None else sys.exc_info()[1])


class ScrubEventTest(unittest.TestCase):
  def test_drops_user_cookies_body_and_query(self):
    event = telemetry.scrub_event(_full_event(), {})
    self.assertNotIn("user", event)
    request = event["request"]
    for key in ("cookies", "data", "query_string"):
      self.assertNotIn(key, request)
    self.assertEqual(request["headers"], {"User-Agent": "test"})
    self.assertEqual(request["url"], "https://ferd.example/api/places")
    self.assertEqual(event["exception"]["values"][0]["type"], "RuntimeError")

  def test_event_without_request_passes(self):
    self.assertEqual(telemetry.scrub_event({"message": "x"}, None), {"message": "x"})


class InitTest(unittest.TestCase):
  def setUp(self):
    self.addCleanup(setattr, telemetry, "_sdk", None)

  def test_without_sdk_is_off(self):
    with mock.patch.dict(sys.modules, {"sentry_sdk": None}):
      self.assertFalse(telemetry.init(release="ferd@1"))
    telemetry.capture_exception(RuntimeError("ignored"))  # no-op, no error

  def test_with_sdk_collects_narrowly(self):
    sdk = FakeSdk()
    with mock.patch.dict(sys.modules, {"sentry_sdk": sdk}):
      self.assertTrue(telemetry.init(release="ferd@1.2.3"))
    kw = sdk.init_kwargs
    self.assertNotIn("dsn", kw)  # left to SENTRY_DSN
    self.assertIs(kw["send_default_pii"], False)
    self.assertIs(kw["include_local_variables"], False)
    self.assertEqual(kw["max_request_body_size"], "never")
    self.assertEqual(kw["release"], "ferd@1.2.3")
    sent = kw["before_send"](_full_event(), {})
    self.assertNotIn("user", sent)
    self.assertFalse({"cookies", "data", "query_string"} & set(sent["request"]))

  def test_handler_exception_is_reported(self):
    sdk = FakeSdk()
    with mock.patch.dict(sys.modules, {"sentry_sdk": sdk}):
      telemetry.init()
    server = ThreadingHTTPServer(("127.0.0.1", 0), None, bind_and_activate=False)
    self.addCleanup(server.server_close)
    err = RuntimeError("handler broke")
    with redirect_stderr(StringIO()) as stderr:
      try:
        raise err
      except RuntimeError:
        server.handle_error(None, ("127.0.0.1", 1))
    self.assertEqual(sdk.captured, [err])
    self.assertIn("handler broke", stderr.getvalue())

  def test_client_disconnect_is_logged_not_reported(self):
    for err, reported in (
      (BrokenPipeError(32, "Broken pipe"), False),
      (ConnectionResetError(104, "Connection reset by peer"), False),
      (ConnectionAbortedError(103, "Software caused connection abort"), False),
      (ConnectionRefusedError(111, "Connection refused"), True),
    ):
      with self.subTest(type(err).__name__):
        sdk = FakeSdk()
        with mock.patch.dict(sys.modules, {"sentry_sdk": sdk}):
          telemetry.init()
        server = ThreadingHTTPServer(("127.0.0.1", 0), None, bind_and_activate=False)
        self.addCleanup(server.server_close)
        with redirect_stderr(StringIO()) as stderr:
          try:
            raise err
          except OSError:
            server.handle_error(None, ("127.0.0.1", 1))
        self.assertEqual(sdk.captured, [err] if reported else [])
        self.assertIn(type(err).__name__, stderr.getvalue())
        self.assertEqual("Traceback" in stderr.getvalue(), reported)

  def test_failing_report_does_not_raise(self):
    sdk = FakeSdk()
    sdk.capture_exception = mock.Mock(side_effect=OSError("down"))
    with mock.patch.dict(sys.modules, {"sentry_sdk": sdk}):
      telemetry.init()
    with redirect_stderr(StringIO()) as stderr:
      telemetry.capture_exception(RuntimeError("x"))
    self.assertIn("error report failed", stderr.getvalue())


if __name__ == "__main__":
  unittest.main()
