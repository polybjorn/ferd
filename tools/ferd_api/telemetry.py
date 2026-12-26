"""Optional error reporting to a Sentry-compatible service such as GlitchTip.

The server stays stdlib-only: when the `sentry_sdk` package is importable it is
initialised, and it reads its DSN from `SENTRY_DSN` itself, so with that unset
nothing is sent. Without the package every call here is a no-op.

Collection is narrow on purpose. No request body, cookies, query string, local
variables or user fields leave the host, whatever an integration attaches.
"""

from __future__ import annotations

import sys

_sdk = None

# Request fields that can carry a session cookie, a password or a search, and
# the headers that carry credentials or a client address.
DROPPED_REQUEST_KEYS = ("cookies", "data", "query_string")
DROPPED_HEADERS = frozenset({"cookie", "authorization", "x-forwarded-for", "x-real-ip"})


def scrub_event(event: dict, hint: dict | None = None) -> dict:
  """before_send hook: strip the fields that could identify a user or carry
  their data. Returns the event so it is still sent."""
  event.pop("user", None)
  request = event.get("request")
  if isinstance(request, dict):
    for key in DROPPED_REQUEST_KEYS:
      request.pop(key, None)
    headers = request.get("headers")
    if isinstance(headers, dict):
      for name in [n for n in headers if str(n).lower() in DROPPED_HEADERS]:
        del headers[name]
  return event


def init(release: str | None = None) -> bool:
  """Initialise sentry_sdk when it is installed. True when it was."""
  global _sdk
  try:
    import sentry_sdk
  except ImportError:
    return False
  sentry_sdk.init(
    release=release,
    send_default_pii=False,
    include_local_variables=False,
    max_request_body_size="never",
    before_send=scrub_event,
  )
  _sdk = sentry_sdk
  return True


def capture_exception(exc: BaseException | None = None) -> None:
  """Report `exc`, or the exception being handled, when reporting is on."""
  if _sdk is None:
    return
  try:
    _sdk.capture_exception(exc)
  except Exception as e:  # noqa: BLE001 - reporting must never take a request down with it
    print(f"[api] error report failed: {type(e).__name__}: {e}", file=sys.stderr)
